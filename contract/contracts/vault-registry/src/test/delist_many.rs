// ── Issue #1369: delist_many batch delist for creators ──────────────────────
//
// Mirrors the `set_listed_many` suite in
// `src/test/stellar_wave_1168_1169_1170_1177.rs`: one authorization for a
// bounded batch, atomic validation-before-mutation, and unchanged state,
// counters, and events on any rejected batch. Helpers (`setup`,
// `register_default`, `setlisted_events`, `no_contract_events`) come from the
// shared single test namespace assembled by `src/test.rs`.

#[test]
fn delist_many_delists_owned_resources_in_one_call() {
    let (env, creator, client) = setup();
    let other = Address::generate(&env);
    let a = register_default(&env, &creator, &client, "sw1369a");
    let b = register_default(&env, &creator, &client, "sw1369b");
    let foreign = register_default(&env, &other, &client, "sw1369for");
    assert_eq!(client.listed_count(), 3);
    assert_eq!(client.creator_listed_count(&creator), 2);

    client.delist_many(&creator, &Vec::from_array(&env, [a.clone(), b.clone()]));

    assert_eq!(setlisted_events(&env), 2);
    assert_eq!(client.get_resource_state(&a), ResourceState::Delisted);
    assert_eq!(client.get_resource_state(&b), ResourceState::Delisted);
    assert!(!client.get(&a).listed);
    assert!(!client.get(&b).listed);
    // A resource the caller does not own is untouched.
    assert_eq!(client.get_resource_state(&foreign), ResourceState::Listed);
    assert_eq!(client.listed_count(), 1);
    assert_eq!(client.creator_listed_count(&creator), 0);
    assert_eq!(client.creator_listed_count(&other), 1);
}

#[test]
fn delist_many_is_atomic_when_a_later_id_fails() {
    let (env, creator, admin, client) = setup_with_admin();
    let other = Address::generate(&env);
    let a = register_default(&env, &creator, &client, "sw1369atoma");
    let frozen = register_default(&env, &creator, &client, "sw1369atomf");
    let foreign = register_default(&env, &other, &client, "sw1369atomx");
    let disputed = register_default(&env, &creator, &client, "sw1369atomd");
    let gone = register_default(&env, &creator, &client, "sw1369atomt");
    client.freeze_resource(&frozen);
    client.open_dispute(&disputed, &admin);
    client.tombstone_resource(&gone, &admin);
    let listed_before = client.listed_count();

    let cases = [
        (frozen.clone(), Error::InvalidLifecycleTransition),
        (disputed.clone(), Error::InvalidLifecycleTransition),
        (gone.clone(), Error::InvalidLifecycleTransition),
        (foreign.clone(), Error::Unauthorized),
        (String::from_str(&env, "sw1369missing"), Error::NotFound),
        (String::from_str(&env, ""), Error::InvalidResourceId),
    ];
    for (bad, expected) in cases {
        let batch = Vec::from_array(&env, [a.clone(), bad]);
        assert_eq!(client.try_delist_many(&creator, &batch), Err(Ok(expected)));
        assert!(no_contract_events(&env));
        assert_eq!(client.get_resource_state(&a), ResourceState::Listed);
        assert_eq!(client.listed_count(), listed_before);
    }
}

#[test]
fn delist_many_bounds_the_batch_size() {
    let (env, creator, client) = setup();
    assert_eq!(
        client.try_delist_many(&creator, &Vec::new(&env)),
        Err(Ok(Error::BatchTooLarge))
    );

    let id = register_default(&env, &creator, &client, "sw1369cap");
    let mut full = Vec::new(&env);
    for _ in 0..MAX_BATCH_DELIST {
        full.push_back(id.clone());
    }
    client.delist_many(&creator, &full);
    assert_eq!(client.get_resource_state(&id), ResourceState::Delisted);

    full.push_back(id.clone());
    assert_eq!(
        client.try_delist_many(&creator, &full),
        Err(Ok(Error::BatchTooLarge))
    );
    assert_eq!(client.get_resource_state(&id), ResourceState::Delisted);
}

#[test]
fn delist_many_skips_already_delisted_and_duplicate_ids() {
    let (env, creator, client) = setup();
    let a = register_default(&env, &creator, &client, "sw1369noop");
    let b = register_default(&env, &creator, &client, "sw1369dup");
    client.delist(&b);

    client.delist_many(
        &creator,
        &Vec::from_array(&env, [a.clone(), b.clone(), b.clone()]),
    );

    // The Env exposes the events of the most recent invocation, so the batch's
    // own event stream holds exactly one `setlisted`: `a` transitions, the
    // already-delisted duplicate ids are skipped without a write or an event.
    assert_eq!(setlisted_events(&env), 1);
    assert_eq!(client.get_resource_state(&a), ResourceState::Delisted);
    assert_eq!(client.get_resource_state(&b), ResourceState::Delisted);
    assert_eq!(client.listed_count(), 0);
}

#[test]
fn delist_many_requires_creator_auth_and_an_unpaused_registry() {
    let (env, owner, _stranger, client, id) = setup_strict_auth();
    let batch = Vec::from_array(&env, [id.clone()]);
    assert!(client.try_delist_many(&owner, &batch).is_err());
    assert_eq!(client.get_resource_state(&id), ResourceState::Listed);

    let (env, creator, admin, client) = setup_with_admin();
    let id = register_default(&env, &creator, &client, "sw1369pause");
    client.set_paused(&admin, &true);
    assert_eq!(
        client.try_delist_many(&creator, &Vec::from_array(&env, [id.clone()])),
        Err(Ok(Error::ContractPaused))
    );
    assert_eq!(client.get_resource_state(&id), ResourceState::Listed);
}
