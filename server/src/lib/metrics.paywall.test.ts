import { describe, it, expect, beforeEach } from "vitest";
import {
  incPaywall402,
  paywall402Counter,
  metricsRegistry,
  PAYWALL_COUNTER_MAX_LABELS,
  __resetPaywallCounterState,
} from "./metrics.js";

// prom-client counters accumulate across the process lifetime, so reset the
// internal tracking Set and the counter itself between each test.
async function resetCounter() {
  __resetPaywallCounterState();
  // Reset the prom-client counter by removing and re-registering. The simplest
  // approach is to reset the registry value directly via the internal API, but
  // prom-client exposes reset() on Counter.
  paywall402Counter.reset();
}

describe("incPaywall402", () => {
  beforeEach(async () => {
    await resetCounter();
  });

  it("increments the counter for a known resource", async () => {
    incPaywall402("res-1");
    incPaywall402("res-1");

    const output = await metricsRegistry.metrics();
    // The metric line should include the resource_id label and value 2
    expect(output).toMatch(/x402_paywall_hits_total\{resource_id="res-1"\} 2/);
  });

  it("tracks distinct resources under separate labels", async () => {
    incPaywall402("res-a");
    incPaywall402("res-b");
    incPaywall402("res-a");

    const output = await metricsRegistry.metrics();
    expect(output).toMatch(/x402_paywall_hits_total\{resource_id="res-a"\} 2/);
    expect(output).toMatch(/x402_paywall_hits_total\{resource_id="res-b"\} 1/);
  });

  it("buckets new resource IDs under __other__ once the label cap is reached", async () => {
    // Fill up to the cap
    for (let i = 0; i < PAYWALL_COUNTER_MAX_LABELS; i++) {
      incPaywall402(`resource-${i}`);
    }

    // These two new IDs exceed the cap and should land in __other__
    incPaywall402("overflow-1");
    incPaywall402("overflow-2");
    incPaywall402("overflow-1"); // second hit on the same overflow ID

    const output = await metricsRegistry.metrics();
    // __other__ accumulates both overflow hits
    expect(output).toMatch(/x402_paywall_hits_total\{resource_id="__other__"\} 3/);
    // The overflow IDs themselves must not appear as labels
    expect(output).not.toMatch(/resource_id="overflow-1"/);
    expect(output).not.toMatch(/resource_id="overflow-2"/);
  });

  it("re-uses an existing label slot for a resource already seen before the cap", async () => {
    incPaywall402("early");
    // Fill up the remaining slots
    for (let i = 0; i < PAYWALL_COUNTER_MAX_LABELS - 1; i++) {
      incPaywall402(`filler-${i}`);
    }
    // "early" was registered before the cap; hitting it again must NOT go to __other__
    incPaywall402("early");

    const output = await metricsRegistry.metrics();
    expect(output).toMatch(/x402_paywall_hits_total\{resource_id="early"\} 2/);
    expect(output).not.toMatch(/resource_id="__other__"/);
  });
});
