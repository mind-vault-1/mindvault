# MindVault Contracts (Soroban)

Soroban smart contracts for MindVault. Today there is one:

## `vault-registry`

An on-chain registry of vault resources. It is the transparent source of truth
for **what** exists in the vault, **who** owns it, and **what it costs** —
anyone can read it directly from the chain without trusting the MindVault API.

Payments themselves do **not** run through this contract. They continue to flow
through x402 and the USDC Stellar Asset Contract (see the root README). The
registry complements that: the server settles payment via x402, and records /
reads the canonical resource entry here.

### Public contract functions

The current `vault-registry` contract exposes 12 public functions. Its API is
limited to catalog records and their administration; the repository does not
currently expose contract functions for payment settlement, leases, or
moderation. Payments use x402 off-chain, and leases remain a proposed design
([ADR](../docs/adr-time-limited-access-leases.md)).

| Group | Function | Auth | Arguments | Returns | Description |
|-------|----------|------|-----------|---------|-------------|
| Catalog | `register(creator, id, price, metadata, tags)` | `creator` | `creator: Address` — owner; `id: String` — unique resource ID; `price: i128` — positive USDC stroops; `metadata: String` — pointer, max 512 bytes; `tags: Vec<String>` — up to 8 labels | `Result<(), Error>` | Register a listed resource. |
| Catalog | `list(start, limit)` | — | `start: u32` — zero-based index; `limit: u32` — page size, capped at 20 | `Vec<Resource>` | Return a page of resources in insertion order. |
| Catalog | `get(id)` | — | `id: String` — resource ID | `Result<Resource, Error>` | Fetch a resource; errors with `NotFound` if absent. |
| Catalog | `exists(id)` | — | `id: String` — resource ID | `bool` | Check whether a resource is registered. |
| Catalog | `count()` | — | — | `u32` | Return the total number of successful registrations. |
| Catalog | `get_owner(id)` | — | `id: String` — resource ID | `Result<Address, Error>` | Fetch the current owner; errors with `NotFound` if absent. |
| Administration | `set_price(id, new_price)` | Current creator | `id: String` — resource ID; `new_price: i128` — positive USDC stroops | `Result<(), Error>` | Change a resource's price. |
| Administration | `update_metadata(id, metadata)` | Current creator | `id: String` — resource ID; `metadata: String` — pointer, max 512 bytes | `Result<(), Error>` | Change the resource metadata pointer. |
| Administration | `set_tags(id, tags)` | Current creator | `id: String` — resource ID; `tags: Vec<String>` — up to 8 labels | `Result<(), Error>` | Replace discovery tags without changing metadata. |
| Administration | `transfer_ownership(id, new_creator)` | Current creator | `id: String` — resource ID; `new_creator: Address` — new owner | `Result<(), Error>` | Transfer ownership to another address. |
| Administration | `set_listed(id, listed)` | Current creator | `id: String` — resource ID; `listed: bool` — listing state | `Result<(), Error>` | List or delist a resource. |
| Administration | `delist(id)` | Current creator | `id: String` — resource ID | `Result<(), Error>` | Convenience method equivalent to `set_listed(id, false)`. |

### Error codes

| Code | Error | Description |
|------|-------|-------------|
| `1` | `AlreadyRegistered` | A resource with the given `id` already exists. |
| `2` | `NotFound` | No resource matches the given `id`. |
| `3` | `InvalidPrice` | Price is `<= 0`. |
| `4` | `MetadataTooLong` | Metadata pointer exceeds `MAX_METADATA_POINTER_LEN` (512 bytes). |
| `5` | `InvalidTag` | More than 8 tags, or a tag is empty or longer than 32 bytes. |

### Events

All events use the topic `(symbol, id)` — the first element identifies the event
kind, the second carries the affected resource id.

| Event | Payload | Triggered by |
|-------|---------|-------------|
| `register` | `creator: Address` | `register()` succeeds |
| `setprice` | `new_price: i128` | `set_price()` succeeds |
| `updmeta` | `()` | `update_metadata()` succeeds |
| `settags` | `tags: Vec<String>` | `set_tags()` succeeds |
| `transfer` | `new_creator: Address` | `transfer_ownership()` succeeds |
| `setlisted` | `listed: bool` | `set_listed()` (and `delist()`) succeeds |

### Price units

`price` is an `i128` in **USDC stroops** (7 decimal places).  
Examples: `1_000_000` = 0.10 USDC, `10_000_000` = 1.00 USDC, `500_000` = 0.05 USDC.

### Resource type

```rust
pub struct Resource {
    pub id: String,       // unique cuid2, matches server resource ID
    pub creator: Address, // current owner's Stellar address
    pub price: i128,      // price in USDC stroops (7 decimals)
    pub metadata: String, // pointer (IPFS URI, content hash, or JSON anchor), max 512 bytes
    pub listed: bool,     // whether the resource is available for discovery/purchase
    pub tags: Vec<String>, // discovery labels (up to 8, max 32 bytes each)
}
```

### Constants

| Constant | Value | Description |
|----------|-------|-------------|
| `MAX_METADATA_POINTER_LEN` | `512` | Maximum length of the metadata pointer in bytes. |

### Tags on `register` (v2)

`register` now requires a fifth argument `tags: Vec<String>`. Existing callers must pass
`[]` (empty tags) until they adopt labels. The `Resource` struct gains a `tags` field;
`set_tags` updates tags without touching `metadata`.

Tags are limited to 8 values, each 1–32 bytes long; invalid tags return
`InvalidTag`.

**Migration:** redeploy the contract, regenerate TypeScript bindings
(`CONTRACT_WASM=... pnpm contract:bindings`), and update every `register` call site to
include `tags` (use `[]` for resources without labels). Server-side filtering by tag is
a follow-up; tags are stored on-chain for catalog use.

### Develop

```bash
cargo test                                           # run unit tests
stellar contract build --manifest-path Cargo.toml    # build wasm
```

### Deploy (testnet)

```bash
# One-time: create & fund an identity
stellar keys generate deployer --network testnet --fund

stellar contract deploy \
  --wasm target/wasm32v1-none/release/vault_registry.wasm \
  --source deployer \
  --network testnet
```

The command prints the deployed contract ID — wire it into the server config so
the backend can record resources on registration.

### Testnet Deployment

The current canonical testnet deployment:

| Field             | Value                                                          |
|-------------------|----------------------------------------------------------------|
| Contract ID       | `CDQKUIADLO5S5WEHEUTTXX2M45WAHVRU2PBEBD6ZGDKMOP5A72FJ3OD4`     |
| Wasm Hash         | `fa60c0c2086fddf6add8abc7e1b191e1368ed62983f4e967069fc4b4d679c8eb` |
| Deployer Address  | `GDAL5CGX7PU56PS2GJW65JNZSN7VLWI6R7H7E3G2HVS5R6XQQI2NJX34`     |
| Network           | Stellar Testnet (`Test SDF Network ; September 2015`)          |
| Soroban RPC       | `https://soroban-testnet.stellar.org`                          |
| Deployment Date   | 2026-05-27                                                     |
| Explorer          | [stellar.expert](https://stellar.expert/explorer/testnet/contract/CDQKUIADLO5S5WEHEUTTXX2M45WAHVRU2PBEBD6ZGDKMOP5A72FJ3OD4) |

Set `VAULT_REGISTRY_CONTRACT_ID` and `SOROBAN_RPC_URL` in the server `.env`
(see [`server/.env.example`](../server/.env.example)) so the backend can
record/read resources on this contract.

### Emergency pause

See [contract-registry-pause-decision.md](../docs/contract-registry-pause-decision.md)
for the architecture spike on admin pause/unpause. **v1 does not implement pause**
(creator-scoped writes + off-chain ops are sufficient for the current trust model).

### Ideas for contributors

- Optional escrow/refund extension (see the root README's "Not Yet Built").
- A TypeScript binding generated via `stellar contract bindings typescript`
  for the `server/` and `web/` packages to consume.
