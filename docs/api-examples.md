# API Examples

curl examples for all core MindVault API workflows. Replace placeholder values (`<...>`) with real values.

```
BASE=https://mindvault-hyr3.onrender.com   # or http://localhost:4021 for local dev
API_KEY=mv_...                             # from POST /publishers response
RESOURCE_ID=swcn98besxpp6t1u8e77fqz3      # from POST /resources or GET /resources
```

---

## Health Check

```bash
curl -s $BASE/health
```

Expected response:

```json
{ "status": "ok" }
```

---

## Publisher Registration

### Register a publisher

```bash
curl -s -X POST $BASE/publishers \
  -H "Content-Type: application/json" \
  -d '{
    "name": "Alice Creator",
    "email": "alice@example.com",
    "walletAddress": "GB6LGS25BCTVQSIXNCXDTRH5OHKBXFB4CPCNPOCFXCZJVLFAJNL5KHM"
  }' | jq .
```

Expected response (`201 Created`):

```json
{
  "id": "clxyz1234",
  "name": "Alice Creator",
  "email": "alice@example.com",
  "walletAddress": "GB6LGS25BCTVQSIXNCXDTRH5OHKBXFB4CPCNPOCFXCZJVLFAJNL5KHM",
  "apiKey": "mv_abc123...",
  "createdAt": "2026-06-24T13:00:00.000Z"
}
```

> The `apiKey` is returned **once**. Store it — it cannot be retrieved again.

### Look up publisher by wallet address

```bash
curl -s $BASE/publishers/wallet/GB6LGS25BCTVQSIXNCXDTRH5OHKBXFB4CPCNPOCFXCZJVLFAJNL5KHM | jq .
```

### Get own profile (authenticated)

```bash
curl -s $BASE/publishers/me \
  -H "x-api-key: $API_KEY" | jq .
```

### List own resources (authenticated)

```bash
curl -s $BASE/publishers/me/resources \
  -H "x-api-key: $API_KEY" | jq .
```

### Get earnings and analytics (authenticated)

```bash
curl -s $BASE/publishers/me/analytics \
  -H "x-api-key: $API_KEY" | jq .summary
```

### Creator leaderboard (public)

```bash
curl -sS "$BASE/publishers/leaderboard" | jq .
```

Expected response (`200 OK`). The array is ordered by recorded earnings,
highest first. `totalEarned` is a USDC decimal string.

```json
[
  {
    "id": "clxyz1234",
    "name": "Alice Creator",
    "walletAddress": "GB6LGS25BCTVQSIXNCXDTRH5OHKBXFB4CPCNPOCFXCZJVLFAJNL5KHM",
    "joinedAt": "2026-06-24T13:00:00.000Z",
    "totalResources": 1,
    "listedResources": 1,
    "verifiedResources": 1,
    "totalSales": 1,
    "totalEarned": "0.5000"
  }
]
```

---

## Publishing Resources

### Publish a link resource

```bash
curl -s -X POST $BASE/resources \
  -H "Content-Type: application/json" \
  -H "x-api-key: $API_KEY" \
  -d '{
    "title": "My Research Dataset",
    "description": "Curated dataset of 10k annotated examples.",
    "price": "0.50",
    "externalUrl": "https://your-host.example/dataset.zip"
  }' | jq .
```

Expected response (`201 Created`):

```json
{
  "id": "swcn98besxpp6t1u8e77fqz3",
  "title": "My Research Dataset",
  "description": "Curated dataset of 10k annotated examples.",
  "price": "0.50",
  "resourceType": "link",
  "verificationStatus": "pending",
  "listed": false,
  "createdAt": "2026-06-24T13:05:00.000Z",
  "accessUrl": "https://mindvault-hyr3.onrender.com/resources/swcn98besxpp6t1u8e77fqz3"
}
```

Verification runs asynchronously. Poll `/resources/:id/verification` to check status.

### Publish a file resource

```bash
curl -s -X POST $BASE/resources \
  -H "x-api-key: $API_KEY" \
  -F "title=My Trained Model" \
  -F "description=Fine-tuned classifier, 94% accuracy" \
  -F "price=1.00" \
  -F "file=@/path/to/model.zip" | jq .
```

The file is stored in Supabase Storage. Maximum size is controlled by `MAX_FILE_SIZE_MB` (default 50 MB). Buyers receive a file download after payment.

---

## Browsing the Catalog

```bash
curl -s $BASE/resources | jq '[.[] | {id, title, price, accessUrl}]'
```

Expected response (array):

```json
[
  {
    "id": "swcn98besxpp6t1u8e77fqz3",
    "title": "My Research Dataset",
    "price": "0.50",
    "accessUrl": "https://mindvault-hyr3.onrender.com/resources/swcn98besxpp6t1u8e77fqz3"
  }
]
```

### Paginate through the catalog

`GET /resources` returns a JSON array for the current page. Set `limit` (1–100,
default 20) and `offset` (zero-based, default 0). Read the response headers to
know whether to request another page:

- `X-Total-Count`: number of listed resources matching the filters, before
  pagination;
- `X-Limit` and `X-Offset`: the page size and starting position used;
- `X-Next-Offset`: starting position for the next page, present only when more
  matching results remain.

For example, fetch the first two results and inspect the pagination headers:

```bash
curl -sS -D /tmp/mindvault-headers \
  "$BASE/resources?limit=2&offset=0" \
  -o /tmp/mindvault-page.json
cat /tmp/mindvault-headers | grep -iE '^x-(total-count|limit|offset|next-offset):'
jq '[.[] | {id, title, price}]' /tmp/mindvault-page.json
```

Use the returned `X-Next-Offset` value as the next request's `offset`. Keep the
same filters, sort order, and page size while walking the result set:

```bash
NEXT_OFFSET=$(awk 'tolower($1) == "x-next-offset:" { gsub("\\r", "", $2); print $2 }' /tmp/mindvault-headers)
if [ -n "$NEXT_OFFSET" ]; then
  curl -sS -D /tmp/mindvault-headers \
    "$BASE/resources?limit=2&offset=$NEXT_OFFSET" \
    -o /tmp/mindvault-page.json
  jq '[.[] | {id, title, price}]' /tmp/mindvault-page.json
fi
```

To resume after a client restart, persist the last `X-Next-Offset` together with
the query filters and sort order, then send that offset on the next request. If
`X-Next-Offset` is absent, there was no next page at the time of the request.
This is offset pagination, not a snapshot cursor: resources can be listed or
delisted between requests, which can shift offsets and cause duplicates or
skips. Restart from `offset=0` when you need a fresh traversal after catalog
changes. The API does not accept an opaque `cursor` query parameter.

### Searching and filtering

`GET /resources` accepts optional query parameters that narrow the catalog. They can be combined; supported HTTP filters are applied **server-side** before the response is returned. The MCP `mindvault_browse` and `mindvault_search` tools apply `tags` and `listed` client-side after receiving the server results. (The web app's `CatalogSearch` UI and the MCP `mindvault_search` tool send these same server-supported parameters.)

| Parameter            | Type                                               | Effect                                                           |
| -------------------- | -------------------------------------------------- | ---------------------------------------------------------------- |
| `search`             | string                                             | Case-insensitive match against resource **title or description** |
| `minPrice`           | number string (e.g. `0.50`)                        | Only resources priced ≥ `minPrice`                               |
| `maxPrice`           | number string                                      | Only resources priced ≤ `maxPrice`                               |
| `verificationStatus` | `verified` \| `pending` \| `rejected`              | Filter by verification status                                    |
| `resourceType`       | `file` \| `link`                                   | Filter by resource type                                          |
| `owner`              | string                                             | Case-insensitive match against publisher name or wallet          |
| `sort`               | `newest` \| `price_asc` \| `price_desc` \| `title` | Sort order (default `newest`)                                    |
| `limit`              | integer 1–100                                      | Page size (default 20)                                           |
| `offset`             | integer ≥ 0                                        | Pagination offset                                                |

The MCP `mindvault_browse` and `mindvault_search` tools forward these same parameters (MCP `query` maps to `search`). They also accept `tags` and `listed`, which are applied client-side for parity with catalog/meta and on-chain fields (the public HTTP schema rejects unknown query params).

Price bounds are compared numerically, so equivalent decimal strings such as `"0.50"` and `"0.5"` match the same USDC prices. MCP tag matching is case-insensitive and requires every requested tag. Because the public catalog contains listed resources only, `listed=true` preserves the public result set and `listed=false` returns no public catalog matches.

```bash
# Verified links priced between 0.10 and 1.00 USDC that mention "dataset"
curl -sS -D /tmp/mindvault-headers \
  "$BASE/resources?search=dataset&verificationStatus=verified&resourceType=link&minPrice=0.10&maxPrice=1.00&sort=newest&limit=20&offset=0" \
  | jq '[.[] | {id, title, price, resourceType, verificationStatus}]'
```

Notes and current limitations:

- `minPrice` and `maxPrice` must be non-negative numbers and `minPrice` cannot exceed `maxPrice` (otherwise the request is rejected with `400`).
- Unknown query parameters are rejected (the schema is strict).
- Filtering runs **in memory over the listed set** on each request — there is no full-text/database search index yet, so this is appropriate at the current catalog scale rather than a scalable search backend.
- The web search box is labelled "Search by title…", but the server also matches the description.

The HTTP query contract is defined by
[`catalogQuerySchema`](../server/src/schemas/requests.ts) and the route's
response headers by [`GET /resources`](../server/src/routes/resources.ts).
Pagination behavior is covered in
[`resources.catalog.test.ts`](../server/src/routes/resources.catalog.test.ts).

---

## Resource Preview

### Get resource metadata (public, no payment)

```bash
curl -s $BASE/resources/$RESOURCE_ID/meta | jq .
```

Expected response:

```json
{
  "id": "swcn98besxpp6t1u8e77fqz3",
  "title": "My Research Dataset",
  "description": "Curated dataset of 10k annotated examples.",
  "price": "0.50",
  "resourceType": "link",
  "verificationStatus": "verified",
  "listed": true,
  "accessUrl": "https://mindvault-hyr3.onrender.com/resources/swcn98besxpp6t1u8e77fqz3"
}
```

---

## Checking Verification Status

```bash
curl -s $BASE/resources/$RESOURCE_ID/verification | jq .
```

Expected response:

```json
{
  "id": "swcn98besxpp6t1u8e77fqz3",
  "verificationStatus": "verified",
  "verificationId": "ver_abc123",
  "isOriginal": true,
  "confidence": 0.95,
  "flags": []
}
```

`verificationStatus` is one of `pending`, `verified`, or `rejected`. A rejected resource is not listed in the catalog.

---

## Accessing a Paywalled Resource

### Inspect the 402 response

```bash
curl -i $BASE/resources/$RESOURCE_ID
```

Expected response:

```
HTTP/1.1 402 Payment Required
PAYMENT-REQUIRED: eyJ4NDAyVmVyc2lvbiI6IjEiLCJzY2hlbWUiOiJleGFjdCIsIm5ldHdvcmsiOiJzdGVsbGFyOnRlc3RuZXQiLCJwYXlUbyI6IkdC...
Content-Type: application/json

{"error":"Payment required","amount":"0.50","currency":"USDC","network":"stellar:testnet"}
```

The `PAYMENT-REQUIRED` header is a base64-encoded JSON object containing:

```json
{
  "x402Version": "1",
  "scheme": "exact",
  "network": "stellar:testnet",
  "payTo": "GB6LGS25BCTVQSIXNCXDTRH5OHKBXFB4CPCNPOCFXCZJVLFAJNL5KHM",
  "asset": "CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA",
  "price": "5000000"
}
```

### Decode the payment details

```bash
curl -si $BASE/resources/$RESOURCE_ID \
  | grep PAYMENT-REQUIRED \
  | awk '{print $2}' \
  | base64 -d | jq .
```

### Pay and access (x402 client required)

Human browsers with Freighter/xBull handle payment automatically via the web app. For programmatic access, use an x402-aware client:

```ts
import { wrapFetchWithPayment, x402Client } from "@x402/fetch";
import { createEd25519Signer } from "@x402/stellar";
import { ExactStellarScheme } from "@x402/stellar/exact/client";

const signer = createEd25519Signer(SECRET_KEY, "stellar:testnet");
const scheme = new ExactStellarScheme(signer);
const client = new x402Client().register("stellar:testnet", scheme);
const paidFetch = wrapFetchWithPayment(fetch, client);

const res = await paidFetch(
  "https://mindvault-hyr3.onrender.com/resources/swcn98besxpp6t1u8e77fqz3",
);
const data = await res.json();
// { url: "https://...", receipt: { paymentId, amount, currency, paidTo, paidAt } }
```

---

## Agent Status

```bash
curl -s $BASE/agent/status | jq '{agent: .agent, stats: .stats}'
```

Expected response:

```json
{
  "agent": {
    "name": "MindVault Verification Agent",
    "walletAddress": "GB6LGS25BCTVQSIXNCXDTRH5OHKBXFB4CPCNPOCFXCZJVLFAJNL5KHM",
    "network": "stellar:testnet",
    "endpoint": "https://mindvault-hyr3.onrender.com/verify-content",
    "pricePerVerification": "0.10",
    "currency": "USDC",
    "status": "active"
  },
  "stats": {
    "totalVerifications": 7,
    "verified": 2,
    "rejected": 5,
    "totalEarned": "0.7000",
    "avgConfidence": "0.82"
  }
}
```

---

## Delist a Resource

```bash
curl -s -X DELETE $BASE/resources/$RESOURCE_ID \
  -H "x-api-key: $API_KEY" | jq .
```

Expected response:

```json
{ "message": "Resource delisted", "id": "swcn98besxpp6t1u8e77fqz3" }
```

## Payment Receipts and Buyer History

Both lookups are public. Use the `receipt.paymentId` from a paid link response
or the `X-Payment-Id` header from a paid file download. The receipt ID is the
server's payment record ID.

### Look up a receipt

```bash
PAYMENT_ID='<payment-id>'
curl -sS "$BASE/payments/$PAYMENT_ID/receipt" | jq .
```

Expected response (`200 OK`). An unknown ID returns
`404 {"error":"Receipt not found"}`.

```json
{
  "id": "clpayment123",
  "resourceId": "swcn98besxpp6t1u8e77fqz3",
  "amount": "0.5000000",
  "payerAddress": "GBUYER...",
  "recipientAddress": "GB6LGS25BCTVQSIXNCXDTRH5OHKBXFB4CPCNPOCFXCZJVLFAJNL5KHM",
  "paidAt": "2026-06-24T13:10:00.000Z"
}
```

### List payments for a buyer

```bash
BUYER_ADDRESS='<buyer-stellar-address>'
curl -sS "$BASE/buyers/$BUYER_ADDRESS/payments" | jq .
```

Expected response (`200 OK`). Each entry has the same fields as the receipt
lookup. The newest payment appears first. An address without matching records
returns `[]`.

```json
[
  {
    "id": "clpayment123",
    "resourceId": "swcn98besxpp6t1u8e77fqz3",
    "amount": "0.5000000",
    "payerAddress": "GBUYER...",
    "recipientAddress": "GB6LGS25BCTVQSIXNCXDTRH5OHKBXFB4CPCNPOCFXCZJVLFAJNL5KHM",
    "paidAt": "2026-06-24T13:10:00.000Z"
  }
]
```

## On-chain Registry Status

```bash
curl -sS "$BASE/registry/status" | jq .
```

Expected response (`200 OK`, cached for 30 seconds). The count comes from
the registry contract and can differ from the number of listed API resources.

```json
{
  "contractId": "CREGISTRY...",
  "network": "testnet",
  "resourceCount": 42
}
```

If the registry lookup fails, the server returns `503`.

```json
{
  "error": "registry_unavailable",
  "message": "Unable to fetch registry status. Please try again later."
}
```

## Verification and Thumbnails

Request a payment challenge for the originality check. Retry the same body with
an x402 client. Include the resource ID to save the result and update the
resource's verification and listing state.

```bash
curl -si "$BASE/verify-content" \
  -H 'Content-Type: application/json' \
  --data "$(jq -nc --arg id "$RESOURCE_ID" '{content:"Original text to check",resourceId:$id}')"
```

Download the generated thumbnail for an image resource. A missing thumbnail
returns `404`.

```bash
curl -fsS "$BASE/resources/$RESOURCE_ID/thumbnail" -o thumbnail.jpg
```

## Registry Mutations

Use your own testnet resource and publisher API key. If the deployment enforces
[request signatures](request-signature.md), sign each mutation's exact request
body and add the signature headers. For submit calls, use transaction XDR signed
by the creator wallet for the deployment's network.

The current `GET /resources/:id/register/prepare` handler **delists** the resource
and returns `{"id":"...","listed":false}` instead of unsigned XDR. Only call this
example on a disposable resource. See the
[registration design](creator-signed-registration-flow.md) for the intended flow.

```bash
curl -sS "$BASE/resources/$RESOURCE_ID/register/prepare" -H "x-api-key: $API_KEY"
```

Submit an already prepared and signed registration transaction for a verified
resource. Set `SIGNED_XDR` to the signed transaction for each submit call below.

```bash
curl -sS "$BASE/resources/$RESOURCE_ID/register" \
  -H "x-api-key: $API_KEY" -H 'Content-Type: application/json' \
  --data "$(jq -nc --arg xdr "$SIGNED_XDR" '{signedXdr:$xdr}')"
```

Prepare and submit a price update. The prepare response is intended to contain
`unsignedXdr` and `networkPassphrase`. The current handler reads `newPrice` after
validating a body with `price`, so preparation may fail on this revision.

```bash
curl -sS "$BASE/resources/$RESOURCE_ID/price/prepare" \
  -H "x-api-key: $API_KEY" -H 'Content-Type: application/json' \
  --data '{"price":"0.75"}'

# Set SIGNED_XDR to the signed price transaction before submitting.
curl -sS "$BASE/resources/$RESOURCE_ID/price" \
  -H "x-api-key: $API_KEY" -H 'Content-Type: application/json' \
  --data "$(jq -nc --arg xdr "$SIGNED_XDR" '{signedXdr:$xdr,price:"0.75"}')"
```

Prepare an ownership transfer, sign the returned transaction, and submit it
with the same destination address.

```bash
NEW_CREATOR='<new-creator-stellar-address>'
curl -sS "$BASE/resources/$RESOURCE_ID/ownership/prepare" \
  -H "x-api-key: $API_KEY" -H 'Content-Type: application/json' \
  --data "$(jq -nc --arg creator "$NEW_CREATOR" '{newCreator:$creator}')"

# Set SIGNED_XDR to the signed ownership transaction before submitting.
curl -sS "$BASE/resources/$RESOURCE_ID/ownership" \
  -H "x-api-key: $API_KEY" -H 'Content-Type: application/json' \
  --data "$(jq -nc --arg xdr "$SIGNED_XDR" --arg creator "$NEW_CREATOR" '{signedXdr:$xdr,newCreator:$creator}')"
```

## Operations and API Discovery

```bash
curl -si "$BASE/health/ready"
curl -sS "$BASE/openapi.json" | jq .
curl -fsS "$BASE/docs" -o mindvault-swagger.html
curl -sS "$BASE/metrics" -H "Authorization: Bearer $METRICS_TOKEN"
```

Readiness checks the database and Soroban RPC and returns `503` when the
service is unready. The OpenAPI endpoint returns JSON and `/docs` serves Swagger
UI HTML. The metrics endpoint returns Prometheus text when the server has a
metrics token configured and the request supplies that token.
