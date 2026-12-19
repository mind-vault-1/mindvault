import { z } from "zod/v4";

/**
 * Parses the TRUST_PROXY environment variable into an Express `trust proxy`
 * setting: `false` (default, do not trust proxy headers) or a positive integer
 * hop count (e.g. `1` behind a single load balancer / reverse proxy).
 */
export const trustProxySchema = z
  .union([z.boolean(), z.number(), z.string()])
  .optional()
  .transform((val, ctx): boolean | number => {
    if (val === undefined || val === "" || val === false) return false;
    if (val === true) return 1;
    if (typeof val === "number") {
      if (Number.isInteger(val) && val >= 0) return val === 0 ? false : val;
      ctx.addIssue({
        code: "custom",
        message: "TRUST_PROXY must be 'false' or a non-negative integer hop count",
      });
      return z.NEVER;
    }
    const normalized = val.trim().toLowerCase();
    if (normalized === "false" || normalized === "0") return false;
    if (/^\d+$/.test(normalized)) {
      const hops = Number.parseInt(normalized, 10);
      return hops === 0 ? false : hops;
    }
    ctx.addIssue({
      code: "custom",
      message: "TRUST_PROXY must be 'false' or a non-negative integer hop count",
    });
    return z.NEVER;
  });
