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
