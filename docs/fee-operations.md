# Fee Operations (Operator How-To)

This guide is for the operator who holds the vault-registry **admin** key. It
covers how to set the platform fee and royalty rates, choose where the platform
fee goes, and acknowledge (claim) accrued fees so the recipient can be rotated
safely. The reasoning behind these choices is in the
[fee configuration ADR](adr-fee-config.md). Struct layouts and settlement
rounding are in the contract README's
[fee / royalty configuration](../contract/README.md#fee--royalty-configuration)
section.

> **The registry is non-custodial.** It records the agreed fee split and keeps
> a running total of accrued platform fees, but it never holds, sends, or burns
> USDC. Off-chain settlement (the x402 facilitator or a future settlement
> contract) reads this configuration and moves the funds.

## Before you start

- You need the current admin key. Every write method below calls
  `require_auth` on the stored admin and fails with `AdminNotSet` (18) if no
  admin has been bootstrapped. See the
  [admin lifecycle](../contract/README.md#role-management-flows).
- Every write method fails with `ContractPaused` (40) while the registry is
  paused.
- Rates are in **basis points** (bps): 100 bps = 1 %, and the denominator is
  `FEE_BPS_DENOM` = 10,000. Amounts are in USDC base units (stroops):
  1 USDC = 10,000,000.
- Fee recipient and charity addresses cannot be the registry contract itself
  (`InvalidAddress`, 67).

MindVault has no dedicated fee CLI. The examples call the contract with
`stellar contract invoke`, in the same style as the
[upgrade checklist](contract-upgrade-checklist.md). They assume:

```bash
export NETWORK=testnet
export VAULT_REGISTRY_CONTRACT_ID=C...   # same value as server/.env
# <ADMIN_KEY> is the stellar CLI identity (or secret) of the current admin
```

Struct and enum arguments are passed as JSON. Run
`stellar contract invoke --network $NETWORK --id $VAULT_REGISTRY_CONTRACT_ID -- <method> --help`
to see the exact argument shape your CLI version expects.

## 1. Inspect the current configuration

None of these reads need a signature.

```bash
# Option<FeeConfig>: None until set_fee_config is first called
stellar contract invoke --network $NETWORK --id $VAULT_REGISTRY_CONTRACT_ID -- get_fee_config

# FeeDestinationConfig: { bps: 0, destination: None } by default
stellar contract invoke --network $NETWORK --id $VAULT_REGISTRY_CONTRACT_ID -- get_fee_destination

# i128: platform fees accrued since the last claim_fees, in stroops
stellar contract invoke --network $NETWORK --id $VAULT_REGISTRY_CONTRACT_ID -- get_accrued_fees

# Preview the split for a 1 USDC sale (amount in stroops)
stellar contract invoke --network $NETWORK --id $VAULT_REGISTRY_CONTRACT_ID \
  -- preview_fee_split --amount 10000000
```

`preview_fee_split` returns `{ amount, platform_fee, royalty_amount,
creator_amount, platform_fee_bps, royalty_bps }`. It uses the same floor
division as settlement, and fails with `InvalidPrice` if `amount <= 0` or
`amount > MAX_PRICE`.

AI agents can read the same data through the read-only MCP tool
`mindvault_fee_config` (see the [MCP tool reference](mcp-tool-reference.md)).
The MCP server has no tools for changing fees.

## 2. Set fee rates

`set_fee_config(config)` stores the single registry-wide `FeeConfig`:

| Field              | Type              | Meaning                                                                                        |
| ------------------ | ----------------- | ---------------------------------------------------------------------------------------------- |
| `platform_fee_bps` | `u32`             | Platform's share of each sale.                                                                 |
| `royalty_bps`      | `u32`             | Creator royalty share.                                                                         |
| `fee_recipient`    | `Option<Address>` | Where the platform fee should go. If `None`, no platform fee is collected and nothing accrues. |

```bash
# 2.5 % platform fee, no royalty, fees go to the platform wallet
stellar contract invoke --network $NETWORK --id $VAULT_REGISTRY_CONTRACT_ID \
  --source <ADMIN_KEY> -- set_fee_config \
  --config '{"platform_fee_bps":250,"royalty_bps":0,"fee_recipient":"<PLATFORM_WALLET_ADDRESS>"}'
```

The contract checks these rules in order and rejects the call without writing
anything if one fails:

| Rule                                                                                                                                    | Error                         |
| --------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------- |
| `platform_fee_bps` ≤ `MAX_FEE_BPS` (5,000 = 50 %)                                                                                       | `FeeBpsTooHigh` (34)          |
| `royalty_bps` ≤ `MAX_FEE_BPS`                                                                                                           | `FeeBpsTooHigh` (34)          |
| `platform_fee_bps + royalty_bps` ≤ `MAX_FEE_BPS`                                                                                        | `TotalFeeTooHigh` (35)        |
| The current fee destination is still valid with the new config (see [section 4](#4-route-part-of-the-platform-fee-optional))            | `TotalFeeTooHigh` (35)        |
| `platform_fee_bps + royalty_bps` is below the active-lease price floor (the lowest price of any resource that has had a lease recorded) | `LeaseFeeConfigConflict` (58) |
| If `fee_recipient` changes, accrued fees must be `0`                                                                                    | `UnclaimedFees` (57)          |

On success the call emits `setfee` with `FeeConfigUpdated { old_config,
new_config }`. `old_config` is `None` on the first set.

Things to keep in mind:

- **Prices must stay above the combined fee.** Every later `register`,
  `set_price`, and `set_price_many` requires `price > platform_fee_bps +
royalty_bps`. The comparison is numeric, between the price in stroops and
  the combined bps, and failure returns `InvalidPrice` (3). Together with the
  50 % cap, this guarantees creators receive a positive remainder of at least
  `MIN_CREATOR_SHARE_BPS` (50 %).
- **The lease floor only goes down.** It is lowered whenever a lease is
  written on a cheaper resource, and it is not raised when leases expire. You
  may therefore hit `LeaseFeeConfigConflict` even after the cheap lease has
  ended. See the [lease ADR](adr-time-limited-access-leases.md).
- **There are no per-resource fee rates.** Creators can only redirect or opt
  out of royalties for their own resources, using `set_royalty_recipient`
  (MCP: `mindvault_royalty`) and `set_royalty_opt_out`. Both need the
  creator's signature, so operators cannot set them.

## 3. Change the fee recipient

To change only the recipient and keep the rates, use `set_fee_recipient`:

```bash
stellar contract invoke --network $NETWORK --id $VAULT_REGISTRY_CONTRACT_ID \
  --source <ADMIN_KEY> -- set_fee_recipient --recipient <NEW_RECIPIENT_ADDRESS>
```

- Fails with `FeeConfigNotSet` (49) if `set_fee_config` has never been
  called.
- Fails with `UnclaimedFees` (57) if the recipient changes while accrued fees
  are not zero. Claim first (see [section 5](#5-claim-accrued-fees)).
- Pass `None` to clear the recipient. Off-chain settlement treats a cleared
  recipient as "no platform fee collected".
- Emits `setfee`, the same event as `set_fee_config`.

## 4. Route part of the platform fee (optional)

`set_fee_destination(config)` sends a share of the **platform fee** (not of
the gross price) to a burn or charity destination. Whatever is left goes to
`fee_recipient`.

| Field         | Type             | Meaning                                                          |
| ------------- | ---------------- | ---------------------------------------------------------------- |
| `bps`         | `u32`            | Share of the platform fee, 0–10,000 (`MAX_FEE_DESTINATION_BPS`). |
| `destination` | `FeeDestination` | `None`, `Burn`, or `Charity(Address)`.                           |

```bash
# Send 10 % of the platform fee to Burn
stellar contract invoke --network $NETWORK --id $VAULT_REGISTRY_CONTRACT_ID \
  --source <ADMIN_KEY> -- set_fee_destination \
  --config '{"bps":1000,"destination":"Burn"}'
```

`Charity(Address)` is a tuple variant. Check `-- set_fee_destination --help`
for how your CLI version encodes it.

Validation:

| Rule                                                                                                                       | Error                  |
| -------------------------------------------------------------------------------------------------------------------------- | ---------------------- |
| A fee config must already exist                                                                                            | `FeeConfigNotSet` (49) |
| `bps` ≤ 10,000                                                                                                             | `FeeBpsTooHigh` (34)   |
| `None` requires `bps == 0`; `Burn` and `Charity` require `bps > 0`                                                         | `TotalFeeTooHigh` (35) |
| An active route (`bps > 0`) requires `platform_fee_bps > 0`                                                                | `TotalFeeTooHigh` (35) |
| A partial route (`bps < 10,000`) requires a `fee_recipient`                                                                | `TotalFeeTooHigh` (35) |
| Accrued fees must be `0`. This applies to **every** `set_fee_destination` call, not only ones that change the destination. | `UnclaimedFees` (57)   |

Emits `setdest` with `FeeDestinationUpdated { old_destination,
new_destination, ledger }`. The event records the approved routing policy.
Off-chain settlement still has to carry out the transfer or burn and publish
its own transaction evidence.

## 5. Claim accrued fees

Each time `settle_payment` moves a receipt to `Settled`, the contract adds
`floor(amount * platform_fee_bps / 10,000)` to an accrued-fee counter, but
only when `platform_fee_bps > 0` and `fee_recipient` is set. Royalties are not
tracked by this counter. Refunds recorded later do not reduce it.

`claim_fees()` is the admin's confirmation that the current recipient has
received everything that accrued off-chain. It resets the counter to `0`,
returns the amount it cleared, and emits `claimfee` with `FeesClaimed {
claimed_amount, remaining_amount }` (`remaining_amount` is always `0`). It
emits the event even when nothing had accrued. It **does not transfer any
USDC**.

```bash
# 1. Check the outstanding balance
stellar contract invoke --network $NETWORK --id $VAULT_REGISTRY_CONTRACT_ID -- get_accrued_fees

# 2. Confirm off-chain that the current fee_recipient received that amount

# 3. Acknowledge it
stellar contract invoke --network $NETWORK --id $VAULT_REGISTRY_CONTRACT_ID \
  --source <ADMIN_KEY> -- claim_fees
```

## Runbook: rotate the fee recipient

1. Optionally pause payments (`set_payment_paused`) so no settlement accrues
   new fees between the claim and the rotation.
2. Run `get_accrued_fees` and reconcile that amount against the current
   recipient's incoming USDC transfers.
3. Run `claim_fees`.
4. Run `set_fee_recipient` (or `set_fee_config` with the new
   `fee_recipient`), and `set_fee_destination` if the routing also changes.
5. Unpause payments if you paused them, and confirm the new state with
   `get_fee_config` and `get_fee_destination`.
6. Check that indexers picked up the `claimfee`, `setfee`, and `setdest`
   events (see [contract event indexing](contract-event-indexing.md)).

## Error reference

| Code | Name                     | Typical cause                                                                             |
| ---- | ------------------------ | ----------------------------------------------------------------------------------------- |
| 3    | `InvalidPrice`           | `preview_fee_split` amount out of range, or a later price not above the combined fee bps. |
| 18   | `AdminNotSet`            | No admin bootstrapped yet.                                                                |
| 34   | `FeeBpsTooHigh`          | A single rate above 5,000 bps, or destination `bps` above 10,000.                         |
| 35   | `TotalFeeTooHigh`        | Combined rate above 5,000 bps, or an invalid destination/recipient combination.           |
| 40   | `ContractPaused`         | Registry is paused.                                                                       |
| 49   | `FeeConfigNotSet`        | `set_fee_recipient` / `set_fee_destination` before `set_fee_config`.                      |
| 57   | `UnclaimedFees`          | Recipient or destination change while accrued fees are not zero.                          |
| 58   | `LeaseFeeConfigConflict` | Combined bps at or above the active-lease price floor.                                    |
| 67   | `InvalidAddress`         | Recipient or charity address is the registry contract itself.                             |

The full list is in the contract README's [error codes](../contract/README.md#error-codes).
