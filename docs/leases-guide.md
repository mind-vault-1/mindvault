# Time-Limited Access Leases

> **Status: proposed, not available in the current application.** The lease
> purchase endpoint, web flow, and `mindvault_buy_lease` MCP tool have not been
> implemented. The steps and tool call below describe the design and are not
> currently executable. See the [lease design ADR](adr-time-limited-access-leases.md)
> for the proposal and trade-offs.

## What a lease would do

A lease would let a buyer pay once for access to one resource until an expiry
time, instead of paying for every request. It would be additive to the existing
per-request x402 flow: without an active lease, a resource would continue to use
its regular paywall. A lease would not renew automatically, and the proposed
design lets creators or the platform revoke it.

The proposal recommends an off-chain lease record and opaque lease token. USDC
would still settle directly from buyer to creator through the existing x402
`exact` scheme; MindVault would not custody the payment.

## Tiers and price calculation

The proposal uses duration tiers such as **1 hour**, **24 hours**, and **7
days**. Exact tier availability and multipliers have not been set; they are
intended to be configurable by the creator or platform policy.

The proposed calculation is:

```text
lease price = resource base price × duration multiplier
```

For illustration only, if a resource costs **0.50 USDC** per request and a
future 24-hour tier used a **3×** multiplier, that lease would cost **1.50
USDC**. This multiplier is hypothetical, not a published rate. The resource's
base price is read from the on-chain `vault-registry`, as in the current
paywall.

## Intended web purchase flow

Once implemented, the expected flow is:

1. Open a resource and choose an available lease duration.
2. Review the quoted amount, calculated from the resource's base price and the
   selected tier's multiplier.
3. Approve the x402 USDC payment in the connected wallet.
4. After settlement, receive confirmation and use the lease for repeat reads
   until its expiry. Access would require the proposed lease token; an expired
   or revoked lease would no longer bypass the regular paywall.

The current web app does not offer these controls or issue lease tokens.

## Intended MCP example

The planned tool name is `mindvault_buy_lease`. Its argument schema and response
are not finalized, and the tool is not currently registered by the MindVault
MCP server. A conceptual call might look like this:

```json
{
  "tool": "mindvault_buy_lease",
  "arguments": {
    "resourceId": "resource-id",
    "duration": "24h"
  }
}
```

After implementation, the agent would review the quote and approve the x402
payment with its configured wallet. Do not treat this example as a callable MCP
tool yet; use the existing per-request access flow until lease support ships.

## Current purchase option

Today, access is purchased per request: a client requests a resource, receives
an HTTP 402 payment challenge, authorizes the stated USDC amount, and retries
with the payment proof. See the [local setup guide](local-setup.md) and
[x402 sequence diagram](x402-sequence-diagram.md) for the implemented flow.
