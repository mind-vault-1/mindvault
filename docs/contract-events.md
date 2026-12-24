# Vault-registry contract events

Each table row describes a Soroban contract event published by the
[vault-registry contract](../contract/contracts/vault-registry/src/lib.rs).
The first topic is the event name as a `Symbol`. Extra topics appear in the
listed order. Resource, receipt, and refund IDs are `String` values. Role
holders, buyers, creators, and admins in topics are `Address` values.

The published value is a single `ScVal`. Structs encode as maps keyed by
field name, tuples encode as vectors, and `()` encodes as void. See the
[indexing guide](contract-event-indexing.md) for decoding, event ordering,
and checkpointing.

## Event catalog

`Data` is the payload. `Emitted by` names the contract method; a method that
emits more than one event may be listed under [Ordering](contract-event-indexing.md#ordering).

### Resources

| Topic       | Extra topics     | Data                                                                                                                                                                                                   | Emitted by                                                                                                                   |
| ----------- | ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------- |
| `register`  | resource id      | `Resource { id, creator, price, metadata, listed, state, tags, verified, frozen, metadata_frozen_at, created_at, updated_at, dispute_flag, schema_version, version, content_hash, royalty_recipient }` | `register`, `register_with_hash`, `register_with_memo`, `register_batch` (successful items)                                  |
| `regmemo`   | resource id      | `memo_hash: BytesN<32>`                                                                                                                                                                                | `register_with_memo`, right after its `register`                                                                             |
| `setprice`  | —                | `PriceUpdated { id, old_price, new_price, updater, revision }`                                                                                                                                         | `set_price`, `set_price_many` (one event per resource)                                                                       |
| `updmeta`   | resource id      | `MetadataUpdateEvent { id, old_metadata, new_metadata, revision }`                                                                                                                                     | `update_metadata`, `update_metadata_at_revision`, `update_metadata_many`, `set_metadata_pointers` (when the primary changes) |
| `setptrs`   | resource id      | `MetadataPointers { pointers, primary }`                                                                                                                                                               | `set_metadata_pointers`                                                                                                      |
| `settags`   | resource id      | `(prev_tags: Vec<String>, next_tags: Vec<String>)`                                                                                                                                                     | `set_tags`                                                                                                                   |
| `setroyal`  | resource id      | `(old_recipient: Option<Address>, new_recipient: Option<Address>)`                                                                                                                                     | `set_royalty_recipient`                                                                                                      |
| `royopt`    | resource id      | `(creator: Address, previous: bool, opt_out: bool)`                                                                                                                                                    | `set_royalty_opt_out`                                                                                                        |
| `setlisted` | resource id      | `(old_listed: bool, new_listed: bool)`                                                                                                                                                                 | `set_listed`, `delist`, `set_listed_many` (changed items only for the batch)                                                 |
| `freeze`    | resource id      | `()`                                                                                                                                                                                                   | `freeze_metadata`                                                                                                            |
| `reactive`  | resource id      | `()`                                                                                                                                                                                                   | `reactivate_resource`                                                                                                        |
| `ttlext`    | resource id      | `()`                                                                                                                                                                                                   | `extend_resource_ttl`                                                                                                        |
| `verify`    | resource id      | `(old_status: VerificationStatus, new_status: VerificationStatus, attestation_hash: Option<String>)`                                                                                                   | `set_verification_status`                                                                                                    |
| `emdelist`  | resource id      | `EmergencyDelistEvent { id, admin, reason }`                                                                                                                                                           | `emergency_delist`                                                                                                           |
| `reindex`   | `old_count: u32` | `new_count: u32`                                                                                                                                                                                       | `repair_index`                                                                                                               |
| `retagidx`  | —                | `new_count: u32`, the number of unique ids reindexed                                                                                                                                                   | `repair_tag_index` (not emitted for an empty list)                                                                           |

### Ownership and terms

| Topic       | Extra topics | Data                                                                                      | Emitted by                                                                        |
| ----------- | ------------ | ----------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------- |
| `transfer`  | resource id  | `(previous_owner: Address, new_owner: Address)`                                           | `transfer_ownership`, `accept_transfer`, `transfer_ownership_with_terms`          |
| `propose`   | resource id  | `(owner: Address, proposed: Address)`                                                     | `propose_transfer`                                                                |
| `cancel`    | resource id  | `owner: Address`                                                                          | `cancel_transfer`                                                                 |
| `txfrterms` | resource id  | `TransferWithTermsEvent { id, previous_owner, new_owner, terms_hash, attestation_reset }` | `transfer_ownership_with_terms`                                                   |
| `setterms`  | creator      | `terms_hash: String`                                                                      | `set_terms_hash`, `transfer_ownership_with_terms` (when a terms hash is supplied) |
| `setregt`   | —            | `terms_hash: String`                                                                      | `set_registry_terms_hash`                                                         |

### Moderation

| Topic     | Extra topics | Data                                        | Emitted by                                                |
| --------- | ------------ | ------------------------------------------- | --------------------------------------------------------- |
| `flag`    | resource id  | `FlagEvent { id, moderator, reason }`       | `flag_resource`                                           |
| `unflag`  | resource id  | resource id (`String`)                      | `unflag_resource`, `force_resolve_flag` (after `flagfrc`) |
| `flagrsn` | resource id  | `(moderator: Address, reason_hash: String)` | `set_flag_reason_hash`                                    |
| `flagwin` | —            | `window_ledgers: u32`                       | `set_flag_resolution_window`                              |
| `flagfrc` | resource id  | `(admin: Address, deadline: u32)`           | `force_resolve_flag`                                      |

### Payments, refunds and receipts

| Topic       | Extra topics       | Data                                                                                                                                                                  | Emitted by                                                                                                                                           |
| ----------- | ------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| `payment`   | receipt id         | `PaymentReceipt { receipt_id, resource_id, payer, amount, state, tx_hash, recorded_at, ledger }`                                                                      | `record_payment`, `record_payment_with_memo`, `record_payment_idempotent` (new receipt only)                                                         |
| `nomemo`    | —                  | `(receipt_id: String, tx_hash: String)`, a provenance warning                                                                                                         | `record_payment`, after its `payment`                                                                                                                |
| `settle`    | receipt id         | `PaymentReceipt { .. }` with `state` `Settled`                                                                                                                        | `settle_payment`                                                                                                                                     |
| `refund`    | refund id          | `RefundReceipt { refund_id, payment_receipt_id, resource_id, recipient, amount, tx_hash, initiated_by, recorded_at, admin_override, remaining_balance, reason_hash }` | `record_creator_refund`, `record_creator_refund_reason`, `record_admin_refund`, `record_admin_refund_with_reason`                                    |
| `refwin`    | admin              | `(old_window: u32, new_window: u32)` in ledgers                                                                                                                       | `set_refund_window`                                                                                                                                  |
| `simvalid`  | —                  | `(passed: bool, error_code: Option<u32>)`                                                                                                                             | `simulate_record_payment` (observable on-chain when submitted and validation succeeds. The failure branch returns an error and rolls back its event) |
| `anchor`    | resource id        | `PurchaseReceiptAnchor { resource_id, buyer, receipt_hash, ledger }`                                                                                                  | `anchor_purchase_receipt`, `attempt_anchor_purchase_receipt`, `retry_anchor_purchase_receipt`, `override_purchase_receipt_anchor`                    |
| `anchrfail` | resource id        | `AnchorFailure { resource_id, buyer, receipt_hash, reason, ledger }`                                                                                                  | `record_anchor_failure` and failed anchor attempts or retries that report a failure                                                                  |
| `anchrxhst` | resource id, buyer | `AnchorAttempts { attempts, last_attempt_ledger }`, the final count                                                                                                   | `attempt_anchor_purchase_receipt`, `retry_anchor_purchase_receipt` (when a counted failure reaches the attempt limit)                                |
| `lease`     | resource id        | `Lease { resource_id, holder, tier, start_ledger, expiry_ledger, amount, tx_hash, state, recorded_at }`                                                               | `buy_lease`, `record_lease`, `extend_lease`                                                                                                          |
| `leasesetl` | resource id        | `Lease` with `state` `Active`                                                                                                                                         | `settle_lease`                                                                                                                                       |
| `leaserevk` | resource id        | `Lease` with `state` `Revoked`                                                                                                                                        | `revoke_lease`                                                                                                                                       |
| `leasernew` | resource id        | `Lease` with the renewed expiry                                                                                                                                       | `renew_lease`                                                                                                                                        |

### Fees

| Topic      | Extra topics | Data                                                                 | Emitted by                            |
| ---------- | ------------ | -------------------------------------------------------------------- | ------------------------------------- |
| `setfee`   | —            | `FeeConfigUpdated { old_config, new_config }`                        | `set_fee_config`, `set_fee_recipient` |
| `setdest`  | —            | `FeeDestinationUpdated { old_destination, new_destination, ledger }` | `set_fee_destination`                 |
| `claimfee` | —            | `FeesClaimed { claimed_amount, remaining_amount }`                   | `claim_fees`                          |

### Roles and governance

| Topic       | Extra topics | Data                                                                                  | Emitted by                                                         |
| ----------- | ------------ | ------------------------------------------------------------------------------------- | ------------------------------------------------------------------ |
| `addverif`  | verifier     | `RoleChange { admin, target, granted: true }`                                         | `add_verifier`, `rotate_verifier`, `accept_verifier_rotation`      |
| `rmverif`   | verifier     | `RoleChange { admin, target, granted: false }`                                        | `remove_verifier`, `rotate_verifier`, `accept_verifier_rotation`   |
| `verrot`    | old verifier | `VerifierRotation { admin, old_verifier, new_verifier, ledger }`                      | `rotate_verifier`                                                  |
| `vercfg`    | —            | `VerifierConfigChange { version, action, admin, verifier, previous, ledger }`         | `add_verifier`, `remove_verifier`, `rotate_verifier`               |
| `verprop`   | old verifier | `PendingVerifierRotation { admin, old_verifier, new_verifier, nominated_at, expiry }` | `propose_verifier_rotation`                                        |
| `veracc`    | old verifier | `VerifierRotation { admin, old_verifier, new_verifier, ledger }`                      | `accept_verifier_rotation`                                         |
| `vercncl`   | —            | `(old_verifier: Address, new_verifier: Address, admin: Address)`                      | `cancel_verifier_rotation`                                         |
| `addmod`    | moderator    | `RoleChange { admin, target, granted: true }`                                         | `add_moderator`                                                    |
| `rmmod`     | moderator    | `RoleChange { admin, target, granted: false }`                                        | `remove_moderator`                                                 |
| `addsettlr` | settler      | `RoleChange { admin, target, granted: true }`                                         | `add_settler`                                                      |
| `rmsettlr`  | settler      | `RoleChange { admin, target, granted: false }`                                        | `remove_settler`                                                   |
| `setadmin`  | —            | `admin: Address`                                                                      | the first `nominate_new_admin` (bootstrap), `bootstrap_dual_admin` |
| `nomadmin`  | —            | `new_admin: Address`, the nominee                                                     | `nominate_new_admin` once an admin exists                          |
| `nomcncl`   | —            | `(nominee: Address, admin: Address)`                                                  | `cancel_admin_nomination`                                          |
| `accadmin`  | —            | `new_admin: Address`                                                                  | `accept_admin`                                                     |
| `setrecov`  | —            | `recovery_admin: Option<Address>`                                                     | `set_recovery_admin`, `bootstrap_dual_admin`                       |
| `recover`   | —            | `(old_admin: Address, new_admin: Address)`                                            | `recover_admin`                                                    |
| `netinit`   | —            | `network_id: BytesN<32>`                                                              | `initialize_network` (once per deployment)                         |

### Pause and maintenance

| Topic                 | Extra topics | Data                                                  | Emitted by                                       |
| --------------------- | ------------ | ----------------------------------------------------- | ------------------------------------------------ |
| `pause`               | admin        | `(paused: bool, admin: Address)`                      | `set_paused`, `set_paused_until`                 |
| `pause_until`         | admin        | `(pause_until: u64, admin: Address)`                  | `set_paused_until`                               |
| `payment_pause`       | admin        | `(paused: bool, admin: Address)`                      | `set_payment_paused`, `set_payment_paused_until` |
| `payment_pause_until` | admin        | `(pause_until: u64, admin: Address)`                  | `set_payment_paused_until`                       |
| `mntstat`             | —            | `MaintenanceStatusEvent { kind, reason_code, admin }` | `set_maintenance_status`                         |

Unknown topics will appear as the contract grows. Skip and log them rather
than failing: an indexer that stops on an unknown topic stops following the
registry.
