// ─── Stellar Wave 12: lease listing reads and admin lease config ───────────
//
// #1351 `list_leases_by_holder`, #1352 `list_leases_by_resource`, and
// #1354 admin-configurable lease tier multipliers.

/// Register `ids` and record an `Active` Day lease for `holder` on each.
fn wave12_record_day_leases<'a>(
    env: &Env,
    creator: &Address,
    settler: &Address,
    client: &VaultRegistryClient<'a>,
    ids: &[&str],
    holder: &Address,
) -> Vec<String> {
    let mut registered = Vec::new(env);
    for (i, id) in ids.iter().enumerate() {
        let id = register_priced(env, creator, client, id, 100i128);
        client.record_lease(
            settler,
            holder,
            &id,
            &LeaseTier::Day,
            &(LEASE_DAY_MULTIPLIER * 100),
            &String::from_str(env, &format!("wave12tx{i}")),
        );
        registered.push_back(id);
    }
    registered
}

#[test]
fn list_leases_by_holder_returns_capped_pages_as_a_vector() {
    let (env, creator, _admin, client) = setup_with_admin();
    let settler = Address::generate(&env);
    client.add_settler(&settler);
    let holder = Address::generate(&env);
    wave12_record_day_leases(
        &env,
        &creator,
        &settler,
        &client,
        &["lshb0", "lshb1", "lshb2"],
        &holder,
    );

    // Two pages of two and one, driven purely by the cursor — no resource
    // ids are ever supplied by the caller.
    let page1 = client.list_leases_by_holder(&holder, &0u32, &2u32);
    assert_eq!(page1.len(), 2);
    let page2 = client.list_leases_by_holder(&holder, &2u32, &2u32);
    assert_eq!(page2.len(), 1);

    // The limit is capped the same way other page reads cap it.
    let capped = client.list_leases_by_holder(&holder, &0u32, &u32::MAX);
    assert_eq!(capped.len(), 3);
    assert!(capped.iter().all(|lease| lease.holder == holder));

    // A holder with no leases gets an empty vector.
    let stranger = Address::generate(&env);
    assert_eq!(
        client.list_leases_by_holder(&stranger, &0u32, &20u32).len(),
        0
    );
}

#[test]
fn list_leases_by_resource_pages_past_expired_and_revoked_leases() {
    let (env, creator, _admin, client) = setup_with_admin();
    let settler = Address::generate(&env);
    client.add_settler(&settler);
    let id = register_priced(&env, &creator, &client, "lsr0", 100i128);

    let holder_a = Address::generate(&env);
    let holder_b = Address::generate(&env);
    let holder_c = Address::generate(&env);
    let holder_d = Address::generate(&env);
    let day_amount = LEASE_DAY_MULTIPLIER * 100;

    client.record_lease(
        &settler,
        &holder_a,
        &id,
        &LeaseTier::Day,
        &day_amount,
        &String::from_str(&env, "txa"),
    );
    client.record_lease(
        &settler,
        &holder_b,
        &id,
        &LeaseTier::Day,
        &day_amount,
        &String::from_str(&env, "txb"),
    );
    // The resource creator revokes holder_b's lease.
    client.revoke_lease(&id, &holder_b);

    // holder_c's Hour lease expires before the assertions below run.
    env.ledger().set_sequence_number(100);
    client.record_lease(
        &settler,
        &holder_c,
        &id,
        &LeaseTier::Hour,
        &(LEASE_HOUR_MULTIPLIER * 100),
        &String::from_str(&env, "txc"),
    );
    env.ledger().set_sequence_number(100 + LEASE_HOUR_LEDGERS);

    client.record_lease(
        &settler,
        &holder_d,
        &id,
        &LeaseTier::Day,
        &day_amount,
        &String::from_str(&env, "txd"),
    );

    // Only access-granting leases come back, in first-recorded order.
    let active = client.list_leases_by_resource(&id, &0u32, &20u32);
    assert_eq!(active.len(), 2);
    assert_eq!(active.get(0).unwrap().holder, holder_a);
    assert_eq!(active.get(1).unwrap().holder, holder_d);

    // A one-item scan advances the cursor past the revoked and expired
    // entries without returning them, so paging always terminates.
    assert_eq!(client.list_leases_by_resource(&id, &0u32, &1u32).len(), 1);
    assert_eq!(client.list_leases_by_resource(&id, &1u32, &1u32).len(), 0);
    assert_eq!(client.list_leases_by_resource(&id, &2u32, &1u32).len(), 0);
    assert_eq!(client.list_leases_by_resource(&id, &3u32, &1u32).len(), 1);

    // The limit is capped the same way other page reads cap it.
    assert_eq!(
        client.list_leases_by_resource(&id, &0u32, &u32::MAX).len(),
        2
    );

    // An unknown resource has an empty index rather than an error.
    let missing = String::from_str(&env, "nosuchres");
    assert_eq!(
        client
            .list_leases_by_resource(&missing, &0u32, &20u32)
            .len(),
        0
    );
}

#[test]
fn lease_config_falls_back_to_constants_until_an_admin_sets_one() {
    let (env, creator, _admin, client) = setup_with_admin();
    let id = register_priced(&env, &creator, &client, "lscfg", 100i128);

    // No config stored: the compile-time multipliers apply.
    let defaults = client.get_lease_config();
    assert_eq!(defaults.hour_multiplier, LEASE_HOUR_MULTIPLIER);
    assert_eq!(defaults.day_multiplier, LEASE_DAY_MULTIPLIER);
    assert_eq!(defaults.week_multiplier, LEASE_WEEK_MULTIPLIER);
    assert_eq!(client.lease_price(&id, &LeaseTier::Hour), 100i128);
    assert_eq!(client.lease_price(&id, &LeaseTier::Day), 500i128);
    assert_eq!(client.lease_price(&id, &LeaseTier::Week), 2_000i128);

    // An admin tunes the multipliers and every price read follows.
    let tuned = LeaseConfig {
        hour_multiplier: 2,
        day_multiplier: 10,
        week_multiplier: 40,
    };
    client.set_lease_config(&tuned);
    assert_eq!(client.get_lease_config(), tuned);
    assert_eq!(client.lease_price(&id, &LeaseTier::Hour), 200i128);
    assert_eq!(client.lease_price(&id, &LeaseTier::Day), 1_000i128);
    assert_eq!(client.lease_quote(&id, &LeaseTier::Week).price, 4_000i128);

    // A non-positive multiplier is rejected and the stored config survives.
    let invalid = LeaseConfig {
        hour_multiplier: 0,
        day_multiplier: 10,
        week_multiplier: 40,
    };
    assert_eq!(
        client.try_set_lease_config(&invalid),
        Err(Ok(Error::InvalidPrice))
    );
    assert_eq!(client.get_lease_config(), tuned);

    // Lease purchases validate their amount against the configured price.
    let holder = Address::generate(&env);
    assert_eq!(
        client.try_buy_lease(
            &holder,
            &id,
            &LeaseTier::Day,
            &(LEASE_DAY_MULTIPLIER * 100),
            &String::from_str(&env, "cfgtx")
        ),
        Err(Ok(Error::PaymentAmountMismatch))
    );
}

#[test]
fn set_lease_config_requires_a_bootstrapped_admin() {
    let (_env, _creator, client) = setup();
    let config = LeaseConfig {
        hour_multiplier: 2,
        day_multiplier: 10,
        week_multiplier: 40,
    };
    assert_eq!(
        client.try_set_lease_config(&config),
        Err(Ok(Error::AdminNotSet))
    );

    // Reads still fall back to the compile-time constants.
    let defaults = client.get_lease_config();
    assert_eq!(defaults.hour_multiplier, LEASE_HOUR_MULTIPLIER);
    assert_eq!(defaults.day_multiplier, LEASE_DAY_MULTIPLIER);
    assert_eq!(defaults.week_multiplier, LEASE_WEEK_MULTIPLIER);
}
