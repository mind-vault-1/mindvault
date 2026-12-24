// Tests for issue #1365: creator_sales_total

#[test]
fn creator_sales_total_returns_zero_for_new_creator() {
    let (_env, creator, client) = setup();
    assert_eq!(client.creator_sales_total(&creator), 0u32);
}

#[test]
fn creator_sales_total_counts_only_settled_payments_and_isolates_creators() {
    let (env, creator_a, client) = setup();
    let (_admin, settler) = make_settler(&env, &client);
    let creator_b = Address::generate(&env);
    let payer = Address::generate(&env);

    let res_a = String::from_str(&env, "sales-a");
    let res_b = String::from_str(&env, "sales-b");
    let price = 1_000_000i128;

    client.register(
        &creator_a,
        &res_a,
        &price,
        &String::from_str(&env, "ipfs://sales-a"),
        &empty_tags(&env),
    );
    client.register(
        &creator_b,
        &res_b,
        &price,
        &String::from_str(&env, "ipfs://sales-b"),
        &empty_tags(&env),
    );

    // Recorded (unsettled) payment must not increment creator_sales_total.
    let r_unsettled = String::from_str(&env, "sales-r0");
    client.record_payment(
        &settler,
        &r_unsettled,
        &res_a,
        &payer,
        &price,
        &String::from_str(&env, "txhash-sales-0"),
    );
    assert_eq!(client.creator_sales_total(&creator_a), 0u32);

    // Settle two payments for creator_a.
    client.settle_payment(&settler, &r_unsettled);
    assert_eq!(client.creator_sales_total(&creator_a), 1u32);
    assert_eq!(client.creator_sales_total(&creator_b), 0u32);

    let r_a2 = String::from_str(&env, "sales-r1");
    client.record_payment(
        &settler,
        &r_a2,
        &res_a,
        &payer,
        &price,
        &String::from_str(&env, "txhash-sales-1"),
    );
    client.settle_payment(&settler, &r_a2);

    assert_eq!(client.creator_sales_total(&creator_a), 2u32);
    assert_eq!(
        client.creator_sales_total(&creator_a),
        client.creator_earnings_estimate(&creator_a).settled_count
    );

    // Settle one payment for creator_b.
    let r_b1 = String::from_str(&env, "sales-r2");
    client.record_payment(
        &settler,
        &r_b1,
        &res_b,
        &payer,
        &price,
        &String::from_str(&env, "txhash-sales-2"),
    );
    client.settle_payment(&settler, &r_b1);

    assert_eq!(client.creator_sales_total(&creator_a), 2u32);
    assert_eq!(client.creator_sales_total(&creator_b), 1u32);
}
