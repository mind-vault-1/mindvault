import { describe, it, expect } from "vitest";
import { Writable } from "node:stream";
import { createLogger, REDACTED_VALUE, redactSecretStrings } from "./logger.js";

// Synthetic 56-character Stellar StrKey values (not real keys)
const FAKE_SECRET_SEED = `S${"A".repeat(55)}`;
const FAKE_PUBLIC_KEY = `G${"B".repeat(55)}`;
const FAKE_API_KEY = `mv_${"a1b2c3d4".repeat(8)}`;

function createCaptureLogger() {
  const lines: string[] = [];
  const stream = new Writable({
    write(chunk, _enc, cb) {
      lines.push(chunk.toString("utf8"));
      cb();
    },
  });
  return { logger: createLogger(stream), lines };
}

describe("structured log redaction (#1402)", () => {
  it("masks Stellar secret seeds inside log messages, nested objects, and Error stacks", () => {
    const { logger, lines } = createCaptureLogger();

    logger.info(
      {
        wallet: FAKE_PUBLIC_KEY,
        nested: { seed: FAKE_SECRET_SEED, note: `signed using ${FAKE_SECRET_SEED}` },
        err: new Error(`signing failed for ${FAKE_SECRET_SEED}`),
      },
      `attempted sign with ${FAKE_SECRET_SEED}`,
    );

    expect(lines).toHaveLength(1);
    const output = lines[0];
    expect(output).not.toContain(FAKE_SECRET_SEED);
    expect(output).toContain(REDACTED_VALUE);
    // Public Stellar G... addresses are preserved
    expect(output).toContain(FAKE_PUBLIC_KEY);
  });

  it("redacts Authorization headers, x-api-key headers, and API keys", () => {
    const { logger, lines } = createCaptureLogger();

    logger.warn(
      {
        req: {
          headers: {
            authorization: "Bearer super-secret-jwt-token",
            "x-api-key": FAKE_API_KEY,
            "content-type": "application/json",
          },
        },
        AGENT_SECRET_KEY: FAKE_SECRET_SEED,
      },
      `request auth failed for Bearer another-secret-token and ${FAKE_API_KEY}`,
    );

    expect(lines).toHaveLength(1);
    const output = lines[0];
    expect(output).not.toContain("super-secret-jwt-token");
    expect(output).not.toContain("another-secret-token");
    expect(output).not.toContain(FAKE_API_KEY);
    expect(output).not.toContain(FAKE_SECRET_SEED);
    expect(output).toContain("application/json");
  });

  it("handles circular references safely without throwing", () => {
    const { logger, lines } = createCaptureLogger();
    const obj: Record<string, unknown> = { secretValue: FAKE_SECRET_SEED };
    obj.self = obj;

    logger.info(obj, "circular log");

    expect(lines).toHaveLength(1);
    expect(lines[0]).not.toContain(FAKE_SECRET_SEED);
    expect(lines[0]).toContain("[Circular]");
  });

  it("redactSecretStrings masks seeds and bearer tokens while preserving non-secrets", () => {
    expect(redactSecretStrings(`key=${FAKE_SECRET_SEED} pub=${FAKE_PUBLIC_KEY}`)).toBe(
      `key=${REDACTED_VALUE} pub=${FAKE_PUBLIC_KEY}`,
    );
    expect(redactSecretStrings("Authorization: Bearer tok_12345")).toBe(
      `Authorization: Bearer ${REDACTED_VALUE}`,
    );
  });
});
