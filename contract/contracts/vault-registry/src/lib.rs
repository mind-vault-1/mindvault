#![no_std]

use soroban_sdk::{
    contract, contracterror, contractimpl, contracttype, symbol_short, Address, Env, String, Vec,
};

/// Maximum number of items returned by a paginated list call.
pub const LIST_PAGE_CAP: u32 = 50;

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq, PartialOrd, Ord)]
#[repr(u32)]
pub enum Error {
    NotFound = 1,
    Unauthorized = 2,
    InvalidInput = 3,
    AlreadyExists = 4,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Resource {
    pub id: String,
    pub owner: Address,
    pub name: String,
    pub created_at: u64,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct PaymentReceipt {
    pub id: u64,
    pub resource_id: String,
    pub payer: Address,
    pub amount: i128,
    pub created_at: u64,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct IdPage {
    pub ids: Vec<u64>,
    pub next_cursor: Option<u32>,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct CatalogPage {
    pub resources: Vec<Resource>,
    pub next_cursor: Option<u32>,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub enum DataKey {
    Resource(String),
    ResourceIds,
    Receipt(u64),
    ReceiptIds,
    PaymentIndex(String),
    NextReceiptId,
}

fn bump_persistent(env: &Env, key: &DataKey) {
    // Extend the persistent entry TTL so it stays live for the standard window.
    env.storage().persistent().extend_ttl(key, 100, 1000);
}

#[contract]
pub struct VaultRegistry;

#[contractimpl]
impl VaultRegistry {
    /// Register a new resource owned by `owner`.
    pub fn create_resource(
        env: Env,
        owner: Address,
        id: String,
        name: String,
    ) -> Result<Resource, Error> {
        owner.require_auth();

        let key = DataKey::Resource(id.clone());
        if env.storage().persistent().has(&key) {
            return Err(Error::AlreadyExists);
        }

        let resource = Resource {
            id: id.clone(),
            owner,
            name,
            created_at: env.ledger().timestamp(),
        };

        env.storage().persistent().set(&key, &resource);
        bump_persistent(&env, &key);

        let mut ids: Vec<String> = env
            .storage()
            .persistent()
            .get(&DataKey::ResourceIds)
            .unwrap_or_else(|| Vec::new(&env));
        ids.push_back(id);
        env.storage().persistent().set(&DataKey::ResourceIds, &ids);
        bump_persistent(&env, &DataKey::ResourceIds);

        Ok(resource)
    }

    /// Fetch a resource by id.
    pub fn get_resource(env: Env, id: String) -> Result<Resource, Error> {
        env.storage()
            .persistent()
            .get(&DataKey::Resource(id))
            .ok_or(Error::NotFound)
    }

    /// Paginated listing of all registered resources.
    pub fn list_resources(env: Env, cursor: u32, limit: u32) -> CatalogPage {
        let ids: Vec<String> = env
            .storage()
            .persistent()
            .get(&DataKey::ResourceIds)
            .unwrap_or_else(|| Vec::new(&env));

        let total = ids.len();
        let cap = if limit == 0 {
            0
        } else if limit > LIST_PAGE_CAP {
            LIST_PAGE_CAP
        } else {
            limit
        };

        let mut resources: Vec<Resource> = Vec::new(&env);
        if cap == 0 || cursor >= total {
            return CatalogPage {
                resources,
                next_cursor: None,
            };
        }

        let end = core::cmp::min(cursor.saturating_add(cap), total);
        let mut i = cursor;
        while i < end {
            let id = ids.get(i).unwrap();
            if let Some(resource) = env
                .storage()
                .persistent()
                .get::<DataKey, Resource>(&DataKey::Resource(id))
            {
                resources.push_back(resource);
            }
            i += 1;
        }

        let next_cursor = if end < total { Some(end) } else { None };

        CatalogPage {
            resources,
            next_cursor,
        }
    }

    /// Record a payment receipt for a resource and index it under that resource.
    pub fn record_payment(
        env: Env,
        resource_id: String,
        payer: Address,
        amount: i128,
    ) -> Result<PaymentReceipt, Error> {
        payer.require_auth();

        if amount <= 0 {
            return Err(Error::InvalidInput);
        }

        let resource_key = DataKey::Resource(resource_id.clone());
        if !env.storage().persistent().has(&resource_key) {
            return Err(Error::NotFound);
        }

        let receipt_id: u64 = env
            .storage()
            .persistent()
            .get(&DataKey::NextReceiptId)
            .unwrap_or(0u64)
            .saturating_add(1);

        let receipt = PaymentReceipt {
            id: receipt_id,
            resource_id: resource_id.clone(),
            payer,
            amount,
            created_at: env.ledger().timestamp(),
        };

        let receipt_key = DataKey::Receipt(receipt_id);
        env.storage().persistent().set(&receipt_key, &receipt);
        bump_persistent(&env, &receipt_key);

        env.storage()
            .persistent()
            .set(&DataKey::NextReceiptId, &receipt_id);
        bump_persistent(&env, &DataKey::NextReceiptId);

        let mut receipt_ids: Vec<u64> = env
            .storage()
            .persistent()
            .get(&DataKey::ReceiptIds)
            .unwrap_or_else(|| Vec::new(&env));
        receipt_ids.push_back(receipt_id);
        env.storage()
            .persistent()
            .set(&DataKey::ReceiptIds, &receipt_ids);
        bump_persistent(&env, &DataKey::ReceiptIds);

        // Index the receipt id by resource for per-resource enumeration.
        let index_key = DataKey::PaymentIndex(resource_id);
        let mut index: Vec<u64> = env
            .storage()
            .persistent()
            .get(&index_key)
            .unwrap_or_else(|| Vec::new(&env));
        index.push_back(receipt_id);
        env.storage().persistent().set(&index_key, &index);
        bump_persistent(&env, &index_key);

        Ok(receipt)
    }

    /// Fetch a payment receipt by id.
    pub fn get_payment(env: Env, receipt_id: u64) -> Result<PaymentReceipt, Error> {
        env.storage()
            .persistent()
            .get(&DataKey::Receipt(receipt_id))
            .ok_or(Error::NotFound)
    }

    /// Paginated listing of all payment receipt ids.
    pub fn list_payments(env: Env, cursor: u32, limit: u32) -> IdPage {
        let ids: Vec<u64> = env
            .storage()
            .persistent()
            .get(&DataKey::ReceiptIds)
            .unwrap_or_else(|| Vec::new(&env));
        paginate_ids(&env, &ids, cursor, limit)
    }

    /// Paginated listing of payment receipt ids for a single resource.
    pub fn list_payments_by_resource(
        env: Env,
        id: String,
        cursor: u32,
        limit: u32,
    ) -> IdPage {
        let ids: Vec<u64> = env
            .storage()
            .persistent()
            .get(&DataKey::PaymentIndex(id))
            .unwrap_or_else(|| Vec::new(&env));
        paginate_ids(&env, &ids, cursor, limit)
    }
}

fn paginate_ids(env: &Env, ids: &Vec<u64>, cursor: u32, limit: u32) -> IdPage {
    let total = ids.len();
    let cap = if limit == 0 {
        0
    } else if limit > LIST_PAGE_CAP {
        LIST_PAGE_CAP
    } else {
        limit
    };

    let mut page: Vec<u64> = Vec::new(env);
    if cap == 0 || cursor >= total {
        return IdPage {
            ids: page,
            next_cursor: None,
        };
    }

    let end = core::cmp::min(cursor.saturating_add(cap), total);
    let mut i = cursor;
    while i < end {
        page.push_back(ids.get(i).unwrap());
        i += 1;
    }

    let next_cursor = if end < total { Some(end) } else { None };

    IdPage {
        ids: page,
        next_cursor,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use soroban_sdk::testutils::Address as _;
    use soroban_sdk::Env;

    fn setup(env: &Env) -> (VaultRegistryClient<'_>, Address) {
        let contract_id = env.register(VaultRegistry, ());
        let client = VaultRegistryClient::new(env, &contract_id);
        let owner = Address::generate(env);
        (client, owner)
    }

    fn create_resource(client: &VaultRegistryClient<'_>, owner: &Address, id: &str) {
        client.create_resource(
            owner,
            &String::from_str(&client.env, id),
            &String::from_str(&client.env, "Resource"),
        );
    }

    fn pay(client: &VaultRegistryClient<'_>, resource: &str, payer: &Address, amount: i128) {
        client.record_payment(&String::from_str(&client.env, resource), payer, &amount);
    }

    #[test]
    fn records_payments_and_indexes_per_resource() {
        let env = Env::default();
        env.mock_all_auths();
        let (client, owner) = setup(&env);
        let payer = Address::generate(&env);

        create_resource(&client, &owner, "res-a");
        create_resource(&client, &owner, "res-b");

        pay(&client, "res-a", &payer, 10);
        pay(&client, "res-b", &payer, 20);
        pay(&client, "res-a", &payer, 30);

        let page_a = client.list_payments_by_resource(&String::from_str(&env, "res-a"), &0, &10);
        assert_eq!(page_a.ids.len(), 2);
        assert_eq!(page_a.ids.get(0).unwrap(), 1);
        assert_eq!(page_a.ids.get(1).unwrap(), 3);
        assert_eq!(page_a.next_cursor, None);

        let page_b = client.list_payments_by_resource(&String::from_str(&env, "res-b"), &0, &10);
        assert_eq!(page_b.ids.len(), 1);
        assert_eq!(page_b.ids.get(0).unwrap(), 2);
        assert_eq!(page_b.next_cursor, None);
    }

    #[test]
    fn paginates_by_resource_with_cursors_and_limits() {
        let env = Env::default();
        env.mock_all_auths();
        let (client, owner) = setup(&env);
        let payer = Address::generate(&env);

        create_resource(&client, &owner, "res");
        for _ in 0..5 {
            pay(&client, "res", &payer, 1);
        }

        let id = String::from_str(&env, "res");

        let first = client.list_payments_by_resource(&id, &0, &2);
        assert_eq!(first.ids.len(), 2);
        assert_eq!(first.ids.get(0).unwrap(), 1);
        assert_eq!(first.ids.get(1).unwrap(), 2);
        assert_eq!(first.next_cursor, Some(2));

        let second = client.list_payments_by_resource(&id, &2, &2);
        assert_eq!(second.ids.len(), 2);
        assert_eq!(second.ids.get(0).unwrap(), 3);
        assert_eq!(second.ids.get(1).unwrap(), 4);
        assert_eq!(second.next_cursor, Some(4));

        let third = client.list_payments_by_resource(&id, &4, &2);
        assert_eq!(third.ids.len(), 1);
        assert_eq!(third.ids.get(0).unwrap(), 5);
        assert_eq!(third.next_cursor, None);

        // Limit larger than remaining returns the rest with no next cursor.
        let tail = client.list_payments_by_resource(&id, &3, &10);
        assert_eq!(tail.ids.len(), 2);
        assert_eq!(tail.ids.get(0).unwrap(), 4);
        assert_eq!(tail.ids.get(1).unwrap(), 5);
        assert_eq!(tail.next_cursor, None);
    }

    #[test]
    fn unknown_resource_returns_empty_page() {
        let env = Env::default();
        env.mock_all_auths();
        let (client, _owner) = setup(&env);

        let page = client.list_payments_by_resource(&String::from_str(&env, "missing"), &0, &10);
        assert_eq!(page.ids.len(), 0);
        assert_eq!(page.next_cursor, None);
    }

    #[test]
    fn out_of_range_cursor_and_zero_limit_are_safe() {
        let env = Env::default();
        env.mock_all_auths();
        let (client, owner) = setup(&env);
        let payer = Address::generate(&env);

        create_resource(&client, &owner, "res");
        pay(&client, "res", &payer, 1);
        pay(&client, "res", &payer, 2);

        let id = String::from_str(&env, "res");

        let beyond = client.list_payments_by_resource(&id, &10, &5);
        assert_eq!(beyond.ids.len(), 0);
        assert_eq!(beyond.next_cursor, None);

        let zero = client.list_payments_by_resource(&id, &0, &0);
        assert_eq!(zero.ids.len(), 0);
        assert_eq!(zero.next_cursor, None);
    }

    #[test]
    fn limit_is_clamped_to_page_cap() {
        let env = Env::default();
        env.mock_all_auths();
        let (client, owner) = setup(&env);
        let payer = Address::generate(&env);

        create_resource(&client, &owner, "res");
        let total = LIST_PAGE_CAP + 5;
        for _ in 0..total {
            pay(&client, "res", &payer, 1);
        }

        let id = String::from_str(&env, "res");
        let page = client.list_payments_by_resource(&id, &0, &1000);
        assert_eq!(page.ids.len(), LIST_PAGE_CAP);
        assert_eq!(page.next_cursor, Some(LIST_PAGE_CAP));
    }
}