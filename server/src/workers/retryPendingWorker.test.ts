import { describe, it, expect, beforeEach, vi } from "vitest";

let resolveSelect!: (rows: any[]) => void;

vi.mock("../db/client.js", () => ({
  db: {
    select: () => ({
      from: () => ({
        where: () =>
          new Promise<any[]>((resolve) => {
            resolveSelect = resolve;
          }),
      }),
    }),
    update: () => ({
      set: () => ({
        where: () => Promise.resolve(),
      }),
    }),
  },
}));

vi.mock("../services/registryClient.js", () => ({
  NETWORK_PASSPHRASE: "Test SDF Network ; September 2015",
  registryClient: {},
  registryKeypair: { publicKey: () => "GTEST" },
  resourceExists: vi.fn().mockResolvedValue(true),
}));

import { startRetryPendingWorker, stopRetryPendingWorker } from "./retryPendingWorker.js";

describe("retryPendingWorker graceful stop (#1390)", () => {
  beforeEach(async () => {
    await stopRetryPendingWorker();
  });

  it("waits for an in-flight tick to settle before resolving stopRetryPendingWorker", async () => {
    startRetryPendingWorker();

    let stopped = false;
    const stopPromise = stopRetryPendingWorker().then(() => {
      stopped = true;
    });

    await new Promise((r) => setTimeout(r, 15));
    expect(stopped).toBe(false);

    // Complete the in-flight DB query; tick exits cleanly and stop resolves.
    resolveSelect([]);
    await stopPromise;
    expect(stopped).toBe(true);
  });
});
