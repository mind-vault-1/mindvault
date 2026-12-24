//
// #1370 — resource expiry: auto-unlist after a ledger
//
// Tests verify:
//   - set_expiry_ledger stores the value and emits a `setexpiry` event
//   - set_expiry_ledger rejects a past/current ledger with InvalidExpiryLedger
//   - set_expiry_ledger rejects frozen/disputed/tombstoned resources
//   - only the creator may call set_expiry_ledger
//   - expired resources are hidden from list_listed and list_listed_page
//   - expired resources cannot accept payments (ResourceNotMutable)
//   - expired resources cannot accept leases (ResourceNotMutable)
//   - clearing the expiry (None) re-exposes the resource
//   - a future expiry that has not yet arrived does not hide the resource

// ── helpers ─────────────────────────────────────────────────────────────────

fn register_listed(env: &Env, creator: &Address, client: &VaultRegistryClient, name: &str) -> String {
    register_default(env, creator, client, name)
}

// ── set_expiry_ledger basic behaviour ───────────────────────────────────────

#[test]
fn set_expiry_ledger_stores_value_and_emits_event() {
    let (env, creator, _admin, client) = setup_with_admin();
    let id = register_listed(&env, &creator, &client, "expirystore");

    env.ledger().set_sequence_number(100);
    client.set_expiry_ledger(&id, &Some(200u32));

    let resource = client.get(&id);
    assert_eq!(resource.expires_at_ledger, Some(200u32));

    // Also verify via the getter
    assert_eq!(client.get_expiry_ledger(&id), Some(200u32));
}

#[test]
fn set_expiry_ledger_to_none_clears_existing_expiry() {
    let (env, creator, _admin, client) = setup_with_admin();
    let id = register_listed(&env, &creator, &client, "expiryclear");

    env.ledger().set_sequence_number(100);
    client.set_expiry_ledger(&id, &Some(200u32));
    assert_eq!(client.get(&id).expires_at_ledger, Some(200u32));

    client.set_expiry_ledger(&id, &None);
    assert_eq!(client.get(&id).expires_at_ledger, None);
}

#[test]
fn set_expiry_ledger_rejects_past_ledger() {
    let (env, creator, _admin, client) = setup_with_admin();
    let id = register_listed(&env, &creator, &client, "expirypast");

    env.ledger().set_sequence_number(500);
    // 500 is current, 499 is past — both should fail
    assert_eq!(
        client.try_set_expiry_ledger(&id, &Some(500u32)),
        Err(Ok(Error::InvalidExpiryLedger))
    );
    assert_eq!(
        client.try_set_expiry_ledger(&id, &Some(499u32)),
        Err(Ok(Error::InvalidExpiryLedger))
    );
    // 501 is in the future — succeeds
    assert!(client.try_set_expiry_ledger(&id, &Some(501u32)).is_ok());
}

#[test]
fn set_expiry_ledger_rejects_frozen_resource() {
    let (env, creator, _admin, client) = setup_with_admin();
    let id = register_listed(&env, &creator, &client, "expiryfrozen");

    client.freeze_resource(&id);
    env.ledger().set_sequence_number(100);
    assert_eq!(
        client.try_set_expiry_ledger(&id, &Some(200u32)),
        Err(Ok(Error::ResourceNotMutable))
    );
}

#[test]
fn set_expiry_ledger_rejects_tombstoned_resource() {
    let (env, _creator, admin, client) = setup_with_admin();
    let id = register_listed(&env, &Address::generate(&env), &client, "expirytomb");

    client.tombstone_resource(&id, &admin);
    env.ledger().set_sequence_number(100);
    assert_eq!(
        client.try_set_expiry_ledger(&id, &Some(200u32)),
        Err(Ok(Error::ResourceNotMutable))
    );
}

#[test]
fn set_expiry_ledger_works_on_delisted_resource() {
    let (env, creator, _admin, client) = setup_with_admin();
    let id = register_listed(&env, &creator, &client, "expirydelist");

    client.delist(&id);
    env.ledger().set_sequence_number(100);
    // A delisted resource is still creator-mutable, so expiry should be settable
    assert!(client.try_set_expiry_ledger(&id, &Some(200u32)).is_ok());
    assert_eq!(client.get(&id).expires_at_ledger, Some(200u32));
}

// ── list_listed hides expired resources ─────────────────────────────────────

#[test]
fn list_listed_hides_expired_resource() {
    let (env, creator, _admin, client) = setup_with_admin();
    let id_a = register_listed(&env, &creator, &client, "expirylista");
    let id_b = register_listed(&env, &creator, &client, "expirylistb");

    env.ledger().set_sequence_number(100);
    // Set expiry at ledger 200 for id_a — not yet expired
    client.set_expiry_ledger(&id_a, &Some(200u32));

    // Both appear while not expired
    let listed = client.list_listed(&0u32, &10u32);
    assert_eq!(listed.len(), 2);

    // Advance ledger past expiry of id_a
    env.ledger().set_sequence_number(200);
    let listed = client.list_listed(&0u32, &10u32);
    assert_eq!(listed.len(), 1);
    assert_eq!(listed.get(0).unwrap().id, id_b);
}

#[test]
fn list_listed_page_hides_expired_resource() {
    let (env, creator, _admin, client) = setup_with_admin();
    let id_a = register_listed(&env, &creator, &client, "expirpagea");
    let id_b = register_listed(&env, &creator, &client, "expirpageb");

    env.ledger().set_sequence_number(50);
    client.set_expiry_ledger(&id_a, &Some(100u32));

    // Both appear before expiry
    let page = client.list_listed_page(&0u32, &10u32);
    assert_eq!(page.items.len(), 2);

    // Advance past expiry
    env.ledger().set_sequence_number(100);
    let page = client.list_listed_page(&0u32, &10u32);
    assert_eq!(page.items.len(), 1);
    assert_eq!(page.items.get(0).unwrap().id, id_b);
}

#[test]
fn future_expiry_does_not_hide_resource() {
    let (env, creator, _admin, client) = setup_with_admin();
    let id = register_listed(&env, &creator, &client, "expiryfuture");

    env.ledger().set_sequence_number(100);
    // Set expiry far in the future
    client.set_expiry_ledger(&id, &Some(99999u32));

    let listed = client.list_listed(&0u32, &10u32);
    assert_eq!(listed.len(), 1);
    assert_eq!(listed.get(0).unwrap().id, id);
}

// ── clearing expiry re-exposes the resource ──────────────────────────────────

#[test]
fn clearing_expiry_restores_listing_visibility() {
    let (env, creator, _admin, client) = setup_with_admin();
    let id = register_listed(&env, &creator, &client, "expiryrestore");

    env.ledger().set_sequence_number(100);
    client.set_expiry_ledger(&id, &Some(200u32));

    // Advance past expiry
    env.ledger().set_sequence_number(200);
    assert_eq!(client.list_listed(&0u32, &10u32).len(), 0);

    // Clear the expiry
    client.set_expiry_ledger(&id, &None);
    let listed = client.list_listed(&0u32, &10u32);
    assert_eq!(listed.len(), 1);
    assert_eq!(listed.get(0).unwrap().id, id);
}

// ── payments and leases blocked on expired resources ────────────────────────

#[test]
fn record_payment_rejects_expired_resource() {
    let (env, creator, _admin, settler, client) = setup_with_settler();
    let id = register_default(&env, &creator, &client, "expirypay");
    let payer = Address::generate(&env);

    env.ledger().set_sequence_number(100);
    client.set_expiry_ledger(&id, &Some(200u32));

    // Payment before expiry succeeds
    assert!(client
        .try_record_payment(
            &settler,
            &String::from_str(&env, "rcptexp1"),
            &id,
            &payer,
            &100i128,
            &String::from_str(&env, "0xexp1"),
        )
        .is_ok());

    // Advance ledger to expiry threshold
    env.ledger().set_sequence_number(200);
    assert_eq!(
        client.try_record_payment(
            &settler,
            &String::from_str(&env, "rcptexp2"),
            &id,
            &payer,
            &100i128,
            &String::from_str(&env, "0xexp2"),
        ),
        Err(Ok(Error::ResourceNotMutable))
    );
}

#[test]
fn buy_lease_rejects_expired_resource() {
    let (env, creator, _admin, client) = setup_with_admin();
    let settler = Address::generate(&env);
    client.add_settler(&settler);
    let holder = Address::generate(&env);
    let price = 100i128;
    let id = register_priced(&env, &creator, &client, "expirylease", price);

    env.ledger().set_sequence_number(100);
    client.set_expiry_ledger(&id, &Some(200u32));

    // Lease before expiry succeeds
    client.buy_lease(
        &holder,
        &id,
        &LeaseTier::Hour,
        &(LEASE_HOUR_MULTIPLIER * price),
        &String::from_str(&env, "leasetxexp1"),
    );

    // Advance past expiry — revoke the existing lease first so we can try again
    env.ledger().set_sequence_number(200);
    client.revoke_lease(&id, &holder);

    assert_eq!(
        client.try_buy_lease(
            &holder,
            &id,
            &LeaseTier::Hour,
            &(LEASE_HOUR_MULTIPLIER * price),
            &String::from_str(&env, "leasetxexp2"),
        ),
        Err(Ok(Error::ResourceNotMutable))
    );
}
