# MindVault documentation index

Start with [local setup](local-setup.md) to run the stack, [architecture](architecture.md) for the payment and on-chain model, or the [MCP quickstart](mcp-quickstart.md) for agent access. The [glossary](GLOSSARY.md) and [FAQ](faq.md) answer common questions.

## Contract

On-chain vault-registry design, deployment, and verification.

- [ADR: fee configuration](adr-fee-config.md) — fee settings and their rationale.
- [ADR: refund escrow mechanism](adr-refund-escrow-mechanism.md) — refund and escrow design.
- [ADR: time-limited access leases](adr-time-limited-access-leases.md) — lease-based access.
- [Contract event indexing](contract-event-indexing.md) — indexing on-chain events.
- [Contract method and event reference](contract-method-event-reference.md) — generated API reference.
- [Contract registry pause decision](contract-registry-pause-decision.md) — pause behavior and decision record.
- [Contract roles and authorization](contract-roles-authorization.md) — roles, signers, and permissions.
- [Contract storage footprint](contract-storage-footprint.md) — ledger entry sizes and budgets.
- [Contract storage migration](contract-storage-migration.md) — migrating stored data.
- [Contract test map](contract-test-map.md) — tests mapped to contract behavior.
- [Contract TTL lifecycle](contract-ttl-lifecycle.md) — ledger time-to-live handling.
- [Contract upgrade checklist](contract-upgrade-checklist.md) — preflight checks for a WASM upgrade.
- [Contract upgrade rehearsal on testnet](contract-upgrade-rehearsal-testnet.md) — rehearsal procedure.
- [Creator-signed registration flow](creator-signed-registration-flow.md) — signing registration off-chain.
- [Delist strategy decision](delist-strategy-decision.md) — how delisting is represented.
- [Index repair](index-repair.md) — repairing registry indexes.
- [Registry client bindings](registry-client-bindings.md) — using the generated client.
- [Regenerating bindings](regenerating-bindings.md) — binding generation workflow.
- [Tag index repair design](tag-index-repair-design.md) — design for repairing tag indexes.

## Server

Express API, configuration, storage, and publishing lifecycle.

- [API examples](api-examples.md) — example requests and responses.
- [Environment variables](environment-variables.md) — complete server and MCP variable reference.
- [Request signatures](request-signature.md) — optional HMAC request signing.
- [Resource publish lifecycle](resource-publish-lifecycle.md) — from upload to on-chain registration.
- [Server environment variables](server-env.md) — redirect to the merged environment guide.
- [Supabase setup](supabase-setup.md) — database and storage configuration.

## MCP

Agent-facing tools, safety settings, diagnostics, and operations.

- [Adding a tool](mcp-adding-a-tool.md) — how to extend the tool surface.
- [Agent-to-agent demo](mcp-agent-to-agent-demo.md) — example agent flow.
- [Architecture](mcp-architecture.md) — MCP server components.
- [Audit log](mcp-audit-log.md) — audit event format.
- [Audit query](mcp-audit-query.md) — querying audit data.
- [Audit rotation recovery](mcp-audit-rotation-recovery.md) — recovering from key rotation.
- [Catalog cache](mcp-catalog-cache.md) — catalog caching behavior.
- [Client compatibility](mcp-client-compatibility.md) — supported clients.
- [Client configs](mcp-client-configs.md) — example client configuration.
- [Correlation IDs](mcp-correlation-ids.md) — tracing requests across services.
- [Debug bundle](mcp-debug-bundle.md) — collecting diagnostic data.
- [Deployment verification](mcp-deployment-verification.md) — post-deploy checks.
- [Environment variable reference](mcp-env-variables.md) — generated variable inventory.
- [Error codes](mcp-error-codes.md) — machine-readable error codes.
- [Error reference](mcp-error-reference.md) — error shapes and meanings.
- [Integration harness](mcp-integration-harness.md) — test harness setup.
- [Local validation](mcp-local-validation.md) — validating changes locally.
- [Metadata hash](mcp-metadata-hash.md) — metadata integrity checks.
- [Metrics](mcp-metrics.md) — exposed metrics.
- [Offline validation](mcp-offline-validation.md) — validating without network access.
- [On-chain preflight](mcp-onchain-preflight.md) — checks before submitting transactions.
- [Progress notifications](mcp-progress-notifications.md) — long-running tool updates.
- [Protocol change policy](mcp-protocol-change-policy.md) — compatibility rules.
- [Provenance](mcp-provenance.md) — resource provenance tracking.
- [Publish checklist](mcp-publish-checklist.md) — checks before publishing.
- [Quickstart](mcp-quickstart.md) — install and first calls.
- [Receipt consistency](mcp-receipt-consistency.md) — receipt validation.
- [Receipt export](mcp-receipt-export.md) — exporting purchase receipts.
- [Retention](mcp-retention.md) — data retention policy.
- [RPC failover](mcp-rpc-failover.md) — failover between RPC endpoints.
- [Safety and reliability](mcp-safety-and-reliability.md) — spend ceilings, upstream errors, exports, restores.
- [Security guide](mcp-security-guide.md) — key handling and confirmation policy.
- [Server factory](mcp-server-factory.md) — constructing server instances.
- [Server status resource](mcp-server-status-resource.md) — status resource shape.
- [Smoke test](mcp-smoke-test.md) — deployment smoke test.
- [State backup threat model](mcp-state-backup-threat-model.md) — risks around saved state.
- [State migration preview](mcp-state-migration-preview.md) — previewing state migrations.
- [State recovery](mcp-state-recovery.md) — recovering state files.
- [Structured output](mcp-structured-output.md) — structured response format.
- [Support bundle](mcp-support-bundle.md) — collecting support information.
- [Timeouts and retries](mcp-timeouts-retries.md) — deadlines and backoff policy.
- [Tool allowlist](mcp-tool-allowlist.md) — restricting exposed tools.
- [Tool annotations](mcp-tool-annotations.md) — tool hints and annotations.
- [Tool arguments](mcp-tool-arguments.md) — argument conventions.
- [Tool reference](mcp-tool-reference.md) — full tool list.
- [Transaction lifecycle](mcp-tx-lifecycle.md) — transaction submission and polling.
- [Upstream health](mcp-upstream-health.md) — upstream failure handling.
- [USDC units](mcp-usdc-units.md) — decimal and stroop conversions.
- [Verifier rotation](mcp-verifier-rotation.md) — rotating verification credentials.
- [Verify install](mcp-verify-install.md) — installation checks.
- [Wallet profiles](mcp-wallet-profiles.md) — stored wallet profiles.
- [x402 retry classification](mcp-x402-retry-classification.md) — which failures are retried.

## Web and payment UX

Browser flows, wallet connection, and payment troubleshooting.

- [Bundle analysis](bundle-analysis.md) — frontend bundle size analysis.
- [Stellar transaction troubleshooting](stellar-transaction-troubleshooting.md) — ledger failure decision tree.
- [Wallet connection troubleshooting](wallet-connection-troubleshooting.md) — wallet connection issues.
- [x402 browser payment walkthrough](x402-browser-payment-walkthrough.md) — end-to-end browser purchase.
- [x402 payment troubleshooting](x402-payment-troubleshooting.md) — payment and signing failures.
- [x402 sequence diagram](x402-sequence-diagram.md) — payment sequence overview.

## Operations

Deployment, incident response, and local environment management.

- [Deployment runbook](deployment-runbook.md) — full-stack deployment steps.
- [Issue labels](LABELS.md) — repository label conventions.
- [Local testnet reset](local-testnet-reset.md) — partial and full local resets.
- [Mainnet deployment checklist](mainnet-deployment-checklist.md) — mainnet launch checks.
- [Reconciliation](reconciliation.md) — DB/on-chain drift detection.
- [Registry/API divergence runbook](registry-api-divergence-runbook.md) — incident recovery.
- [Registry cursor](registry-cursor.md) — event cursor handling.
- [Stellar testnet funding](stellar-testnet-funding.md) — funding testnet accounts.
