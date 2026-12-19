import { AsyncLocalStorage } from "node:async_hooks";
import pino, { type DestinationStream, type Logger } from "pino";
import { trace } from "@opentelemetry/api";

export const REDACTED_VALUE = "[REDACTED]";

// Stellar StrKey secret seeds start with 'S' followed by 55 base32 chars (A-Z, 2-7).
const STELLAR_SECRET_RE = /\bS[A-Z2-7]{55}\b/g;
// MindVault publisher API keys (mv_<hex>) and webhook secrets (whsec_<hex>).
const API_KEY_RE = /\b(?:mv|whsec)_[0-9a-f]{16,}\b/gi;
// Bearer tokens in Authorization strings.
const BEARER_RE = /\bBearer\s+[A-Za-z0-9\-._~+/]+=*/gi;

const SENSITIVE_KEY_RE =
  /^(?:authorization|x-api-key|x-signature|cookie|set-cookie|apikey|api_key|secret|secretkey|secret_key|webhooksecret|webhook_secret|password|token|privatekey|private_key|agent_secret_key|registry_secret_key)$/i;

export const LOG_REDACT_PATHS = [
  "req.headers.authorization",
  'req.headers["x-api-key"]',
  'req.headers["x-signature"]',
  "req.headers.cookie",
  "headers.authorization",
  'headers["x-api-key"]',
  'headers["x-signature"]',
  "headers.cookie",
  "*.authorization",
  '*.["x-api-key"]',
  "*.apiKey",
  "*.api_key",
  "*.secret",
  "*.secretKey",
  "*.secret_key",
  "*.webhookSecret",
  "*.AGENT_SECRET_KEY",
  "*.REGISTRY_SECRET_KEY",
  "authorization",
  "apiKey",
  "api_key",
  "secret",
  "secretKey",
  "secret_key",
  "webhookSecret",
  "AGENT_SECRET_KEY",
  "REGISTRY_SECRET_KEY",
];

/** Replaces Stellar secret seeds, API keys, and Bearer tokens inside a string. */
export function redactSecretStrings(input: string): string {
  return input
    .replace(STELLAR_SECRET_RE, REDACTED_VALUE)
    .replace(API_KEY_RE, REDACTED_VALUE)
    .replace(BEARER_RE, `Bearer ${REDACTED_VALUE}`);
}

/** Recursively scrubs secrets from log arguments (strings, objects, arrays, Errors). */
export function redactLogValue(value: unknown, seen = new WeakSet<object>()): unknown {
  if (typeof value === "string") {
    return redactSecretStrings(value);
  }
  if (value === null || typeof value !== "object") {
    return value;
  }
  if (seen.has(value)) {
    return "[Circular]";
  }
  seen.add(value);

  if (value instanceof Error) {
    const cloned = new Error(redactSecretStrings(value.message));
    cloned.name = value.name;
    if (value.stack) {
      cloned.stack = redactSecretStrings(value.stack);
    }
    return cloned;
  }

  if (Array.isArray(value)) {
    return value.map((item) => redactLogValue(item, seen));
  }

  const result: Record<string, unknown> = {};
  for (const [key, val] of Object.entries(value as Record<string, unknown>)) {
    if (SENSITIVE_KEY_RE.test(key)) {
      result[key] = REDACTED_VALUE;
    } else {
      result[key] = redactLogValue(val, seen);
    }
  }
  return result;
}

export function createLogger(destination?: DestinationStream): Logger {
  const options: pino.LoggerOptions = {
    level: process.env.LOG_LEVEL ?? "info",
    redact: {
      paths: LOG_REDACT_PATHS,
      censor: REDACTED_VALUE,
    },
    hooks: {
      logMethod(inputArgs, method) {
        const sanitized = inputArgs.map((arg) => redactLogValue(arg));
        return method.apply(this, sanitized as Parameters<typeof method>);
      },
    },
    // Stamps the active OTel trace id onto every log line (#307) so logs and
    // traces can be correlated. A no-op object when tracing isn't enabled —
    // getActiveSpan() returns undefined and traceId is simply omitted.
    mixin() {
      const traceId = trace.getActiveSpan()?.spanContext().traceId;
      return traceId ? { traceId } : {};
    },
  };

  return destination ? pino(options, destination) : pino(options);
}

export const rootLogger: Logger = createLogger();

type RequestContext = {
  requestId: string;
  log: Logger;
};

const requestContext = new AsyncLocalStorage<RequestContext>();

/** Request-scoped logger when inside request middleware; otherwise the root logger. */
export function getLogger(): Logger {
  return requestContext.getStore()?.log ?? rootLogger;
}

export function getRequestId(): string | undefined {
  return requestContext.getStore()?.requestId;
}

export function runWithRequestContext<T>(requestId: string, fn: () => T): T {
  const log = rootLogger.child({ requestId });
  return requestContext.run({ requestId, log }, fn);
}
