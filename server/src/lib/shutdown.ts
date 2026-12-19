export interface ShutdownLogger {
  info: (obj: Record<string, unknown>, msg: string) => void;
  warn: (obj: Record<string, unknown>, msg: string) => void;
  error: (obj: Record<string, unknown>, msg: string) => void;
}

export interface GracefulShutdownDeps {
  server: { close: (cb?: (err?: Error) => void) => unknown };
  stopWorkers: Array<() => void | Promise<void>>;
  beginShutdown: () => void;
  whenDrained: () => Promise<void>;
  inFlightCount: () => number;
  closeResources: () => Promise<void>;
  timeoutMs: number;
  logger: ShutdownLogger;
  exit: (code: number) => void;
}

/**
 * Coordinates graceful server and background-worker shutdown on SIGTERM/SIGINT:
 * 1. Marks the process as shutting down so readiness checks fail fast.
 * 2. Stops accepting new HTTP connections.
 * 3. Signals all background workers to stop and waits for both active worker
 *    cycles and in-flight HTTP requests to drain, bounded by `timeoutMs`.
 * 4. Closes shared resources (rate-limit store, DB pool) and exits with 0 on
 *    clean drain or 1 if forced by timeout or a cleanup error.
 */
export function createGracefulShutdown(
  deps: GracefulShutdownDeps,
): (signal: string) => Promise<void> {
  let activeShutdown: Promise<void> | null = null;

  return (signal: string): Promise<void> => {
    if (activeShutdown) return activeShutdown;

    activeShutdown = (async () => {
      // Stop passing readiness checks so load balancers drain us before we close.
      deps.beginShutdown();
      deps.logger.info(
        { event: "shutdown_start", signal, inFlight: deps.inFlightCount() },
        "graceful shutdown started",
      );

      // Stop accepting new connections; existing ones keep being served.
      deps.server.close();

      // Stop all background workers and wait for active cycles + in-flight HTTP requests.
      const workersDrain = Promise.all(
        deps.stopWorkers.map(async (stop) => {
          try {
            await stop();
          } catch (err) {
            deps.logger.error({ event: "worker_stop_error", err }, "error stopping worker");
          }
        }),
      );

      let timedOut = false;
      let drainTimer: ReturnType<typeof setTimeout> | undefined;
      const deadline = new Promise<void>((resolve) => {
        drainTimer = setTimeout(() => {
          timedOut = true;
          resolve();
        }, deps.timeoutMs);
      });

      const drainAll = Promise.all([deps.whenDrained(), workersDrain]).then(() => undefined);
      await Promise.race([drainAll, deadline]);
      if (drainTimer !== undefined) {
        clearTimeout(drainTimer);
      }

      if (timedOut) {
        deps.logger.warn(
          { event: "shutdown_drain_timeout", inFlight: deps.inFlightCount() },
          "drain timed out with work still in flight; forcing close",
        );
      }

      try {
        await deps.closeResources();
        deps.logger.info(
          { event: "shutdown_complete", signal, forced: timedOut },
          "graceful shutdown complete",
        );
        deps.exit(timedOut ? 1 : 0);
      } catch (err) {
        deps.logger.error({ event: "shutdown_error", err }, "error closing resources");
        deps.exit(1);
      }
    })();

    return activeShutdown;
  };
}
