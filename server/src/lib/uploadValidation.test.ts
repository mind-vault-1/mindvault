import { describe, it, expect } from "vitest";
import {
  detectContentType,
  normalizeMimeType,
  parseAllowedMimeTypes,
  validateUpload,
  readImageDimensions,
  validateThumbnailDimensions,
} from "./uploadValidation.js";

const PDF = Buffer.from([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x37]); // %PDF-1.7
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00]);
const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]);
const GIF = Buffer.from([0x47, 0x49, 0x46, 0x38, 0x39, 0x61]);
const WEBP = Buffer.concat([
  Buffer.from([0x52, 0x49, 0x46, 0x46]),
  Buffer.from([0x00, 0x00, 0x00, 0x00]),
  Buffer.from([0x57, 0x45, 0x42, 0x50]),
]);
const ZIP = Buffer.from([0x50, 0x4b, 0x03, 0x04]);
const TEXT = Buffer.from("just some plain text", "utf8");

describe("normalizeMimeType", () => {
  it("lowercases and strips parameters", () => {
    expect(normalizeMimeType("Application/PDF; charset=binary")).toBe("application/pdf");
  });
  it("maps common aliases", () => {
    expect(normalizeMimeType("image/jpg")).toBe("image/jpeg");
    expect(normalizeMimeType("audio/mp3")).toBe("audio/mpeg");
  });
});

describe("parseAllowedMimeTypes", () => {
  it("parses and normalizes a CSV allowlist", () => {
    const set = parseAllowedMimeTypes("application/pdf, image/jpg ,text/plain");
    expect(set.has("application/pdf")).toBe(true);
    expect(set.has("image/jpeg")).toBe(true); // normalized from image/jpg
    expect(set.has("text/plain")).toBe(true);
  });
});

describe("detectContentType", () => {
  it.each([
    ["pdf", PDF, "application/pdf"],
    ["png", PNG, "image/png"],
    ["jpeg", JPEG, "image/jpeg"],
    ["gif", GIF, "image/gif"],
    ["webp", WEBP, "image/webp"],
    ["zip", ZIP, "application/zip"],
  ])("detects %s by magic bytes", (_name, buf, expected) => {
    expect(detectContentType(buf as Buffer)).toBe(expected);
  });

  it("returns null for plain text / unknown content", () => {
    expect(detectContentType(TEXT)).toBeNull();
    expect(detectContentType(Buffer.alloc(0))).toBeNull();
  });
});

describe("validateUpload", () => {
  const allowed = parseAllowedMimeTypes("application/pdf,image/png,text/plain");

  it("accepts an allow-listed type whose bytes match", () => {
    expect(validateUpload(PDF, "application/pdf", allowed)).toEqual({
      ok: true,
      contentType: "application/pdf",
    });
  });

  it("accepts text by declaration (no magic bytes)", () => {
    expect(validateUpload(TEXT, "text/plain", allowed)).toEqual({
      ok: true,
      contentType: "text/plain",
    });
  });

  it("rejects a non-allow-listed type with 415", () => {
    const result = validateUpload(ZIP, "application/zip", allowed);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.status).toBe(415);
  });

  it("rejects when declared binary type does not match detected bytes", () => {
    const result = validateUpload(PNG, "application/pdf", allowed);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.status).toBe(415);
      expect(result.error).toMatch(/does not match/i);
    }
  });

  it("rejects a binary masquerading as text", () => {
    const result = validateUpload(PDF, "text/plain", allowed);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.status).toBe(415);
  });

  it("rejects a declared detectable type with no matching signature", () => {
    const result = validateUpload(TEXT, "image/png", allowed);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.status).toBe(415);
  });

  it("rejects a missing content type", () => {
    const result = validateUpload(PDF, "", allowed);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.status).toBe(415);
  });
});

// ---------------------------------------------------------------------------
// Helpers for synthetic image buffers with known dimensions
// ---------------------------------------------------------------------------

function makePng(width: number, height: number): Buffer {
  // Minimal PNG: 8-byte signature + IHDR chunk (13-byte data)
  const buf = Buffer.alloc(24);
  // PNG signature
  buf[0] = 0x89;
  buf[1] = 0x50;
  buf[2] = 0x4e;
  buf[3] = 0x47;
  buf[4] = 0x0d;
  buf[5] = 0x0a;
  buf[6] = 0x1a;
  buf[7] = 0x0a;
  // IHDR: length (4 bytes) + "IHDR" (4 bytes) + width (4 bytes) + height (4 bytes)
  buf.writeUInt32BE(13, 8);
  buf.write("IHDR", 12, "ascii");
  buf.writeUInt32BE(width, 16);
  buf.writeUInt32BE(height, 20);
  return buf;
}

function makeGif(width: number, height: number): Buffer {
  // Minimal GIF header: "GIF89a" + width (LE u16) + height (LE u16)
  const buf = Buffer.alloc(10);
  buf.write("GIF89a", 0, "ascii");
  buf.writeUInt16LE(width, 6);
  buf.writeUInt16LE(height, 8);
  return buf;
}

function makeJpeg(width: number, height: number): Buffer {
  // Minimal synthetic JPEG: SOI + SOF0 marker with embedded dimensions.
  // The JPEG parser scans from offset 2. We place SOF0 (0xFF 0xC0) there
  // directly so we don't need a valid APP0 header to precede it.
  // Layout: SOI(2) + 0xFF(1) + 0xC0(1) + segLen(2) + precision(1) + height(2) + width(2)
  const buf = Buffer.alloc(11);
  buf[0] = 0xff;
  buf[1] = 0xd8; // SOI
  buf[2] = 0xff;
  buf[3] = 0xc0; // SOF0
  buf.writeUInt16BE(9, 4); // segment length (covers precision + height + width + ...)
  buf[6] = 8; // precision byte
  buf.writeUInt16BE(height, 7);
  buf.writeUInt16BE(width, 9);
  return buf;
}

// ---------------------------------------------------------------------------
// readImageDimensions
// ---------------------------------------------------------------------------

describe("readImageDimensions", () => {
  it("reads PNG dimensions", () => {
    expect(readImageDimensions(makePng(800, 600))).toEqual({ width: 800, height: 600 });
  });

  it("reads GIF dimensions", () => {
    expect(readImageDimensions(makeGif(320, 240))).toEqual({ width: 320, height: 240 });
  });

  it("reads JPEG dimensions from SOF0 marker", () => {
    expect(readImageDimensions(makeJpeg(1920, 1080))).toEqual({ width: 1920, height: 1080 });
  });

  it("returns null for non-image content", () => {
    expect(readImageDimensions(Buffer.from("just text"))).toBeNull();
  });

  it("returns null for buffers that are too short", () => {
    expect(readImageDimensions(Buffer.alloc(4))).toBeNull();
  });
});

// ---------------------------------------------------------------------------
// validateThumbnailDimensions
// ---------------------------------------------------------------------------

describe("validateThumbnailDimensions", () => {
  it("accepts an image within the limits", () => {
    const result = validateThumbnailDimensions(makePng(400, 300), 4096, 4096);
    expect(result.ok).toBe(true);
  });

  it("accepts an image exactly at the limits", () => {
    const result = validateThumbnailDimensions(makePng(4096, 4096), 4096, 4096);
    expect(result.ok).toBe(true);
  });

  it("rejects an image that is too wide", () => {
    const result = validateThumbnailDimensions(makePng(5000, 100), 4096, 4096);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.status).toBe(422);
      expect(result.error).toMatch(/5000×100/);
      expect(result.error).toMatch(/4096×4096/);
    }
  });

  it("rejects an image that is too tall", () => {
    const result = validateThumbnailDimensions(makePng(100, 5000), 4096, 4096);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.status).toBe(422);
  });

  it("rejects a GIF that is too large", () => {
    const result = validateThumbnailDimensions(makeGif(10000, 10000), 4096, 4096);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.status).toBe(422);
  });

  it("passes through non-image buffers (no dimensions to check)", () => {
    // PDF magic bytes — not an image, dimensions unreadable
    const pdf = Buffer.from([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31]);
    const result = validateThumbnailDimensions(pdf, 100, 100);
    expect(result.ok).toBe(true);
  });
});
