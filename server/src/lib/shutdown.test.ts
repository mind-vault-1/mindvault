import { describe, it, expect, beforeEach, vi } from "vitest";
import {
  __resetLifecycle,
  beginShutdown,
  decInFlight,
  incInFlight,
  inFlightCount,
  isAccepting,
  whenDrained,
} from "./lifecycle.js";
import { createGracefulShutdown } from "./shutdown.js";

function createDeferred() {
  let resolve!: () => void;
  const promise = new Promise<void>((r) => {
    resolve = r;
  });
  return { promise, resolve };
}

function makeLogger() {
  return {
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
  };
}

describe("createGracefulShutdown (#1390)", () => {
  beforeEach(() => {
    __resetLifecycle();
  });

  it("stops workers, waits for active worker cycles and in-flight requests, closes resources, and exits 0", async () => {
    const order: string[] = [];
    const worker1 = createDeferred();
    const worker2 = createDeferred();
    const logger = makeLogger();
    const exit = vi.fn();

    // Simulate one in-flight HTTP request tracked by inFlight.ts / lifecycle.ts
    incInFlight();

    const shutdown = createGracefulShutdown({
      server: {
        close: () => {
          order.push("server.close");
        },
      },
      stopWorkers: [
        async () => {
          order.push("worker1.stop.start");
          await worker1.promise;
          order.push("worker1.stop.done");
        },
        async () => {
          order.push("worker2.stop.start");
          await worker2.promise;
          order.push("worker2.stop.done");
        },
      ],
      beginShutdown: () => {
        order.push("beginShutdown");
        beginShutdown();
      },
      whenDrained,
      inFlightCount,
      closeResources: async () => {
        order.push("closeResources");
      },
      timeoutMs: 2_000,
      logger,
      exit,
    });

    const p = shutdown("SIGTERM");
    // Allow microtasks to kick off shutdown and worker stop hooks
    await Promise.resolve();
    expect(isAccepting()).toBe(false);
    expect(order).toContain("beginShutdown");
    expect(order).toContain("server.close");
    expect(order).toContain("worker1.stop.start");
    expect(order).toContain("worker2.stop.start");
    expect(exit).not.toHaveBeenCalled();

    // Finish workers while HTTP request is still in-flight: must not close resources yet
    worker1.resolve();
    worker2.resolve();
    await new Promise((r) => setTimeout(r, 10));
    expect(order).not.toContain("closeResources");
    expect(exit).not.toHaveBeenCalled();

    // Now finish the in-flight HTTP request
    decInFlight();
    await p;

    expect(order[order.length - 1]).toBe("closeResources");
    expect(exit).toHaveBeenCalledWith(0);
    expect(logger.warn).not.toHaveBeenCalled();
  });

  it("forces shutdown with exit code 1 when a background worker hangs past timeoutMs", async () => {
    const logger = makeLogger();
    const exit = vi.fn();
    const closeResources = vi.fn().mockResolvedValue(undefined);
    const hungWorker = createDeferred();

    const shutdown = createGracefulShutdown({
      server: { close: vi.fn() },
      stopWorkers: [() => hungWorker.promise],
      beginShutdown,
      whenDrained,
      inFlightCount,
      closeResources,
      timeoutMs: 25,
      logger,
      exit,
    });

    await shutdown("SIGINT");

    expect(logger.warn).toHaveBeenCalledWith(
      expect.objectContaining({ event: "shutdown_drain_timeout" }),
      expect.any(String),
    );
    expect(closeResources).toHaveBeenCalledTimes(1);
    expect(exit).toHaveBeenCalledWith(1);
  });

  it("forces shutdown with exit code 1 when in-flight HTTP requests hang past timeoutMs", async () => {
    const logger = makeLogger();
    const exit = vi.fn();
    const closeResources = vi.fn().mockResolvedValue(undefined);

    incInFlight();

    const shutdown = createGracefulShutdown({
      server: { close: vi.fn() },
      stopWorkers: [() => Promise.resolve()],
      beginShutdown,
      whenDrained,
      inFlightCount,
      closeResources,
      timeoutMs: 25,
      logger,
      exit,
    });

    await shutdown("SIGTERM");

    expect(logger.warn).toHaveBeenCalledWith(
      expect.objectContaining({ event: "shutdown_drain_timeout", inFlight: 1 }),
      expect.any(String),
    );
    expect(closeResources).toHaveBeenCalledTimes(1);
    expect(exit).toHaveBeenCalledWith(1);
  });

  it("is idempotent when multiple shutdown signals arrive concurrently", async () => {
    const stopWorker = vi.fn().mockResolvedValue(undefined);
    const closeResources = vi.fn().mockResolvedValue(undefined);
    const exit = vi.fn();

    const shutdown = createGracefulShutdown({
      server: { close: vi.fn() },
      stopWorkers: [stopWorker],
      beginShutdown,
      whenDrained,
      inFlightCount,
      closeResources,
      timeoutMs: 1_000,
      logger: makeLogger(),
      exit,
    });

    await Promise.all([shutdown("SIGTERM"), shutdown("SIGINT")]);

    expect(stopWorker).toHaveBeenCalledTimes(1);
    expect(closeResources).toHaveBeenCalledTimes(1);
    expect(exit).toHaveBeenCalledTimes(1);
    expect(exit).toHaveBeenCalledWith(0);
  });

  it("exits with code 1 when closing resources throws", async () => {
    const logger = makeLogger();
    const exit = vi.fn();

    const shutdown = createGracefulShutdown({
      server: { close: vi.fn() },
      stopWorkers: [() => Promise.resolve()],
      beginShutdown,
      whenDrained,
      inFlightCount,
      closeResources: async () => {
        throw new Error("db close failed");
      },
      timeoutMs: 1_000,
      logger,
      exit,
    });

    await shutdown("SIGTERM");

    expect(logger.error).toHaveBeenCalledWith(
      expect.objectContaining({ event: "shutdown_error" }),
      expect.any(String),
    );
    expect(exit).toHaveBeenCalledWith(1);
  });
});
