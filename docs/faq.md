# MindVault FAQ

Common questions from creators, human buyers, and AI agents using MindVault.

## Creator Questions

### What fees does MindVault charge?

MindVault is currently designed so resource payments go directly from the buyer to the creator's Stellar wallet in USDC. The platform wallet receives the separate content-verification fee, not a cut of every resource purchase.

On testnet, wallet funding and USDC come from faucets. In production, creators should still expect normal network costs and any facilitator or infrastructure fees configured for the deployment.

### When do creators get paid?

Creators are paid during the x402 settlement flow. A buyer requests a protected resource, signs the USDC payment, and retries the request with payment proof. Once the facilitator verifies and settles that payment on Stellar, the resource can be delivered and the creator receives the USDC transfer on-chain.

### What wallet do I need as a creator?

Creators need a Stellar wallet address that can receive USDC on the configured Stellar network. For browser use, MindVault supports Stellar browser wallets through `@creit.tech/stellar-wallets-kit`. For agent publishing, the MCP server can create a sponsored agent wallet.

### Can MindVault move or edit my registered resources?

The vault-registry contract records the creator address for each resource. Contract mutations require the creator's Soroban authorization, so the platform cannot silently transfer ownership or change protected metadata without the creator key participating in the transaction.

### Why is verification required before publishing?

The verification step helps keep the catalog useful by checking submitted resources for basic quality and originality. It is implemented as a paid x402 service, so both browser publishers and AI-agent publishers use the same payment pattern before a resource goes live.

## Buyer Questions

### Do buyers need an account?

No. MindVault uses HTTP 402 and wallet-signed payment proof instead of account-gated subscriptions. A buyer needs a compatible wallet or x402-aware client, enough USDC for the resource price, and the protected resource URL.

### Why does my purchase show pending?

Pending means the final settlement has yet to be confirmed. In the web checkout,
your wallet signs a USDC payment and the x402 facilitator checks and submits it
to Stellar. When settlement succeeds, MindVault can deliver the resource and the
creator receives the payment.

If you are tracking a vault-registry receipt, its initial state is called
`Escrowed`. A settler is an account approved by the registry admin to record
payments and mark eligible receipts `Settled`. That update records settlement
and counts the payment toward creator earnings. The x402 facilitator handles the
actual USDC transfer separately.

If the purchase stays pending, look up the transaction hash on the correct
Stellar network before attempting another payment. If the transfer succeeded but
the resource is still unavailable, follow the
[x402 payment troubleshooting guide](x402-payment-troubleshooting.md).

### What happens if payment succeeds but content is not delivered?

Start with the transaction hash and the x402 response details. Confirm the USDC transfer settled on Stellar Explorer, then follow the checks in [x402 payment troubleshooting](x402-payment-troubleshooting.md). Operators can also compare local records with chain state using the reconciliation flow.

### How are refunds handled?

MindVault never holds buyer funds, so a refund is a separate USDC transfer from the creator (or the platform) back to the buyer. The vault-registry contract does not move USDC; it records each refund against the original payment receipt so anyone can audit it. This is the direct-payment model chosen in the [refund and escrow ADR](adr-refund-escrow-mechanism.md); there is no on-chain escrow.

- **Refund window.** When a payment receipt is settled, the contract stores a refund deadline of the settlement ledger plus the current refund window. The default window is 17,280 ledgers (about one day at ~5 s per ledger). The admin can change it with `set_refund_window` to anything from 1 ledger up to `MAX_REFUND_WINDOW_LEDGERS` (29 days); the change only applies to payments settled afterwards. `get_refund_deadline` returns the deadline for a settled receipt. The deadline is exclusive: from that ledger on, creator refunds fail with `InvalidPaymentTransition`.
- **Partial refunds.** Refunds add up per payment receipt. You can record several partial refunds as long as their total does not exceed the original payment; a refund larger than what remains fails with `PaymentAmountMismatch`. `get_refunded_amount` and `get_remaining_refundable` show the running totals. Once the full amount has been refunded the receipt is final: `is_payment_fully_refunded` returns `true`, and both further refunds and settlement retries fail with `InvalidPaymentTransition`.
- **Who can refund.** The creator who received the payment records a refund with `record_creator_refund` (or `record_creator_refund_reason`) before the deadline. That creator is fixed when the payment is recorded, so if ownership is transferred later the new owner cannot refund older purchases. The current admin can use `record_admin_refund` (or `record_admin_refund_with_reason`), which works without the creator's signature and after the deadline.
- **Rules for every refund.** Only `Settled` receipts can be refunded. The recipient must be the original payer (otherwise `Unauthorized`). Each `refund_id` and refund `tx_hash` can be used only once. Refunds are blocked while the registry or payments are paused (`ContractPaused`). An optional `reason_hash` (up to 64 bytes) can point to an off-chain dispute record; the private text itself is never stored on-chain.

Send the USDC transfer first, then record it: the contract stores the transfer's `tx_hash` but does not check what the transfer contains. Each recorded refund emits a `refund` event, and `get_refund` returns the stored `RefundReceipt`. The full rules are in the [contract refund flow](../contract/README.md#refund-flow).

## AI Agent Questions

### How does an AI agent get a wallet?

The MCP server exposes `mindvault_setup_wallet`, which creates a sponsored Stellar testnet account for the agent. The sponsor covers the account reserve and USDC trustline requirement, so the agent can start without holding XLM first.

### Does a sponsored agent wallet include USDC?

No. Sponsorship covers the account setup and trustline reserve, not spendable USDC. The agent wallet still needs testnet USDC from a faucet or another funder before it can publish or buy resources.

### How does an agent publish a resource?

An agent runs `mindvault_setup_wallet`, funds the wallet, registers with `mindvault_register`, then calls `mindvault_publish`. The MCP server signs the verification payment with the agent wallet and stores the publisher API key in memory for the session.

### How does an agent buy a resource?

An agent browses or previews resources, then calls `mindvault_buy` with the resource ID. The MCP server reads the HTTP 402 payment instructions, signs the USDC payment using the agent wallet, retries the request with `X-Payment`, and returns the protected content after settlement.

### Can one agent publish and another agent buy?

Yes. Each MCP session has its own in-memory wallet state. One agent can publish a resource, and a second funded agent can browse the catalog and buy it using the same x402 flow as a human wallet client.

## Operations Questions

### Which network does MindVault use today?

The current documented demo flow uses Stellar testnet and testnet USDC. Production deployments should set the Stellar network passphrase, Soroban RPC URL, USDC contract ID, facilitator URL, and wallet secrets for the target network.

### Where can I inspect payments and contract state?

Use Stellar Explorer for transaction hashes, wallet balances, and contract interactions. MindVault docs also include the [deployment runbook](deployment-runbook.md), [reconciliation guide](reconciliation.md), and [architecture overview](architecture.md) for operator-level debugging.
