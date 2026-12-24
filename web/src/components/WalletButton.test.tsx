import { describe, it, expect } from "vitest";
import { shortAddress } from "./WalletButton.js";

describe("shortAddress", () => {
  it("truncates a standard Stellar address", () => {
    const addr = "GABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
    expect(shortAddress(addr)).toBe("GABC…4567");
  });

  it("returns short input unchanged (12 chars or fewer)", () => {
    expect(shortAddress("")).toBe("");
    expect(shortAddress("GABC")).toBe("GABC");
    expect(shortAddress("123456789012")).toBe("123456789012");
  });

  it("truncates input longer than 12 chars", () => {
    expect(shortAddress("1234567890123")).toBe("1234…0123");
  });
});
