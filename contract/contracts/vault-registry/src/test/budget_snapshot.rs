// ── Hot-path budget / cost snapshot ──────────────────────────────────────────
//
// Captures Soroban CPU instruction and memory byte estimates for the four
// hot-path contract calls (`register`, `record_payment`, `buy_lease`,
// `list_page`) via `env.cost_estimate().budget()` and fails if either metric
// exceeds the checked-in baseline by more than `MAX_REGRESSION_PCT` percent.
//
// ## How to update the baseline
//
// 1. Run the snapshot test with stdout visible:
//
//    ```sh
//    cargo test --manifest-path contract/Cargo.toml \
//      hot_path_budget_snapshot -- --nocapture
//    ```
//
// 2. Copy the printed `cpu` and `mem` values into `BUDGET_BASELINES` below.
// 3. Commit the updated baseline together with the change that intentionally
//    shifted the cost and explain why in the commit message / PR description.

/// Maximum allowed increase over a checked-in baseline before the test fails.
const MAX_REGRESSION_PCT: u64 = 10;

struct BudgetBaseline {
    name: &'static str,
    cpu: u64,
    mem: u64,
}

/// Checked-in CPU instruction and memory byte baselines for hot paths.
/// Update these values following the instructions at the top of this file.
const BUDGET_BASELINES: [BudgetBaseline; 4] = [
    BudgetBaseline {
        name: "register",
        cpu: 0,
        mem: 0,
    },
    BudgetBaseline {
        name: "record_payment",
        cpu: 0,
        mem: 0,
    },
    BudgetBaseline {
        name: "buy_lease",
        cpu: 0,
        mem: 0,
    },
    BudgetBaseline {
        name: "list_page",
        cpu: 0,
        mem: 0,
    },
];

fn assert_within_budget(name: &str, cpu: u64, mem: u64) {
    let baseline = BUDGET_BASELINES
        .iter()
        .find(|b| b.name == name)
        .unwrap_or_else(|| panic!("missing budget baseline for `{name}`"));

    let cpu_limit = baseline.cpu.saturating_add(baseline.cpu * MAX_REGRESSION_PCT / 100);
    let mem_limit = baseline.mem.saturating_add(baseline.mem * MAX_REGRESSION_PCT / 100);

    std::println!(
        "[budget] {name}: cpu={cpu} (baseline={}, limit={cpu_limit}), mem={mem} (baseline={}, limit={mem_limit})",
        baseline.cpu,
        baseline.mem,
    );

    assert!(
        cpu <= cpu_limit,
        "CPU regression in `{name}`: measured {cpu} exceeds limit {cpu_limit} (baseline {}, +{MAX_REGRESSION_PCT}%)",
        baseline.cpu,
    );
    assert!(
        mem <= mem_limit,
        "Memory regression in `{name}`: measured {mem} exceeds limit {mem_limit} (baseline {}, +{MAX_REGRESSION_PCT}%)",
        baseline.mem,
    );
}

#[test]
fn hot_path_budget_snapshot() {
    let (env, creator, admin, client) = setup_with_admin();
    let settler = Address::generate(&env);
    let payer = Address::generate(&env);
    let holder = Address::generate(&env);
    client.set_payment_settler(&admin, &Some(settler.clone()));

    let res_id = String::from_str(&env, "budget-res-0001");
    let metadata = String::from_str(&env, "ipfs://QmBudgetSnapshot");
    let res_tags = tags(&env, &["alpha", "beta"]);
    let price = 1_000_000i128;

    // 1. register
    env.cost_estimate().budget().reset_default();
    client.register(&creator, &res_id, &price, &metadata, &res_tags);
    let cpu = env.cost_estimate().budget().cpu_instruction_cost();
    let mem = env.cost_estimate().budget().memory_byte_cost();
    assert_within_budget("register", cpu, mem);

    // 2. record_payment
    let receipt_id = String::from_str(&env, "budget-rcpt-0001");
    let pay_tx = String::from_str(&env, "budget-pay-tx-0001");
    env.cost_estimate().budget().reset_default();
    client.record_payment(&settler, &receipt_id, &res_id, &payer, &price, &pay_tx);
    let cpu = env.cost_estimate().budget().cpu_instruction_cost();
    let mem = env.cost_estimate().budget().memory_byte_cost();
    assert_within_budget("record_payment", cpu, mem);

    // 3. buy_lease
    let lease_tx = String::from_str(&env, "budget-lease-tx-0001");
    env.cost_estimate().budget().reset_default();
    client.buy_lease(&holder, &res_id, &LeaseTier::Hour, &price, &lease_tx);
    let cpu = env.cost_estimate().budget().cpu_instruction_cost();
    let mem = env.cost_estimate().budget().memory_byte_cost();
    assert_within_budget("buy_lease", cpu, mem);

    // 4. list_page (seed a few additional resources so paging does real work)
    for i in 2..=6 {
        let id = String::from_str(&env, &format!("budget-res-{i:04}"));
        client.register(&creator, &id, &price, &metadata, &res_tags);
    }
    env.cost_estimate().budget().reset_default();
    let page = client.list_page(&0, &5);
    let cpu = env.cost_estimate().budget().cpu_instruction_cost();
    let mem = env.cost_estimate().budget().memory_byte_cost();
    assert_eq!(page.items.len(), 5);
    assert_within_budget("list_page", cpu, mem);
}
