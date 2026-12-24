# Moderation Workflow: Flag → Dispute → Resolve

This page explains how the `vault-registry` contract handles content
moderation: who can do what, how a resource is flagged and disputed, and how a
dispute ends in a resolution, an emergency delist, or a tombstone. Everything
here is enforced on-chain by
[`contract/contracts/vault-registry/src/lib.rs`](../contract/contracts/vault-registry/src/lib.rs).
Per-method signatures are in the [contract method table](../contract/README.md#methods),
and the grouped authorization matrix is in
[contract roles and authorization](contract-roles-authorization.md).

Moderation uses two separate pieces of state on each `Resource`:

| State               | Field                                                                             | Changed by                                         | What it does                                                                                                                                               |
| ------------------- | --------------------------------------------------------------------------------- | -------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Dispute flag**    | `dispute_flag: DisputeFlag` (`NoFlag` or `Flagged(FlagReason)`)                   | Moderators (and the admin, once a flag is overdue) | A marker. Flagging does **not** delist, freeze, or delete the resource. Clients can filter on it, and it stops the creator from reactivating the resource. |
| **Lifecycle state** | `state: ResourceState` (`Listed`, `Delisted`, `Frozen`, `Disputed`, `Tombstoned`) | Creator and admin                                  | Controls catalog visibility, whether payments and leases are accepted, and whether the creator can change the resource.                                    |

A moderator flag is how a report gets raised. The admin then decides whether to
move the resource into the `Disputed` lifecycle state and how to end it. The
two are independent: opening a dispute does not need a flag, and flagging does
not open a dispute.

## Roles

| Role          | How it is granted                                                                                                                                                                       | Moderation powers                                                                                                                                                           |
| ------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Admin**     | Single holder, set by `nominate_new_admin` / `accept_admin` (see the [admin lifecycle](../contract/README.md#role-management-flows))                                                    | Grants and revokes moderators; sets the flag resolution window; force-clears overdue flags; opens and resolves disputes; emergency-delists; tombstones.                     |
| **Moderator** | `add_moderator(moderator)` / `remove_moderator(moderator)`, admin-signed. A role can have at most `MAX_ROLE_HOLDERS` (32) holders at once; going over fails with `RoleCapacityReached`. | Flags and unflags resources, attaches a reason hash, and reads the tombstone history. Moderators **cannot** change lifecycle state.                                         |
| **Creator**   | Owner of the resource                                                                                                                                                                   | Lists, delists, and freezes their own active resources. Returns a `Frozen` or `Delisted` resource to `Listed` with `reactivate_resource`, but only while it is not flagged. |

Use `is_moderator(address)` to check a single address, or
`role_inventory_page(role, cursor, limit)` with `RoleKind::Moderator` (`2`) to
list all current holders. Granting and revoking emit `addmod` and `rmmod`.

## 1. Flagging (moderator)

| Method                                             | Auth      | Behavior                                                                                                                                                                                                                                                                                                |
| -------------------------------------------------- | --------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `flag_resource(id, moderator, reason)`             | moderator | Sets `dispute_flag` to `Flagged(reason)`. `reason` is a `FlagReason`: `Spam` (0), `Copyright` (1), `Malicious` (2), `Other` (3). Flagging again with the same reason does nothing and emits no event. A different reason replaces the old one. Emits `flag` with `FlagEvent { id, moderator, reason }`. |
| `set_flag_reason_hash(id, moderator, reason_hash)` | moderator | Stores a digest (at most `MAX_FLAG_REASON_HASH_LEN`, 64 bytes) of an off-chain writeup such as evidence links. Works whether or not the resource is flagged, and replaces any earlier hash. Emits `flagrsn`.                                                                                            |
| `unflag_resource(id, moderator)`                   | moderator | Clears the flag back to `NoFlag` and removes its deadline. Does nothing and emits no event if the resource is not flagged. Emits `unflag`.                                                                                                                                                              |

A caller without the moderator role gets `Unauthorized` (6) from all three
methods. Read the current moderation state with `is_flagged(id)`,
`flag_details(id)` (flag, reason hash, last moderator to act), or
`get_flag_reason_hash(id)`. To find flagged resources, use
`list_by_dispute_status_page(flagged, cursor, limit)`.

### Flag resolution deadline

The admin can set a deadline for moderators to resolve flags:

- `set_flag_resolution_window(window_ledgers)` sets the window in ledgers
  (admin only; emits `flagwin`). The default is `0`, which means no deadline.
  The maximum is `MAX_FLAG_RESOLUTION_WINDOW` (535,680 ledgers); anything
  larger fails with `InvalidFlagResolutionWindow` (64). A new window only
  affects flags raised after the change.
- When a resource goes from unflagged to flagged, the contract stores a
  deadline of the current ledger plus the window. Changing the reason does
  **not** reset the deadline, so a moderator cannot extend it by re-flagging.
- `get_flag_deadline(id)` and `is_flag_overdue(id)` read the deadline. A flag
  is overdue once the ledger sequence passes the deadline.
- `force_resolve_flag(id, admin)` lets the admin clear an overdue flag. It
  fails with `NotFlagged` (28) if the resource has no flag, and with
  `FlagNotOverdue` (65) if the deadline has not passed or no deadline was set.
  Emits `flagfrc` and `unflag`.

## 2. Disputes (admin)

`open_dispute(id, admin)` moves a `Listed`, `Delisted`, or `Frozen` resource to
`Disputed`. Any other starting state, including a resource that is already
`Disputed`, fails with `InvalidLifecycleTransition` (29).

While a resource is `Disputed`:

- it is left out of `list_listed`, and its `listed` field reads `false`;
- the creator cannot change its price, metadata, tags, royalty settings, or
  ownership (`ResourceNotMutable`, 30);
- new payments and leases are rejected because the resource is not `Listed`;
- the creator has no way out: `reactivate_resource` and `set_listed` both
  fail with `InvalidLifecycleTransition`.

The admin ends a dispute in one of three ways:

| Outcome            | Method                                | Result                                                             |
| ------------------ | ------------------------------------- | ------------------------------------------------------------------ |
| Resolve            | `resolve_dispute(id, admin, state)`   | Moves to `state`, which must be `Listed`, `Delisted`, or `Frozen`. |
| Emergency delist   | `emergency_delist(id, admin, reason)` | Moves to `Delisted` and emits `emdelist` (see below).              |
| Retire permanently | `tombstone_resource(id, admin)`       | Moves to `Tombstoned` (see below).                                 |

`open_dispute` and `resolve_dispute` emit no event of their own. Indexers should
confirm the new state with `get_resource_state(id)` or
`list_by_state(state, cursor, limit)`.

## 3. Emergency delist (admin)

`emergency_delist(id, admin, reason)` is the admin's takedown path. It works
**only** on a `Disputed` resource and moves it to `Delisted`; any other state
fails with `InvalidLifecycleTransition`. It emits `emdelist` with
`EmergencyDelistEvent { id, admin, reason }`. This is how indexers can tell an
admin takedown apart from a creator delist, which emits only `setlisted`.
`reason` is free-form text and has no length check. To take down a resource
that is currently `Listed`, call `open_dispute` first and then
`emergency_delist`.

## 4. Tombstones (admin)

`tombstone_resource(id, admin)` permanently retires a resource. It can be
called from any state except `Tombstoned` (calling it again fails with
`InvalidLifecycleTransition`), so a dispute is not required first.
`Tombstoned` is terminal: there are no transitions out of it. Tombstoning:

- removes the resource from the tag index and the creator index, so it no
  longer appears in `list_by_tag`, `list_by_creator`, or
  `creator_resource_count`;
- deletes any pending ownership transfer;
- leaves the `Resource` entry readable through `get` for audit, and keeps
  the global catalog `Index`/`Count` unchanged;
- appends a `TombstoneRecord { position, id, creator, admin, ledger }` to an
  append-only history.

Moderators read that history with `tombstone_history(moderator, cursor, limit)`.
`limit` is clamped to `1..=TOMBSTONE_HISTORY_PAGE_CAP` (20), and a caller
without the moderator role gets `Unauthorized`. Tombstones written before this
history existed are not in it; `export_page` still lists those resources. For
the full list of affected indexes, see the
[resource lifecycle state machine](../contract/README.md#resource-lifecycle-state-machine).

## 5. Creator reactivation

Once a dispute has been resolved to `Frozen` or `Delisted`, the creator can
call `reactivate_resource(id)` to return the resource to `Listed` (emits
`reactive`). If the resource still has a moderator flag, the call fails with
`InvalidLifecycleTransition`, so a moderator must `unflag_resource` first.

## State diagram

The diagram shows lifecycle transitions with the role that triggers each one.
The moderator flag is not a lifecycle state. It can be set or cleared in any
state, and the only transition it blocks is the creator's
`reactivate_resource`.

```mermaid
stateDiagram-v2
    [*] --> Listed: register (creator)

    Listed --> Delisted: set_listed(false) / delist (creator)
    Delisted --> Listed: set_listed(true) / reactivate_resource (creator)
    Listed --> Frozen: freeze_resource (creator)
    Delisted --> Frozen: freeze_resource (creator)
    Frozen --> Listed: reactivate_resource (creator, only if not flagged)

    Listed --> Disputed: open_dispute (admin)
    Delisted --> Disputed: open_dispute (admin)
    Frozen --> Disputed: open_dispute (admin)

    Disputed --> Listed: resolve_dispute (admin)
    Disputed --> Delisted: resolve_dispute (admin)
    Disputed --> Frozen: resolve_dispute (admin)
    Disputed --> Delisted: emergency_delist (admin, emits emdelist)

    Listed --> Tombstoned: tombstone_resource (admin)
    Delisted --> Tombstoned: tombstone_resource (admin)
    Frozen --> Tombstoned: tombstone_resource (admin)
    Disputed --> Tombstoned: tombstone_resource (admin)
    Tombstoned --> [*]
```

The moderator flag on its own:

```mermaid
stateDiagram-v2
    [*] --> NoFlag
    NoFlag --> Flagged: flag_resource (moderator, starts deadline)
    Flagged --> Flagged: flag_resource with a new reason (deadline kept)
    Flagged --> NoFlag: unflag_resource (moderator)
    Flagged --> NoFlag: force_resolve_flag (admin, only once overdue)
```

## Typical workflow

1. A report comes in. A moderator calls `flag_resource` with a `FlagReason`
   and can attach a digest of the evidence with `set_flag_reason_hash`.
2. The admin reviews flagged resources with `list_by_dispute_status_page(true, …)`
   and `flag_details`. Overdue flags (`is_flag_overdue`) should be escalated.
3. If the resource needs to be held, the admin calls `open_dispute`.
4. The admin ends the dispute with `resolve_dispute`, `emergency_delist`, or
   `tombstone_resource`.
5. A moderator calls `unflag_resource`, or the admin calls
   `force_resolve_flag` once the flag is overdue. A creator whose resource was
   resolved to `Frozen` or `Delisted` can then `reactivate_resource`.

If the dispute ends in a refund, the payment-refund path is separate from
moderation. See [How are refunds handled?](faq.md#how-are-refunds-handled).

## Invoking with the Stellar CLI

MindVault has no dedicated moderation CLI, and the MCP server has no
moderation tools. Call the contract directly with
`stellar contract invoke`. The examples below assume `$NETWORK` and
`$VAULT_REGISTRY_CONTRACT_ID` are set, and that the `--source` identity is the
signer the method requires. Run `-- <method> --help` to see the exact argument
encoding your CLI version expects.

```bash
# Admin: grant the moderator role
stellar contract invoke --network $NETWORK --id $VAULT_REGISTRY_CONTRACT_ID \
  --source <ADMIN_KEY> -- add_moderator --moderator <MODERATOR_ADDRESS>

# Moderator: flag a resource as a copyright report (FlagReason::Copyright = 1)
stellar contract invoke --network $NETWORK --id $VAULT_REGISTRY_CONTRACT_ID \
  --source <MODERATOR_KEY> -- flag_resource \
  --id <RESOURCE_ID> --moderator <MODERATOR_ADDRESS> --reason 1

# Anyone: inspect moderation state
stellar contract invoke --network $NETWORK --id $VAULT_REGISTRY_CONTRACT_ID \
  -- flag_details --id <RESOURCE_ID>

# Admin: open a dispute, then resolve it back to Listed
stellar contract invoke --network $NETWORK --id $VAULT_REGISTRY_CONTRACT_ID \
  --source <ADMIN_KEY> -- open_dispute --id <RESOURCE_ID> --admin <ADMIN_ADDRESS>
stellar contract invoke --network $NETWORK --id $VAULT_REGISTRY_CONTRACT_ID \
  --source <ADMIN_KEY> -- resolve_dispute \
  --id <RESOURCE_ID> --admin <ADMIN_ADDRESS> --state '"Listed"'

# Admin: emergency delist (resource must already be Disputed)
stellar contract invoke --network $NETWORK --id $VAULT_REGISTRY_CONTRACT_ID \
  --source <ADMIN_KEY> -- emergency_delist \
  --id <RESOURCE_ID> --admin <ADMIN_ADDRESS> --reason "court order 2026-001"

# Admin: tombstone (terminal)
stellar contract invoke --network $NETWORK --id $VAULT_REGISTRY_CONTRACT_ID \
  --source <ADMIN_KEY> -- tombstone_resource --id <RESOURCE_ID> --admin <ADMIN_ADDRESS>

# Moderator: read the tombstone history
stellar contract invoke --network $NETWORK --id $VAULT_REGISTRY_CONTRACT_ID \
  --source <MODERATOR_KEY> -- tombstone_history \
  --moderator <MODERATOR_ADDRESS> --cursor 0 --limit 20
```

## Errors you may hit

| Code | Name                          | When                                                                                                                                                                                         |
| ---- | ----------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 6    | `Unauthorized`                | Caller is not the current admin (admin methods), or lacks the moderator role (flag methods, `tombstone_history`).                                                                            |
| 18   | `AdminNotSet`                 | An admin-only method was called before an admin was bootstrapped.                                                                                                                            |
| 28   | `NotFlagged`                  | `force_resolve_flag` on a resource without a flag.                                                                                                                                           |
| 29   | `InvalidLifecycleTransition`  | A transition not shown in the diagram, such as `emergency_delist` on a resource that is not `Disputed`, any call on a `Tombstoned` resource, or `reactivate_resource` on a flagged resource. |
| 30   | `ResourceNotMutable`          | Creator mutation, payment, or lease on a resource that is not in a mutable or `Listed` state.                                                                                                |
| 39   | `FlagReasonHashTooLong`       | `reason_hash` longer than 64 bytes.                                                                                                                                                          |
| 40   | `ContractPaused`              | `open_dispute`, `resolve_dispute`, `emergency_delist`, `tombstone_resource`, `set_flag_resolution_window`, or `force_resolve_flag` while the registry is paused.                             |
| 56   | `RoleCapacityReached`         | `add_moderator` when 32 moderators already hold the role.                                                                                                                                    |
| 64   | `InvalidFlagResolutionWindow` | Window above `MAX_FLAG_RESOLUTION_WINDOW`.                                                                                                                                                   |
| 65   | `FlagNotOverdue`              | `force_resolve_flag` before the deadline, or when no deadline is set.                                                                                                                        |

## Related

- [Contract roles and authorization](contract-roles-authorization.md)
- [Resource lifecycle state machine](../contract/README.md#resource-lifecycle-state-machine)
- [Delist strategy decision](delist-strategy-decision.md) (off-chain vs on-chain delist)
- [Glossary](GLOSSARY.md)
