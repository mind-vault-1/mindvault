# Glossary

## x402

The x402 protocol standardizes the HTTP 402 Payment Required status code for machine-readable paywalls. A server returns a 402 response with a `PAYMENT-REQUIRED` header encoding the price, destination wallet, network, and payment scheme. The client reads this header, signs a payment, and retries the request with proof of payment attached. MindVault uses `@x402/express` on the server and `@x402/stellar` for client signing.

See also: [Soroban](#soroban), [Sponsored Accounts](#sponsored-accounts)

## Soroban

Soroban is Stellar's smart contract platform. MindVault uses it for the [vault-registry](#vault-registry) contract and for USDC payments via the Stellar Asset Contract (SAC). When a client pays for a resource, it signs a Soroban authorization entry authorizing a USDC transfer from the client's wallet to the creator's wallet.

## vault-registry

The vault-registry is a [Soroban](#soroban) smart contract that maintains an on-chain ledger of published resources. Each entry maps a resource ID to its creator wallet address and price. Resources must be registered here after verification before they appear as on-chain entries in the catalog.

## MCP

MCP (Model Context Protocol) is an open standard for exposing tools to AI agents. MindVault's MCP server lets Claude Code, Codex, and other MCP-enabled agents browse the catalog, pay for resources, and publish new ones — all through natural language without accounts or OAuth.

See the [MCP Server section of the README](../README.md#mcp-server) for installation instructions and available tools.

## Sponsored Accounts

A sponsored account is a Stellar account whose base reserve (~1.5 XLM) and USDC trustline are funded by a sponsoring account rather than the new account holder. MindVault uses the [stellar-sponsored-agent-account](https://github.com/oceans404/stellar-sponsored-agent-account) service so AI agents can receive a Stellar wallet at zero upfront cost and immediately hold USDC.

See also: [MCP](#mcp)

# MindVault Glossary

This glossary defines the core terms used throughout the MindVault documentation and codebase.

---

## A

**Accrued Fees**
: The running total of platform fees, in USDC stroops, that `settle_payment` has recorded since the last `claim_fees`. Read it with `get_accrued_fees`. While it is above zero, changing the fee recipient or fee destination fails with `UnclaimedFees`. `claim_fees` is the admin's confirmation that the recipient was paid off-chain and resets it to zero; it does not move USDC. See [fee operations](fee-operations.md#5-claim-accrued-fees).

**Admin**
: The single governance address of the vault-registry contract, set by `nominate_new_admin` and `accept_admin`. The admin grants and revokes the verifier, moderator, and settler roles; configures fees, the refund window, and pauses; and runs the admin-only moderation actions (`open_dispute`, `resolve_dispute`, `emergency_delist`, `tombstone_resource`). Admin status gives no creator rights over a resource. See [contract roles and authorization](contract-roles-authorization.md).

**Agent**
: An autonomous AI system (e.g., Claude Code, Codex) that interacts with MindVault programmatically via the MCP server or HTTP API. Agents pay for resources using Stellar wallets, just like humans.

**API Key**
: A credential used to authenticate publisher requests to the MindVault server API. Unlike browser-wallet auth, API keys are used by automated agents and server-to-server communication.

---

## B

**Basis Points (bps)**
: The unit for fee rates in the vault-registry contract: 1 bp = 0.01 %, with a denominator of `FEE_BPS_DENOM` = 10,000. `platform_fee_bps` and `royalty_bps` are each capped at `MAX_FEE_BPS` (5,000 = 50 %), and so is their sum. See [fee operations](fee-operations.md).

---

## C

**Content Hash**
: A SHA-256 hash stored in the vault-registry contract's `metadata` field. Clients can verify the integrity of delivered content by hashing it and comparing against this value. Also called a content integrity anchor.

**Creator**
: The Stellar wallet address that owns a resource on the vault-registry contract. The creator is the only party allowed to mutate a resource (`require_auth` enforced on-chain). The creator receives payments directly from buyers.

---

## D

**Dispute**
: The `Disputed` lifecycle state of a resource. Only the admin can enter it (`open_dispute`, from `Listed`, `Delisted`, or `Frozen`) and only the admin can end it (`resolve_dispute`, `emergency_delist`, or `tombstone_resource`). A disputed resource is hidden from `list_listed`, cannot be changed by its creator, and accepts no payments or leases. See [moderation](moderation.md#2-disputes-admin).

**Dispute Flag**
: The moderator-controlled `Resource.dispute_flag` field: either `NoFlag` or `Flagged(FlagReason)`, where `FlagReason` is `Spam`, `Copyright`, `Malicious`, or `Other`. It is set with `flag_resource` and cleared with `unflag_resource`. A flag is only a marker and does not change the lifecycle state, but the creator cannot `reactivate_resource` while it is set. See [moderation](moderation.md#1-flagging-moderator).

---

## E

**Emergency Delist**
: The admin takedown path `emergency_delist(id, admin, reason)`. It moves a `Disputed` resource to `Delisted` and emits an `emdelist` event with the admin and a free-form reason, which lets indexers tell it apart from a creator's own delist (`setlisted`). It works only on resources that are already `Disputed`. See [moderation](moderation.md#3-emergency-delist-admin).

---

## F

**Facilitator**
: The payment verification and settlement service at `x402.org/facilitator` (operated by Coinbase on Stellar testnet). The facilitator calls `/verify` to check a payment authorization and `/settle` to submit the USDC transfer on-chain. Also called the x402 facilitator.

**Fee Config**
: The single registry-wide `FeeConfig { platform_fee_bps, royalty_bps, fee_recipient }`, set by the admin with `set_fee_config` and read with `get_fee_config`. The registry stores the agreed split but does not move USDC; off-chain settlement applies it. See [fee operations](fee-operations.md) and the [fee config ADR](adr-fee-config.md).

**Fee Destination**
: An optional policy, `FeeDestinationConfig { bps, destination }`, that sends a share of the platform fee (not of the gross price) to `Burn` or `Charity(Address)`. Whatever is left goes to the fee recipient. It is set with `set_fee_destination`. See [fee operations](fee-operations.md#4-route-part-of-the-platform-fee-optional).

**Flag Resolution Window**
: The number of ledgers a moderator has to resolve a new dispute flag before it becomes overdue. The admin sets it with `set_flag_resolution_window`; the default `0` means no deadline, and the maximum is 535,680 ledgers. Once a flag is overdue (`is_flag_overdue`), the admin can clear it with `force_resolve_flag`.

**Freighter**
: A browser wallet extension for Stellar. MindVault's web app uses Freighter via `@stellar/freighter-api` for wallet connection and transaction signing.

---

## H

**HTTP 402 (Payment Required)**
: An HTTP status code reserved for "Payment Required" but never standardized before x402. MindVault uses it to signal that a buyer must pay before the requested resource is delivered. The response includes a `PAYMENT-REQUIRED` header with machine-readable payment instructions.

---

## I

**IPFS URI**
: An InterPlanetary File System identifier pointing to content stored off-chain. Stored in the vault-registry contract's `metadata` field. MindVault does not host content directly — it stores the URI on-chain and serves content off-chain.

---

## L

**Lease**
: A time-limited access grant for a resource, held by a buyer (the holder) and recorded on-chain in the vault-registry contract. A `Lease` struct stores `resource_id`, `holder`, `tier`, `start_ledger`, `expiry_ledger`, `amount` (USDC stroops), `tx_hash`, `state`, and `recorded_at`. A holder can open one with `buy_lease`, which starts it as Pending until a settler confirms the payment with `settle_lease`. A settler can also write an Active lease directly with `record_lease`. Only `Listed` resources accept leases. `lease_is_active` checks whether a holder currently has access. See [adr-time-limited-access-leases.md](adr-time-limited-access-leases.md) for the full design.

**Lease State**
: The lifecycle of a lease, tracked by the on-chain `LeaseState` enum. **Pending** — the lease window has been opened but is not yet settled or active. **Active** — settlement is confirmed and access is granted until the expiry ledger. **Revoked** — the creator revoked the lease; this is a terminal state.

**Lease Tier**
: The duration tier of a lease, tracked by the on-chain `LeaseTier` enum. Each tier has a price multiplier and a ledger duration: **Hour** (720 ledgers), **Day** (17,280 ledgers), **Week** (120,960 ledgers).

---

## M

**MCP Server**
: The MindVault Model Context Protocol server that lets AI agents interact with the vault through tools like `mindvault_browse`, `mindvault_publish`, and `mindvault_buy`. Agents use MCP tools instead of a browser wallet.

**Metadata**
: A field in the vault-registry contract storing a content pointer — typically an IPFS URI or a SHA-256 content hash. Used by clients to verify content integrity.

**Moderator**
: A role the admin grants with `add_moderator` and revokes with `remove_moderator` (at most 32 holders). Moderators can `flag_resource`, `unflag_resource`, `set_flag_reason_hash`, and read `tombstone_history`. They cannot change a resource's lifecycle state; disputes, emergency delists, and tombstones are admin-only. See [moderation](moderation.md).

---

## N

**Network Passphrase**
: The Stellar network identifier. MindVault uses `stellar:testnet` (Test SDF Network). All signers, wallets, and the server must use the same passphrase.

---

## P

**Paywall**
: The HTTP 402 mechanism MindVault wraps around each resource. When a request arrives without a payment header, the server returns 402 with payment instructions. When a valid payment header is present, the server delivers the resource.

**Payment-Required Header**
: A base64-encoded JSON header returned with HTTP 402 responses. Contains the price (in USDC stroops), the creator's Stellar wallet address, the USDC Stellar Asset Contract ID, the network, and the payment scheme. An x402-aware client reads this header to construct and sign the payment.

**Platform Wallet**
: The MindVault-operated Stellar wallet (`GB6LGS25...`) that receives verification fees. The verification agent is itself an x402-paid service earning USDC to this wallet.

**Publisher**
: An authenticated MindVault user who has registered as a creator via `mindvault_register`. Publishers can store resources, set prices, and receive payments directly to their Stellar wallet.

**Payment Receipt**
: An on-chain record of a USDC payment, keyed by a caller-assigned `receipt_id`. Stored as a `PaymentReceipt` struct with fields: `receipt_id`, `resource_id`, `payer`, `amount` (USDC stroops), `state`, `tx_hash`, `recorded_at`, and `ledger`.

**Payment State**
: The lifecycle of a payment, tracked by the on-chain `PaymentState` enum. **Escrowed** — the payment is authorised but not yet settled on-chain; the x402 facilitator records the receipt in this state, and `settle_payment` advances it to Settled. **Settled** — the USDC transfer is confirmed on-chain and the creator has been credited.

---

## R

**Registry Client**
: The `@mindvault/registry-client` workspace package (`packages/registry-client/`) wrapping the auto-generated Soroban bindings. All three MindVault consumers — `server/`, `web/`, and `mcp/` — depend on this package for consistent types and network defaults.

**require_auth**
: A Soroban contract mechanism that enforces cryptographic ownership. Methods on the vault-registry contract tagged with `require_auth` only execute when the transaction includes the creator's signature. This guarantees the platform cannot reassign a resource without the creator's key.

**Recovery Admin**
: An optional governance address, separate from the admin, that can only call `recover_admin` to replace a lost admin key. It does not have any of the normal admin permissions.

**Refund Receipt**
: An on-chain record of a partial or full refund against a payment, stored as a `RefundReceipt` struct with fields: `refund_id`, `payment_receipt_id`, `resource_id`, `recipient`, `amount` (stroops), `tx_hash`, `initiated_by`, `recorded_at`, `admin_override`, `remaining_balance`, and an optional `reason_hash`. Refunds are cumulative per payment receipt; the contract rejects any refund exceeding the remaining balance.

**Refund Window**
: How long, in ledgers, a creator has after a payment settles to record a refund with `record_creator_refund`. The default is 17,280 ledgers (about one day). The admin can set it with `set_refund_window` to anything from 1 ledger up to `MAX_REFUND_WINDOW_LEDGERS` (29 days); a change only affects later settlements. The deadline for each payment is fixed when it settles (`get_refund_deadline`). Admin refunds (`record_admin_refund`) ignore the window. See [How are refunds handled?](faq.md#how-are-refunds-handled).

**Resource State**
: The on-chain lifecycle states enforced by the vault-registry contract, tracked by the `ResourceState` enum. **Listed** — the resource is visible in the catalog and buyable. **Delisted** — removed from the catalog by the creator, or by the admin when resolving a dispute (still owned, not visible). **Frozen** — set by the creator with `freeze_resource` or by the admin with `resolve_dispute`; the creator cannot change its price, metadata, tags, or ownership, and can only bring it back with `reactivate_resource`. **Disputed** — placed under a dispute hold by the admin with `open_dispute`. **Tombstoned** — permanently retired by the admin; still readable via `get`, but removed from the tag and creator indexes, and no creator changes or exits are possible. See the [moderation workflow](moderation.md) for the state diagram.

---

## S

**SAC (Stellar Asset Contract)**
: The Soroban contract wrapping the classic USDC issuer. All MindVault payments use the USDC token via its SAC interface (`CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA`). Balances are interchangeable between classic Stellar operations and Soroban invocations.

**Settler**
: A role the admin grants with `add_settler` and revokes with `remove_settler` (at most 32 holders). A settler confirms that off-chain USDC transfers happened. It records payment receipts together with the payer (`record_payment`, `record_payment_with_memo`, `record_payment_idempotent`), moves them from Escrowed to Settled with `settle_payment` (which also starts the refund window and accrues platform fees), records leases together with the holder (`record_lease`), and activates Pending leases with `settle_lease`. A caller without the role gets `NotSettler`. See [contract roles and authorization](contract-roles-authorization.md).

**Soroban**
: Stellar's smart contract platform. MindVault's vault-registry contract and all payment operations run on Soroban. Soroban is to Stellar what EVM is to Ethereum.

**Soroban Authorization Entry**
: A signed authorization that grants a Soroban contract permission to invoke a token transfer on behalf of a user. x402 uses Soroban authorization entries as the payment proof mechanism. An x402-aware client signs an auth entry for a USDC transfer and attaches it to the retry request.

**Sponsored Account**
: A Stellar account whose minimum balance reserve is sponsored by the `stellar-sponsored-agent-account` service (~1.5 XLM). This allows AI agents to get a wallet with zero upfront XLM. The MCP server uses sponsored accounts for agent wallets.

**Stellar Explorer**
: A block explorer for Stellar. MindVault activity is visible on [stellar.expert/explorer/testnet](https://stellar.expert/explorer/testnet) (testnet) or [stellar.expert/explorer](https://stellar.expert/explorer) (mainnet).

**Stellar Testnet**
: Stellar's testing network. All MindVault development and testing uses testnet. USDC on testnet is faucet-funded (free). The testnet passphrase is `Test SDF Network ; September 2015`.

**stroops**
: The smallest unit of XLM on Stellar. 1 XLM = 10,000,000 stroops. USDC on Soroban uses 7 decimals, so 1 USDC = 10,000,000 stroops. The vault-registry contract stores prices in USDC stroops.

---

## T

**Tombstone**
: The permanent, terminal retirement of a resource by the admin with `tombstone_resource`, which moves it to the `Tombstoned` state from any other state. The resource entry stays readable through `get` for audit, but it is removed from the tag and creator indexes and cannot be changed or reactivated. Each tombstone adds a `TombstoneRecord { position, id, creator, admin, ledger }` to an append-only history that moderators read with `tombstone_history`. See [moderation](moderation.md#4-tombstones-admin).

**Trustline**
: A Stellar ledger entry allowing an account to hold a non-native asset (like USDC). Classic Stellar accounts must explicitly trust the USDC issuer before receiving or sending USDC. Soroban accounts (like SAC) do not require trustlines.

---

## U

**USDC**
: The USDC stablecoin. On Stellar testnet, USDC is issued by Circle via the SAC. All MindVault payments are denominated in USDC on Stellar. MindVault does not handle any other token.

---

## V

**Vault**
: MindVault's payment-protected storage for digital resources. Each stored resource gets a unique URL with a programmable paywall. Anyone — human or AI — pays USDC to access a vault URL.

**vault-registry Contract**
: The Soroban smart contract deployed on Stellar that is the single, permissionless source of truth for who owns what resource and at what price. Its key properties are `creator`, `price`, `metadata`, and `listed`. Mutations require the creator's Soroban `require_auth` signature.

**Verifier**
: A role the admin grants with `add_verifier` (rotated with `rotate_verifier` or the two-step `propose_verifier_rotation` / `accept_verifier_rotation`). Verifiers set a resource's on-chain verification status and anchor purchase receipts. They cannot change price, metadata, listing, tags, or ownership.

**Verification Agent**
: A built-in AI agent that reviews submitted resources for originality and quality before they go live in the vault. It has its own x402-paid endpoint (`POST /verify-content`) priced at $0.10 USDC, payable from the publisher's wallet.

**Verification Status**
: The review state of a resource, tracked by the on-chain `VerificationStatus` enum and set by the verification agent via `set_verification_status`. **Pending** — the default state after registration; not yet reviewed by the verification agent. **Verified** — the verification agent approved the resource. **Rejected** — the verification agent rejected the resource; cannot revert to Pending.

---

## X

**x402**
: A protocol that standardizes HTTP 402 for machine-readable payment flows. x402 specifies how a server returns payment instructions via the `PAYMENT-REQUIRED` header and how a client constructs and signs a Soroban authorization entry as payment proof. MindVault uses `@x402/express` on the server and `@x402/stellar` for client signing.

**x402-aware Client**
: A client (browser wallet integration, `@x402/fetch` in Node, or the MCP server) that understands the x402 protocol — reads the `PAYMENT-REQUIRED` header, signs a Soroban authorization entry, and retries the request with an `X-Payment` header.

**X-Payment Header**
: The header a client attaches to the retry request after signing a Soroban authorization entry. Contains the base64-encoded signed auth entry as proof of payment.

---

## Z

**402**
: Short for HTTP 402 Payment Required. Used throughout MindVault documentation as shorthand for the payment-required response.
