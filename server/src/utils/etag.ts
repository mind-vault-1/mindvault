import { createHash } from "node:crypto";

/**
 * Computes a deterministic RFC 9110 weak ETag (`W/"<sha256>"`) from a serialized
 * response body.
 */
export function computeWeakEtag(body: string | Buffer): string {
  const digest = createHash("sha256").update(body).digest("hex");
  return `W/"${digest}"`;
}

function stripWeakPrefix(tag: string): string {
  const trimmed = tag.trim();
  return trimmed.startsWith("W/") ? trimmed.slice(2) : trimmed;
}

/**
 * Evaluates an HTTP `If-None-Match` header against a current ETag using RFC 9110
 * weak comparison (§8.8.3.2 / §13.1.2). Supports `*` and comma-separated lists.
 */
export function matchesIfNoneMatch(ifNoneMatch: string | undefined, currentEtag: string): boolean {
  if (!ifNoneMatch) return false;

  const trimmed = ifNoneMatch.trim();
  if (!trimmed) return false;
  if (trimmed === "*") return true;

  const normalizedCurrent = stripWeakPrefix(currentEtag);

  // Split on commas outside quoted strings.
  const candidates: string[] = [];
  let inQuotes = false;
  let start = 0;
  for (let i = 0; i < trimmed.length; i++) {
    const ch = trimmed[i];
    if (ch === '"' && trimmed[i - 1] !== "\\") {
      inQuotes = !inQuotes;
    } else if (ch === "," && !inQuotes) {
      candidates.push(trimmed.slice(start, i));
      start = i + 1;
    }
  }
  candidates.push(trimmed.slice(start));

  return candidates.some((candidate) => stripWeakPrefix(candidate) === normalizedCurrent);
}
