import { describe, it, expect, vi, beforeEach } from "vitest";
import { runGracefulShutdown, type ShutdownDeps } from "./shutdown.js";

vi.mock("./logger.js", () => ({
  rootLogger: {
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
  },
}));

function makeDeps(overrides: Partial<ShutdownDeps> = {}): ShutdownDeps & {
  exit: ReturnType<typeof vi.fn>;
} {
  const exit = vi.fn(() => {
    throw new Error("process.exit"); // prevent test from continuing after exit
  }) as unknown as (code: number) => never;

  return {
    stopRetryPendingWorker: vi.fn(),
    stopEventListener: vi.fn(),
    stopPoolMetrics: vi.fn(),
    beginShutdown: vi.fn(),
    inFlightCount: vi.fn().mockReturnValue(0),
    whenDrained: vi.fn().mockResolvedValue(undefined),
    server: { close: vi.fn() },
    closeRateLimitStore: vi.fn().mockResolvedValue(undefined),
    endPgClient: vi.fn().mockResolvedValue(undefined),
    gracefulShutdownTimeoutMs: 5000,
    exit,
    ...overrides,
  };
}

async function runAndCatch(
  signal: string,
  deps: ShutdownDeps,
  ref = { value: false },
): Promise<void> {
  try {
    await runGracefulShutdown(signal, deps, ref);
  } catch (err: any) {
    if (err.message !== "process.exit") throw err;
  }
}

describe("runGracefulShutdown", () => {
  it("stops all workers before closing the server", async () => {
    const callOrder: string[] = [];
    const deps = makeDeps({
      stopRetryPendingWorker: vi.fn(() => void callOrder.push("retryWorker")),
      stopEventListener: vi.fn(() => void callOrder.push("eventListener")),
      stopPoolMetrics: vi.fn(() => void callOrder.push("poolMetrics")),
      server: {
        close: vi.fn(() => void callOrder.push("server.close")),
      },
    });

    await runAndCatch("SIGTERM", deps);

    expect(callOrder.indexOf("retryWorker")).toBeLessThan(callOrder.indexOf("server.close"));
    expect(callOrder.indexOf("eventListener")).toBeLessThan(callOrder.indexOf("server.close"));
    expect(callOrder.indexOf("poolMetrics")).toBeLessThan(callOrder.indexOf("server.close"));
  });

  it("calls beginShutdown to stop readiness checks", async () => {
    const deps = makeDeps();
    await runAndCatch("SIGTERM", deps);
    expect(deps.beginShutdown).toHaveBeenCalledOnce();
  });

  it("waits for in-flight requests to drain before closing resources", async () => {
    let drained = false;
    const deps = makeDeps({
      whenDrained: vi.fn().mockImplementation(() => {
        drained = true;
        return Promise.resolve();
      }),
      endPgClient: vi.fn().mockImplementation(async () => {
        expect(drained).toBe(true);
      }),
    });
    await runAndCatch("SIGTERM", deps);
    expect(deps.whenDrained).toHaveBeenCalledOnce();
  });

  it("exits cleanly (code 0) when drain completes within the timeout", async () => {
    const deps = makeDeps({
      inFlightCount: vi.fn().mockReturnValue(0),
      whenDrained: vi.fn().mockResolvedValue(undefined),
    });
    await runAndCatch("SIGTERM", deps);
    expect(deps.exit).toHaveBeenCalledWith(0);
  });

  it("exits with code 1 and logs a warning when the drain timeout fires with requests still in flight", async () => {
    const { rootLogger } = await import("./logger.js");

    // whenDrained never resolves; timeout fires after 1 ms
    const deps = makeDeps({
      gracefulShutdownTimeoutMs: 1,
      inFlightCount: vi.fn().mockReturnValue(3),
      whenDrained: vi.fn().mockReturnValue(new Promise(() => {})), // never resolves
    });

    await runAndCatch("SIGTERM", deps);

    expect(rootLogger.warn).toHaveBeenCalledWith(
      expect.objectContaining({ event: "shutdown_drain_timeout", inFlight: 3 }),
      expect.any(String),
    );
    expect(deps.exit).toHaveBeenCalledWith(1);
  });

  it("is idempotent: a second concurrent call returns without running shutdown again", async () => {
    const deps = makeDeps();
    const ref = { value: false };

    await runAndCatch("SIGTERM", deps, ref);
    // Reset mock call counts
    vi.clearAllMocks();
    deps.exit = vi.fn(() => {
      throw new Error("process.exit");
    }) as unknown as (code: number) => never;
    // Second call should be a no-op
    await runGracefulShutdown("SIGTERM", deps, ref); // should not throw or call anything

    expect(deps.stopRetryPendingWorker).not.toHaveBeenCalled();
    expect(deps.exit).not.toHaveBeenCalled();
  });

  it("calls closeRateLimitStore before endPgClient", async () => {
    const callOrder: string[] = [];
    const deps = makeDeps({
      closeRateLimitStore: vi.fn().mockImplementation(async () => {
        callOrder.push("closeRateLimitStore");
      }),
      endPgClient: vi.fn().mockImplementation(async () => {
        callOrder.push("endPgClient");
      }),
    });
    await runAndCatch("SIGTERM", deps);
    expect(callOrder).toEqual(["closeRateLimitStore", "endPgClient"]);
  });

  it("exits with code 1 and logs an error if resource cleanup throws", async () => {
    const { rootLogger } = await import("./logger.js");

    const deps = makeDeps({
      endPgClient: vi.fn().mockRejectedValue(new Error("DB close failed")),
    });
    await runAndCatch("SIGTERM", deps);

    expect(rootLogger.error).toHaveBeenCalledWith(
      expect.objectContaining({ event: "shutdown_error" }),
      expect.any(String),
    );
    expect(deps.exit).toHaveBeenCalledWith(1);
  });
});
