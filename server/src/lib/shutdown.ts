/**
 * Graceful shutdown for the MindVault server (issue #1390).
 *
 * Extracted from index.ts into its own module so the shutdown sequence can be
 * unit-tested without booting a real HTTP server or touching a real database.
 *
 * The sequence on SIGTERM / SIGINT:
 *   1. Stop background workers (eventListener, retryPendingWorker, pool metrics).
 *   2. Flip the lifecycle into shutting-down mode (stops new readiness checks).
 *   3. Close the HTTP server so no new connections are accepted.
 *   4. Wait for in-flight requests to drain, bounded by GRACEFUL_SHUTDOWN_TIMEOUT_MS.
 *   5. If the deadline fires first, log a warning and continue with a forced exit.
 *   6. Close auxiliary resources (rate-limit store, DB pool) then call process.exit().
 */

import type { Server } from "node:http";
import { rootLogger } from "./logger.js";

export interface ShutdownDeps {
  /** Stop the retry-pending background worker. */
  stopRetryPendingWorker: () => void;
  /** Stop the Soroban event-listener background worker. */
  stopEventListener: () => void;
  /** Stop the DB pool metrics poller. */
  stopPoolMetrics: () => void;
  /** Flip the process lifecycle into shutting-down mode (idempotent). */
  beginShutdown: () => void;
  /** Current number of in-flight HTTP requests. */
  inFlightCount: () => number;
  /** Promise that resolves once all in-flight requests finish. */
  whenDrained: () => Promise<void>;
  /** The HTTP server whose `.close()` stops accepting new connections. */
  server: Pick<Server, "close">;
  /** Gracefully close the rate-limit store (Redis or in-memory). */
  closeRateLimitStore: () => Promise<void>;
  /** End the Postgres connection pool. */
  endPgClient: (opts: { timeout: number }) => Promise<void>;
  /** Maximum milliseconds to wait for in-flight requests to drain. */
  gracefulShutdownTimeoutMs: number;
  /** Calls process.exit() — injected so tests can spy without exiting. */
  exit: (code: number) => never;
}

/**
 * Run the full graceful-shutdown sequence. Returns once exit() has been called.
 * Idempotent: a second concurrent call returns immediately.
 */
export async function runGracefulShutdown(
  signal: string,
  deps: ShutdownDeps,
  shuttingDownRef: { value: boolean },
): Promise<void> {
  if (shuttingDownRef.value) return;
  shuttingDownRef.value = true;

  deps.stopRetryPendingWorker();
  deps.stopEventListener();
  deps.stopPoolMetrics();

  // Flip readiness so load-balancers drain before we stop accepting.
  deps.beginShutdown();
  rootLogger.info(
    { event: "shutdown_start", signal, inFlight: deps.inFlightCount() },
    "graceful shutdown started",
  );

  // Stop accepting new connections; existing ones keep being served.
  deps.server.close();

  // Wait for in-flight requests to drain, bounded by the grace period.
  let timedOut = false;
  let drainTimer: ReturnType<typeof setTimeout>;
  const deadline = new Promise<void>((resolve) => {
    drainTimer = setTimeout(() => {
      timedOut = true;
      resolve();
    }, deps.gracefulShutdownTimeoutMs);
  });

  await Promise.race([deps.whenDrained(), deadline]);
  clearTimeout(drainTimer!);

  if (timedOut && deps.inFlightCount() > 0) {
    rootLogger.warn(
      { event: "shutdown_drain_timeout", inFlight: deps.inFlightCount() },
      "drain timed out with requests still in flight; forcing close",
    );
  }

  try {
    await deps.closeRateLimitStore();
    await deps.endPgClient({ timeout: 5 });
    const forced = timedOut && deps.inFlightCount() > 0;
    rootLogger.info({ event: "shutdown_complete", signal, forced }, "graceful shutdown complete");
    deps.exit(forced ? 1 : 0);
  } catch (err) {
    rootLogger.error({ event: "shutdown_error", err }, "error closing database pool");
    deps.exit(1);
  }
}
