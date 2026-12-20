# Consuming vault-registry events

A guide for indexer authors: which events the `vault-registry` contract emits,
what each payload means, what ordering you can rely on, and how to checkpoint
and recover from gaps. The [event reference](contract-events.md) lists the topics,
payloads, and emission conditions.

Source of truth: [`contract/contracts/vault-registry/src/lib.rs`](../contract/contracts/vault-registry/src/lib.rs).
The README's [Events table](../contract/README.md#events) lists the same topics
in less detail.

## Where events come from

Every event is a Soroban contract event in the transaction meta of a
successful invocation. A failed or reverted call emits nothing, so every
event describes a state change that is committed on-chain. Read events with
Stellar RPC `getEvents`, filtered by the registry's contract id:

```json
{
  "filters": [{ "type": "contract", "contractIds": ["C..."] }],
  "startLedger": 123456,
  "pagination": { "limit": 100 }
}
```

To receive only some events, add a `topics` filter whose first segment is the
event's symbol (for example `register`) and `*` for the remaining segments.

## Encoding

- **`topic[0]`** is always a `Symbol` holding the event name in the event
  reference. Most names are short symbols (up to 9 characters). `pause_until`,
  `payment_pause`, `payment_pause_until`, `txfrterms`, and `vercfg` use `Symbol::new`,
  but they decode the same way.
- **`topic[1..]`** carries the subject of the event when there is one (the
  resource id, receipt id, role holder…). The `Extra topics` column lists them.
- **`value`** is the payload, encoded as an `ScVal`. With
  `scValToNative` from `@stellar/stellar-sdk`:
  - a struct (`PriceUpdated { .. }`) becomes an object keyed by field name;
  - a tuple (`(old, new)`) becomes an array;
  - `Option<T>` is `null` for `None`, otherwise the value;
  - `i128` and `u64` become `bigint`, `u32` becomes `number`;
  - `Address` becomes a `G…`/`C…` string, `BytesN<32>` a `Buffer`;
  - an enum with numeric discriminants (`FlagReason`, `LeaseTier`,
    `AnchorFailureReason`, `MaintenanceKind`) is a `u32`; an enum without
    them (`VerificationStatus`, `PaymentState`, `LeaseState`) is a one-element
    array holding the variant name, for example `["Verified"]`.
- **Amounts** (`price`, `amount`, …) are `i128` USDC base units: 7 decimals,
  so `10000000` is 1 USDC.

## Event catalog

See the [contract event reference](contract-events.md#event-catalog).

## Payload semantics

- **Events report the committed state after the call.** `new_*` fields and
  full records (`Resource`, `PaymentReceipt`, `Lease`) are what storage holds
  once the transaction is applied. Apply them as upserts.
- **`old_*` fields** are the value before the call. Compare them to what you
  stored: a mismatch means you missed an event for that key (see
  [Detecting gaps](#detecting-gaps)).
- **No-op calls still emit** for some methods: `set_paused` emits on every
  call, including one that does not change the flag, and `set_listed` emits
  with `old_listed == new_listed`. Treat events as idempotent.
- **`revision`** on `setprice` and `updmeta` is the resource's listing
  revision (`get_revision`). It goes up by exactly one per successful price or
  metadata change, and both events share the same counter.
- **Ledger fields** (`ledger`, `recorded_at`) are ledger sequence numbers, not
  timestamps. Use the RPC event's `ledgerClosedAt` for wall-clock time.
- **Role events** carry the admin that made the change. For an audit of
  verifier keys, `verifier_key_history` returns the same changes as a
  paginated read (see the contract README's
  [Verifier key history](../contract/README.md#verifier-key-history)).

## Ordering

- **Within a transaction**, events appear in the order the contract emitted
  them. Calls that emit several events always emit them in this order:

  | Call                                                       | Events, in order                                                      |
  | ---------------------------------------------------------- | --------------------------------------------------------------------- |
  | `rotate_verifier`                                          | `rmverif`, `addverif`, `vercfg`, `verrot`                             |
  | `register_with_memo`                                       | `register`, `regmemo`                                                 |
  | `record_payment` (no memo)                                 | `payment`, `nomemo`                                                   |
  | `set_paused_until`                                         | `pause`, `pause_until`                                                |
  | `set_payment_paused_until`                                 | `payment_pause`, `payment_pause_until`                                |
  | `set_metadata_pointers`                                    | `updmeta` (if the primary changed), `setptrs`                         |
  | `bootstrap_dual_admin`                                     | `setadmin`, `setrecov`                                                |
  | `transfer_ownership_with_terms`                            | `setterms` (if a terms hash is given), `transfer`, `txfrterms`        |
  | `attempt_anchor_purchase_receipt`                          | `anchor` or `anchrfail`, then `anchrxhst` once attempts are exhausted |
  | `set_price_many`, `update_metadata_many`, `register_batch` | one event per item, in input order                                    |

- **Across transactions**, RPC returns events in chain order: by ledger, then
  by the transaction's position in the ledger, then by operation. Each event's
  `id` is unique and sorts in that order, so it is the right checkpoint.
- **Nothing is ordered by wall-clock time.** Two events in one ledger share a
  `ledgerClosedAt`. Order by `id`, never by timestamp.

## Checkpointing

- **Checkpoint the RPC cursor or the last processed event `id`**, not a ledger
  number. Resuming from `ledger + 1` drops the rest of a ledger whose events
  did not fit in one page; resuming from `ledger` replays it.
- **Write the checkpoint in the same database transaction** as the rows the
  page produced. Then a crash either keeps both or neither, and a replay
  re-applies at most one page.
- **Make handlers idempotent**: key derived rows by event `id`, or upsert by
  the subject (resource id, receipt id) and keep the higher `revision`.

## Detecting gaps

A gap is a range of events your indexer never processed. Watch for these:

1. **Retention.** RPC keeps only a recent window of events (about 7 days by
   default, set by the provider). Every `getEvents` response reports
   `oldestLedger`; a checkpoint older than that cannot be resumed from that
   RPC.
2. **Revision jumps.** A `setprice` or `updmeta` whose `revision` is more than
   one above the stored revision for that resource.
3. **`old_*` mismatches.** A `setprice.old_price`, `setlisted.old_listed`,
   `settags.prev_tags`, `transfer.previous_owner` or `verify.old_status` that
   differs from what you stored.
4. **Unknown subjects.** An event for a resource or receipt you never saw a
   `register` or `payment` for.

## Recovering from a gap

Events are a change feed; contract storage is the source of truth. Recover by
reading current state, then resume the feed from the present:

1. Record the RPC's latest ledger, `L`.
2. Re-read the affected state:
   - one resource: `get(id)` and `get_revision(id)`;
   - the catalog: page through `export_page(cursor, limit)` (or `list_page`)
     until `next_cursor` is `None`, and compare with `state_digest` if you
     keep digests;
   - roles: `role_inventory_page` for each role, and `verifier_key_history`
     for the verifier key audit trail;
   - payments and refunds: `get_payment(receipt_id)`, `get_refund(refund_id)`
     and `get_remaining_refundable(receipt_id)` for the receipts you track.
3. Replace the stored rows with what you read, keeping their revisions.
4. Resume `getEvents` with `startLedger: L`. Events between your old
   checkpoint and `L` are already reflected in the state you read; replaying
   the few after `L` is harmless because handlers are idempotent.

## Sample consumer

A minimal poller with `@stellar/stellar-sdk`. `db` stands for your storage;
`applyEvent` is your handler, keyed by topic.

```ts
import { rpc, scValToNative } from "@stellar/stellar-sdk";

const server = new rpc.Server(process.env.SOROBAN_RPC_URL!);
const CONTRACT_ID = process.env.REGISTRY_CONTRACT_ID!;

async function pollOnce(): Promise<void> {
  const checkpoint = await db.loadCheckpoint(); // { cursor?: string; ledger: number }
  const filters = [{ type: "contract" as const, contractIds: [CONTRACT_ID] }];
  const page = checkpoint.cursor
    ? await server.getEvents({ filters, cursor: checkpoint.cursor, limit: 100 })
    : await server.getEvents({ filters, startLedger: checkpoint.ledger, limit: 100 });

  if (checkpoint.ledger < page.oldestLedger) {
    // The RPC no longer has every event since the checkpoint.
    await resyncFromContractState(); // see "Recovering from a gap"
    return;
  }

  await db.transaction(async (tx) => {
    for (const event of page.events) {
      if (await tx.hasProcessed(event.id)) continue; // idempotent replay
      const [name, ...subjects] = event.topic.map((t) => scValToNative(t));
      const data = scValToNative(event.value);
      switch (name) {
        case "setprice": {
          const stored = await tx.resourceRevision(data.id);
          if (stored !== null && data.revision > stored + 1) {
            await tx.markForResync(data.id); // revision jump: missed events
          }
          await tx.upsertPrice(data.id, data.new_price, data.revision);
          break;
        }
        case "register":
          await tx.upsertResource(data); // full Resource record
          break;
        default:
          await applyEvent(tx, name, subjects, data); // log and skip unknown topics
      }
      await tx.markProcessed(event.id);
    }
    // Same transaction as the rows above.
    const last = page.events.at(-1);
    await tx.saveCheckpoint({ cursor: page.cursor, ledger: last?.ledger ?? checkpoint.ledger });
  });
}
```

An RPC can also reject a cursor that has fallen out of its retention window.
Treat that error the same way: recover from contract state, then restart with
`startLedger` set to the latest ledger you recorded before the re-read.
