# MindVault

MindVault is a payment-protected vault for digital resources built on Stellar. Creators store their work and MindVault wraps it with an HTTP 402 paywall using the [x402 protocol](docs/GLOSSARY.md#x402). Anyone with the resource URL — whether a human in a browser or an AI agent running autonomously — pays USDC on Stellar to access it.

## The Problem

Creators produce valuable digital work every day, from datasets and research to code, prompts, and trained models. Yet there’s no simple way to protect and monetize their work for both human and machine consumers.

Traditional paywalls rely on accounts, logins, and subscriptions. While this works well for humans, it doesn’t work for AI agents. An agent can’t easily create an account, manage subscriptions, or go through authentication flows. But it can send HTTP requests and sign blockchain payments. That should be all it needs.

## What MindVault Does

MindVault gives creators a vault for their digital resources. Each stored resource gets a unique URL with a programmable paywall. When anything — a browser, a script, an AI agent — requests that URL:

1. The vault returns HTTP 402 (Payment Required) with the price and the creator's Stellar wallet address
2. The requester signs a USDC payment on Stellar
3. The requester retries the request with proof of payment
4. The vault delivers the resource and the USDC goes directly to the creator

One URL. One payment. One delivery. No accounts. No middleman.

## How We Use Stellar

MindVault is built entirely on Stellar's infrastructure. Every payment that flows through the platform is a real USDC transaction on the Stellar network.

**x402 Protocol** — The HTTP 402 status code was reserved for "Payment Required" but never standardized. The x402 protocol gives it a purpose. When a client requests a paywalled resource, the server returns a 402 with a `PAYMENT-REQUIRED` header containing the price, destination wallet, network, and payment scheme. The client signs a [Soroban](docs/GLOSSARY.md#soroban) authorization entry for a USDC transfer, attaches it to the retry request, and the x402 facilitator verifies and settles the transaction on-chain. We use the `@x402/express` middleware on the server and `@x402/stellar` for signing on the client.

**USDC on Soroban** — All payments use the Stellar testnet USDC token contract (`CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA`). This is a Stellar Asset Contract (SAC) that wraps the classic USDC issuer. Balances are interchangeable between classic and Soroban operations.

**Wallet Connection** — The web app uses `@stellar/freighter-api` to connect [Freighter](https://www.freighter.app/) browser wallets. When a user pays for a resource, Freighter signs the Soroban transaction entry directly via the Freighter extension API.

**[Sponsored Agent Accounts](docs/GLOSSARY.md#sponsored-accounts)** — The MCP server uses the [stellar-sponsored-agent-account](https://github.com/oceans404/stellar-sponsored-agent-account) service to create wallets for AI agents. The service sponsors the ~1.5 XLM reserve needed to create an account and establish a USDC trustline, so an agent can get a wallet with zero upfront cost.

**Two Platform Wallets** — MindVault operates two separate Stellar wallets. The platform wallet (`GB6LGS25...`) receives verification fees. The agent wallet (`GDNNUI6N...`) pays for verification when publishing via the MCP server. Both are visible on Stellar Explorer with real USDC transactions flowing between them.

**Facilitator** — Payment verification and settlement is handled by the x402 facilitator at `x402.org/facilitator` (Coinbase, testnet, fees sponsored). The facilitator calls `/verify` to validate the signed auth entry and `/settle` to submit the transaction on-chain.

## Content Verification

Before a resource goes live in the vault, a built-in AI agent reviews it for originality and quality. This agent is itself an x402-paid service. It has its own endpoint (`POST /verify-content`), its own price ($0.10 USDC), and it receives payments to the platform's Stellar wallet.

When a creator publishes a resource from the web app, their browser wallet pays the verification fee via x402. When an AI agent publishes through the MCP server, the agent's wallet pays the same fee through the same protocol.

The verification agent has processed 7 verifications, approved 2, rejected 5, and earned $0.70 USDC. It correctly rejects test submissions and placeholder content while approving genuine resource listings. Its full activity feed is visible on the Agent page in the app.

## Who Uses MindVault

**Creators** store their resources, set a price in USDC, and receive payments directly to their Stellar wallet every time someone accesses their work. No platform cut.

**AI Agents** can browse the catalog, pay for resources, and even publish their own — all programmatically through the API or [MCP](docs/GLOSSARY.md#mcp) server. No accounts, no OAuth. An HTTP request and a Stellar payment is all they need.

**Humans** connect a [Freighter](https://www.freighter.app/) browser wallet, browse the vault, and pay to access resources with one click.

All three interact with the same URLs, the same 402 responses, and the same x402 payment flow.

## MCP Server

MindVault includes an MCP server that lets any AI system (Claude Code, Codex, or any MCP-enabled client) interact with the vault through natural conversation.

Available tools (the full registered set; see [docs/mcp-tool-reference.md](docs/mcp-tool-reference.md) for argument contracts):

| Tool                                   | Description                                                                | Example                                                         |
| -------------------------------------- | -------------------------------------------------------------------------- | --------------------------------------------------------------- |
| `mindvault_setup_wallet`               | Create a Stellar wallet using the sponsored account protocol               | `"Create a wallet for me"`                                      |
| `mindvault_wallet_info`                | Check wallet address and USDC balance                                      | `"What's my wallet balance?"`                                   |
| `mindvault_wallet_balances`            | List balances for every configured agent wallet plus the platform wallet   | `"Show all wallet balances"`                                    |
| `mindvault_browse`                     | List catalog resources (same filters and sort options as search)           | `"List the cheapest resources first"`                           |
| `mindvault_search`                     | Search catalog by keyword, price, type, status, owner, tags, listed        | `"Find verified links under 1 USDC"`                            |
| `mindvault_preview`                    | Get details and price for a resource                                       | `"Preview resource swcn98besxpp6t1u8e77fqz3"`                   |
| `mindvault_register`                   | Register as a publisher using the agent's wallet                           | `"Register me as Alice, alice@example.com"`                     |
| `mindvault_publish`                    | Publish a resource and pay for verification via x402                       | `"Publish 'My Dataset' for 5 USDC at https://example.com/data"` |
| `mindvault_publish_status`             | Poll verification and on-chain sync status after publish                   | `"Check publish status for swcn98besxpp6t1u8e77fqz3"`           |
| `mindvault_buy`                        | Pay USDC and access a resource via x402 (optional wait for settlement)     | `"Buy resource swcn98besxpp6t1u8e77fqz3"`                       |
| `mindvault_buy_lease`                  | Buy an hour, day, or week access lease, paid to the creator in USDC        | `"Lease swcn98besxpp6t1u8e77fqz3 for a day"`                    |
| `mindvault_lease_status`               | Read the on-chain lease for a resource and holder and whether it is active | `"Is my lease on swcn98besxpp6t1u8e77fqz3 still active?"`       |
| `mindvault_purchase_history`           | List locally persisted purchase receipts (filter by resource/network)      | `"Show my purchase history for stellar:testnet"`                |
| `mindvault_export_receipts`            | Export purchase receipts as a schema-versioned JSON or CSV document        | `"Export August's receipts as CSV"`                             |
| `mindvault_metrics`                    | Read opt-in tool metrics, optionally reset, exported as JSON or OTLP       | `"Show metrics"`                                                |
| `mindvault_server_endpoints`           | Introspect this deployment's HTTP API from its published OpenAPI spec      | `"What endpoints does the server expose?"`                      |
| `mindvault_register_onchain`           | Retry on-chain registration for a published, verified resource             | `"Register resource swcn98besxpp6t1u8e77fqz3 on-chain"`         |
| `mindvault_update_metadata`            | Update on-chain metadata pointer for a resource                            | `"Update metadata for swcn98besxpp6t1u8e77fqz3 to ipfs://..."`  |
| `mindvault_set_price`                  | Update on-chain USDC price for a resource                                  | `"Set price for swcn98besxpp6t1u8e77fqz3 to 10 USDC"`           |
| `mindvault_transfer_ownership`         | Transfer ownership of a registered resource to a new owner address         | `"Transfer swcn98besxpp6t1u8e77fqz3 to GA6H..."`                |
| `mindvault_set_listed`                 | Manage catalog availability by listing/delisting a resource on-chain       | `"Delist resource swcn98besxpp6t1u8e77fqz3"`                    |
| `mindvault_agent_status`               | Check the verification agent's earnings and activity                       | `"What's the agent's status?"`                                  |
| `mindvault_registry_info`              | Return the on-chain vault-registry contract details                        | `"Show me registry info"`                                       |
| `mindvault_registry_lookup`            | Look up a resource directly from the on-chain vault registry by ID         | `"Look up resource swcn98besxpp6t1u8e77fqz3 on-chain"`          |
| `mindvault_registry_list`              | Page through resources registered on-chain (Soroban `list`)                | `"List on-chain registry resources start 0 limit 20"`           |
| `mindvault_registry_creator_page`      | Page one creator's on-chain resources, filtered by listed/lifecycle state  | `"List my on-chain resources, listed only"`                     |
| `mindvault_registry_tag_search`        | Find on-chain resources whose tag starts with a prefix                     | `"Find on-chain resources tagged dat*"`                         |
| `mindvault_tx_status`                  | Look up a Stellar transaction status by hash                               | `"Check tx a1b2c3d4..."`                                        |
| `mindvault_reset`                      | Clear the persisted wallet and publisher API key; needs confirm: true      | `"Reset my agent credentials"`                                  |
| `mindvault_verify_install`             | Verify the MCP server install and configuration (local checks, no network) | `"Verify my install"`                                           |
| `mindvault_debug_bundle`               | Export a sanitized debug bundle for bug reports (secrets removed, offline) | `"Export a debug bundle for this ticket"`                       |
| `mindvault_accept_transfer`            | Accept a pending ownership transfer for a registered resource              | `"Accept the pending transfer for swcn98besxpp6t1u8e77fqz3"`    |
| `mindvault_backup_state`               | Export encrypted local state to a recovery file                            | `"Back up my agent state"`                                      |
| `mindvault_batch_catalog_lookup`       | Look up several catalog resources in one call                              | `"Look up these five resource ids"`                             |
| `mindvault_cache_chain_diff`           | Compare cached catalog records with on-chain registry records              | `"Check my cached catalog against on-chain"`                    |
| `mindvault_cancel_transfer`            | Cancel a pending ownership transfer                                        | `"Cancel the pending transfer for swcn98besxpp6t1u8e77fqz3"`    |
| `mindvault_check_bindings`             | Verify registry-client bindings match the deployed contract                | `"Check my contract bindings"`                                  |
| `mindvault_check_consistency`          | Compare a catalog resource with its on-chain registry record               | `"Check swcn98besxpp6t1u8e77fqz3 for drift"`                    |
| `mindvault_check_state_permissions`    | Verify the local state file has safe permissions                           | `"Check my state file permissions"`                             |
| `mindvault_client_config`              | Generate MCP client config for this server                                 | `"Give me a Cursor MCP config"`                                 |
| `mindvault_compare_state_backup`       | Compare local state with an encrypted backup                               | `"Compare my state with this backup"`                           |
| `mindvault_contract_event_history`     | Read on-chain registry events for a resource                               | `"Show events for swcn98besxpp6t1u8e77fqz3"`                    |
| `mindvault_explain_error_code`         | Explain a vault-registry error code and recovery step                      | `"What does contract error 12 mean?"`                           |
| `mindvault_export_profiles`            | Export non-secret profile setup metadata                                   | `"Export my wallet profiles"`                                   |
| `mindvault_fee_config`                 | Read on-chain registry fee configuration                                   | `"Show the current fee config"`                                 |
| `mindvault_freeze`                     | Permanently freeze a resource's on-chain metadata pointer                  | `"Freeze metadata for swcn98besxpp6t1u8e77fqz3"`                |
| `mindvault_import_profiles`            | Import non-secret profile setup metadata                                   | `"Import these wallet profiles"`                                |
| `mindvault_import_wallet`              | Import an existing Stellar wallet by secret key                            | `"Import my wallet"`                                            |
| `mindvault_list_profiles`              | List wallet profiles and the active profile                                | `"List my wallet profiles"`                                     |
| `mindvault_mainnet_banner`             | Explain mainnet costs and paid-operation confirmation                      | `"Explain mainnet confirmations"`                               |
| `mindvault_metadata_diff`              | Compare catalog metadata with the on-chain registry record                 | `"Diff metadata for swcn98besxpp6t1u8e77fqz3"`                  |
| `mindvault_migration_preview`          | Preview a local state-schema migration before applying it                  | `"Preview the state migration"`                                 |
| `mindvault_network_profile`            | Inspect effective Stellar/x402 network configuration                       | `"Show my network profile"`                                     |
| `mindvault_onchain_preflight`          | Check contract, network and schema readiness for on-chain tools            | `"Run on-chain preflight"`                                      |
| `mindvault_pending_transfer`           | Read a resource's open ownership-transfer proposal                         | `"Is there a pending transfer for swcn98besxpp6t1u8e77fqz3?"`   |
| `mindvault_prepare_ownership_transfer` | Build an unsigned ownership-transfer transaction                           | `"Prepare a transfer to GA6H..."`                               |
| `mindvault_preview_metadata_hash`      | Preview the content digest anchored in metadata                            | `"Preview the metadata hash for swcn98besxpp6t1u8e77fqz3"`      |
| `mindvault_prewarm_catalog`            | Warm the offline catalog cache with a full fetch                           | `"Warm my catalog cache"`                                       |
| `mindvault_publish_batch`              | Publish up to 10 link resources in one batch                               | `"Publish these ten links"`                                     |
| `mindvault_publish_batch_preview`      | Validate batch-publish items before signing or paying                      | `"Preview this batch publish"`                                  |
| `mindvault_query_audit_log`            | Query the operator audit log by time, tool and outcome                     | `"Show failed tool calls from yesterday"`                       |
| `mindvault_recover_catalog_cache`      | Explain how to refresh stale catalog index data                            | `"My catalog looks stale"`                                      |
| `mindvault_registry_count`             | Read on-chain registry resource counts                                     | `"How many resources are listed?"`                              |
| `mindvault_registry_health`            | Check health of API, Horizon, RPC, contract and x402                       | `"Check MCP dependency health"`                                 |
| `mindvault_repair_sponsored_account`   | Repair a half-created sponsored account                                    | `"Repair my sponsored account"`                                 |
| `mindvault_resource_change_log`        | List recent price and metadata changes for a resource                      | `"Show change log for swcn98besxpp6t1u8e77fqz3"`                |
| `mindvault_resource_provenance`        | List creator, purchase and ownership history for a resource                | `"Who owned swcn98besxpp6t1u8e77fqz3?"`                         |
| `mindvault_restore_state`              | Restore local state from an encrypted backup                               | `"Restore my state from this backup"`                           |
| `mindvault_rotate_publisher_key`       | Rotate the active profile's publisher API key                              | `"Rotate my publisher key"`                                     |
| `mindvault_royalty`                    | Set or clear a resource-specific royalty recipient                         | `"Set royalty recipient for swcn98besxpp6t1u8e77fqz3"`          |
| `mindvault_rpc_health`                 | Check Horizon and Soroban RPC endpoints and latency                        | `"Check my RPC endpoints"`                                      |
| `mindvault_set_tags`                   | Replace the discovery tags on an on-chain resource                         | `"Set tags to data, ai on swcn98besxpp6t1u8e77fqz3"`            |
| `mindvault_spending_summary`           | Summarize local purchase totals by currency and time range                 | `"How much did I spend this month?"`                            |
| `mindvault_state_diagnostics`          | Report how the local state file loaded at startup                          | `"Diagnose my state file"`                                      |
| `mindvault_subscribe_resource`         | Watch a resource for price and status changes                              | `"Watch swcn98besxpp6t1u8e77fqz3"`                              |
| `mindvault_support_bundle`             | Export a redacted incident support bundle                                  | `"Export a support bundle for ticket 42"`                       |
| `mindvault_switch_network_profile`     | Switch wallet profile and network, then verify install                     | `"Switch to mainnet profile"`                                   |
| `mindvault_terms`                      | Get or set on-chain licensing terms hash                                   | `"Set my terms hash"`                                           |
| `mindvault_upstream_health`            | Check health of all configured upstream services                           | `"Check upstream health"`                                       |
| `mindvault_use_profile`                | Switch the active wallet profile, creating it if needed                    | `"Use my publisher profile"`                                    |
| `mindvault_verify_attestation`         | Verify a verifier attestation hash on-chain                                | `"Verify this attestation hash"`                                |
| `mindvault_verify_deployment`          | Compare deployment config with the expected manifest                       | `"Verify my deployment"`                                        |
| `mindvault_verify_publisher`           | Check publisher registration and API key availability                      | `"Am I a registered publisher?"`                                |
| `mindvault_verify_receipt`             | Verify a payment receipt's amount, network and resource                    | `"Verify this payment receipt"`                                 |
| `mindvault_wallet_allowance`           | Summarize balance, pending spend and payment ceiling                       | `"What can I safely spend?"`                                    |

### Install

```bash
cd mcp && pnpm install && pnpm build

# Claude Code
claude mcp add mindvault node /path/to/mindvault/mcp/dist/index.js

# Codex
codex mcp add mindvault -- node /path/to/mindvault/mcp/dist/index.js
```

Copy-ready configs for Claude Code, Claude Desktop, Codex, Cursor, VS Code, and Windsurf — plus the state file path, network profiles, and security notes — are in **[docs/mcp-client-configs.md](docs/mcp-client-configs.md)**.

Which MCP features each client needs, and what still works when a client lacks one, is in **[docs/mcp-client-compatibility.md](docs/mcp-client-compatibility.md)**.

All env vars are optional — the defaults point to the hosted testnet backend:

| Variable                     | Default                                                | Description                                                           |
| ---------------------------- | ------------------------------------------------------ | --------------------------------------------------------------------- |
| `MINDVAULT_URL`              | `https://mindvault-hyr3.onrender.com`                  | MindVault API base URL                                                |
| `SPONSORED_ACCOUNT_URL`      | `https://stellar-sponsored-agent-account.onrender.com` | Sponsored wallet creation service                                     |
| `VAULT_REGISTRY_CONTRACT_ID` | testnet contract ID                                    | On-chain vault-registry contract                                      |
| `HORIZON_URL`                | `https://horizon-testnet.stellar.org`                  | Stellar Horizon endpoint (for USDC balance checks)                    |
| `SOROBAN_RPC_URL`            | `https://soroban-testnet.stellar.org`                  | Soroban RPC endpoint (for tx status and payments)                     |
| `MINDVAULT_METRICS`          | _(unset)_                                              | Opt-in tool-level metrics; set to `1` to enable                       |
| `MCP_LOG_LEVEL`              | `info`                                                 | Logging priority level threshold: `debug`, `info`, `warn`, or `error` |

Every tool validates its arguments against an explicit schema before doing any work: unknown or malformed arguments are rejected with a deterministic error instead of reaching the API as a failed request. See **[docs/mcp-tool-arguments.md](docs/mcp-tool-arguments.md)** for the per-tool contract and error shape.

Adding a tool? **[docs/mcp-adding-a-tool.md](docs/mcp-adding-a-tool.md)** lists every file a new tool must be declared in, the tests that guard each one, and the commands to validate it before opening a PR.

An agent can set up a wallet, register as a publisher, publish a resource (paying for verification), and then another agent can discover and buy that resource. The full agent-to-agent economy runs through x402.

Operators who want lightweight visibility into tool usage can enable opt-in metrics (`MINDVAULT_METRICS=1`) and read them with the `mindvault_metrics` tool (JSON or OTLP format; `MINDVAULT_METRICS_EXPORT_CONSOLE=1` mirrors each call's metrics to stderr). See **[docs/mcp-metrics.md](docs/mcp-metrics.md)**.

For a copy-pasteable, end-to-end agent session — wallet setup → register → publish → browse → buy — see **[docs/mcp-quickstart.md](docs/mcp-quickstart.md)**. For a step-by-step demo with example outputs for every tool call, see **[docs/mcp-agent-to-agent-demo.md](docs/mcp-agent-to-agent-demo.md)**.

To verify the whole flow automatically, run the smoke test (`pnpm --filter @mindvault/mcp smoke`) — it boots the MCP server and drives setup → register → publish → preview → buy against a mock backend (or testnet), exiting non-zero on any failed tool call. See **[docs/mcp-smoke-test.md](docs/mcp-smoke-test.md)**.

CI additionally runs a fixture-backed **install smoke test** (`pnpm --filter @mindvault/mcp smoke:install`) that starts the built server the way an agent client does — `node mcp/dist/index.js` over stdio — and drives read-only tool calls against in-process fixtures, so an install that cannot boot or serve its tools fails the build. See **[docs/mcp-smoke-test.md](docs/mcp-smoke-test.md#install-smoke-smokeinstall)**.

For fast Vitest coverage of the MCP request surface itself (`listTools` / `callTool` over an in-memory SDK transport with mocked fetch/registry), see **[docs/mcp-integration-harness.md](docs/mcp-integration-harness.md)**.

Tool failures from the API, x402, Horizon, and the vault-registry are normalized into a single structured form — a summary, a machine-readable `Source · Category · HTTP` line, and one actionable next step. See **[docs/mcp-error-reference.md](docs/mcp-error-reference.md)**.

Tools with structured results (catalog, wallet, preview, buy, registry, receipts, …) return a stable JSON object as MCP `structuredContent` next to the existing text block. See **[docs/mcp-structured-output.md](docs/mcp-structured-output.md)**. Receipts from `mindvault_buy` can be exported as a schema-versioned JSON or CSV document with an explicit currency and total. See **[docs/mcp-receipt-export.md](docs/mcp-receipt-export.md)**. For what a receipt does and does not prove, how confirmation changes status, and recovery after an ambiguous or delayed payment, see **[docs/mcp-receipt-consistency.md](docs/mcp-receipt-consistency.md)**.

Long-running tools stream MCP `notifications/progress` updates when the client supplies a progress token — `mindvault_publish_status` with `wait: true` reports every poll while verification settles, so an agent sees movement instead of a hung call. See **[docs/mcp-progress-notifications.md](docs/mcp-progress-notifications.md)**.

Every outbound call runs under a configurable `AbortController` deadline, so a hung backend fails fast instead of blocking the agent. Idempotent reads additionally retry transient failures with bounded, jittered backoff — payments never do, since a replay could settle twice. See **[docs/mcp-timeouts-retries.md](docs/mcp-timeouts-retries.md)**.

USDC amounts arrive in two encodings — Horizon decimals and Soroban stroops, a factor of 10⁷ apart — so every conversion runs through one tagged boundary that a balance cannot cross without declaring its unit. See **[docs/mcp-usdc-units.md](docs/mcp-usdc-units.md)**.

## Project Structure

```
mindvault/
  server/     Express backend, x402 middleware, Supabase, verification agent
  web/        React frontend, Stellar wallet connection, Tailwind
  mcp/        MCP server for AI agent access
```

## Running Locally

Requires Node.js 20+, pnpm, and a Supabase project (free tier). Stellar testnet wallets need XLM (via Friendbot) and Soroban USDC for x402 payments.

### Quick start

See the complete **[Local Setup Guide](docs/local-setup.md)** to get from a fresh clone to a running server and web app.

Set `VITE_API_URL=http://localhost:4021` when running the web app separately (e.g. in a `web/.env` file).

### Makefile targets

| Target            | Description                                                         |
| ----------------- | ------------------------------------------------------------------- |
| `make setup`      | Install deps, run DB migrations, generate a testnet wallet          |
| `make setup-usdc` | Add USDC trustline for `AGENT_SECRET_KEY` and print faucet guidance |
| `make dev`        | Start server and web app together                                   |
| `make dev-server` | Backend only on `:4021`                                             |
| `make dev-web`    | Frontend only on `:5173`                                            |
| `make seed`       | Seed the catalog with sample resources for local dev                |
| `make test`       | Run unit tests                                                      |
| `make bindings`   | Regenerate TypeScript bindings from the deployed testnet contract   |

### Local services

MindVault does not require Docker Compose. External services used locally:

- **Supabase** — Postgres (`DATABASE_URL`) and file storage (`SUPABASE_URL`, `SUPABASE_SERVICE_KEY`)
- **Stellar testnet** — Soroban RPC (`SOROBAN_RPC_URL`), Friendbot for XLM, Soroban USDC for x402
- **OpenRouter** — AI verification (`OPENROUTER_API_KEY`)
- **x402 facilitator** — payment verify/settle (`FACILITATOR_URL`, default `https://www.x402.org/facilitator`)

Wallet helpers live in `server/scripts/generate-wallet.ts` (run via `make wallets` or `pnpm generate-wallet`) and `server/scripts/setup-usdc.ts` (run via `make setup-usdc`).

## Architecture

- **[docs/architecture.md](docs/architecture.md)** — how x402 + USDC handles payment and how the vault-registry contract is the on-chain source of truth for ownership, price, and content integrity. Includes a full system diagram.
- **[docs/faq.md](docs/faq.md)** — common creator and AI-agent questions about fees, payouts, wallets, verification, and buying resources.
- **[docs/x402-browser-payment-walkthrough.md](docs/x402-browser-payment-walkthrough.md)** — browser buyer path from catalog through wallet signing, settlement, and resource delivery.
- **[docs/stellar-transaction-troubleshooting.md](docs/stellar-transaction-troubleshooting.md)** — decision tree for Stellar transaction failures and uncertain ledger outcomes.
- **[docs/x402-payment-troubleshooting.md](docs/x402-payment-troubleshooting.md)** — common x402 payment/sign failures and how to fix them (browser vs MCP, Explorer inspection).
- **[docs/request-signature.md](docs/request-signature.md)** — optional HMAC-SHA256 request signatures for publisher mutations (off by default).

## Operations

- **Local testnet reset**: see [docs/local-testnet-reset.md](docs/local-testnet-reset.md) — partial (DB + storage) and full (new wallets) reset flows, MCP state file cleanup, and reseed; run `make reset` for a quick command reference.
- **Reconciliation**: see [docs/reconciliation.md](docs/reconciliation.md) — detects and reports drift between the DB and the on-chain [vault registry](docs/GLOSSARY.md#vault-registry); run with `pnpm reconcile` from `server/`.
- **Registry/API incidents**: see [docs/registry-api-divergence-runbook.md](docs/registry-api-divergence-runbook.md) — scope divergence, verify the deployment, collect evidence, and recover database/registry state safely.
- **Deployment runbook**: see [docs/deployment-runbook.md](docs/deployment-runbook.md) — step-by-step guide to deploy the full stack (contract + server + frontend + MCP) to a new Stellar network.
- **Contract upgrade checklist**: see [docs/contract-upgrade-checklist.md](docs/contract-upgrade-checklist.md) — preflight checks before deploying a new vault-registry WASM (build, optimize, test, network, contract ID, binding regeneration).
- **Contract roles and authorization**: see [docs/contract-roles-authorization.md](docs/contract-roles-authorization.md) — role capabilities, per-method authorization groups, multisigner calls, and governance implications.
- **Contract storage footprint**: see [docs/contract-storage-footprint.md](docs/contract-storage-footprint.md) — what each vault-registry ledger entry costs in XDR bytes, and the budgets that keep it from growing silently; regenerate with `make footprint`.

## Testing the 402 Flow

```bash
# Any HTTP client gets a 402 with payment instructions
curl -i https://mindvault-hyr3.onrender.com/resources/swcn98besxpp6t1u8e77fqz3
# HTTP/1.1 402 Payment Required
# PAYMENT-REQUIRED: eyJ4NDAy...  (base64 encoded payment details)
```

The `PAYMENT-REQUIRED` header contains the price, destination wallet, network, asset contract, and payment scheme. Any x402-compatible client handles it automatically.

## What Is Real

- Payments are real USDC transactions on Stellar testnet, settled through the x402 facilitator
- The AI verification agent makes real LLM calls (via OpenRouter) and real x402 payments
- The frontend connects real Stellar wallets and signs real Soroban auth entries
- The platform and agent operate from two separate Stellar wallets with visible on-chain activity
- Creator earnings are tracked from actual payment settlements
- The MCP server creates real sponsored accounts on Stellar
- Catalog search and filtering are built: the web app's `CatalogSearch` UI and the MCP `mindvault_browse` / `mindvault_search` tools filter by keyword (title and description), price range, resource type, verification status, owner, sort, and pagination. MCP also accepts `tags` and `listed` for client-side parity. Server-supported filters are sent to `GET /resources` (see [docs/api-examples.md](docs/api-examples.md#browsing-the-catalog))

## What Is Not Yet Built

- Lease-aware access on the server (the paywall still charges per request; leases are recorded on-chain and bought through the MCP, see the implementation status in [docs/adr-time-limited-access-leases.md](docs/adr-time-limited-access-leases.md))
- Full-text / indexed catalog search — current catalog filtering runs **in memory over the listed set** on each request (no database full-text index), which is fine at current scale but not a scalable search backend
- Refund mechanism
- Rate limiting
- Mainnet deployment

## Tech Stack

| Layer        | Technology                                                       |
| ------------ | ---------------------------------------------------------------- |
| Backend      | Node.js, TypeScript, Express                                     |
| Payments     | x402 protocol (`@x402/express`, `@x402/stellar`, `@x402/fetch`)  |
| Blockchain   | Stellar testnet, USDC via Soroban SAC                            |
| Database     | Supabase Postgres, Drizzle ORM                                   |
| Storage      | Supabase Storage                                                 |
| AI           | OpenRouter (model-flexible, defaults to Claude)                  |
| Frontend     | React, Vite, Tailwind CSS                                        |
| Wallets      | @stellar/freighter-api ([Freighter](https://www.freighter.app/)) |
| Agent Access | MCP server with sponsored account provisioning                   |

## Links

- x402 protocol: [x402.org](https://www.x402.org/)
- x402 on Stellar: [developers.stellar.org](https://developers.stellar.org/docs/build/agentic-payments/x402)
- Sponsored accounts: [stellar-sponsored-agent-account](https://github.com/oceans404/stellar-sponsored-agent-account)
- Freighter wallet: [freighter.app](https://www.freighter.app/)
- Circle testnet faucet: [faucet.circle.com](https://faucet.circle.com)

## License

MIT
