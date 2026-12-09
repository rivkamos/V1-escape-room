import { BACKGROUND_UPLOAD_TYPES, type BackgroundUploadType } from "../../../shared/backgrounds";
import { AppError } from "../../errors";

/**
 * Checks an upload: the declared Content-Type must be an allowed image type, and the bytes must
 * really be that type (the file name and extension play no part). An SVG must be a plain drawing:
 * no scripts, event handlers, embedded HTML, DTDs or javascript: links. It is also served with a
 * CSP that blocks scripts, but refusing them keeps the library clean.
 */
export function checkUpload(declared: string | undefined, data: Buffer): BackgroundUploadType {
  const type = (declared ?? "").split(";")[0]!.trim().toLowerCase();
  if (!isUploadType(type) || !SIGNATURES[type](data)) throw new AppError(415, "background_file_type");
  if (type === "image/svg+xml" && UNSAFE_SVG.test(decodeCharRefs(data.toString("utf8")))) {
    throw new AppError(400, "background_file_unsafe");
  }
  return type;
}

export function isUploadType(type: string): type is BackgroundUploadType {
  return Object.hasOwn(BACKGROUND_UPLOAD_TYPES, type);
}

const ascii = (data: Buffer, start: number, end: number) => data.subarray(start, end).toString("latin1");

const SIGNATURES: Record<BackgroundUploadType, (data: Buffer) => boolean> = {
  "image/png": (d) => d.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])),
  "image/jpeg": (d) => d.length > 3 && d[0] === 0xff && d[1] === 0xd8 && d[2] === 0xff,
  "image/webp": (d) => ascii(d, 0, 4) === "RIFF" && ascii(d, 8, 12) === "WEBP",
  // ISO-BMFF: an `ftyp` box whose brands include avif (still) or avis (sequence).
  "image/avif": (d) => ascii(d, 4, 8) === "ftyp" && /avi[fs]/.test(ascii(d, 8, Math.min(d.length, d.readUInt32BE(0) || 0, 64))),
  // Optional BOM, XML declaration, comments and an external DOCTYPE (as Illustrator writes), then <svg>.
  "image/svg+xml": (d) =>
    /^﻿?\s*(?:<\?xml[^>]*\?>\s*)?(?:<!--[\s\S]*?-->\s*)*(?:<!DOCTYPE\s+svg[^>[]*>\s*)?(?:<!--[\s\S]*?-->\s*)*<svg[\s>]/i.test(
      d.toString("utf8", 0, 4096),
    ),
};

/** Active content. A DOCTYPE with an internal subset (`[`) could declare entities. */
const UNSAFE_SVG = /<script|<foreignObject|<iframe|<embed|<object|<!DOCTYPE[^>]*\[|<!ENTITY|\son[a-z]+\s*=|javascript:/i;

/** Decodes numeric character references (`&#106;`, `&#x6A;`), so they cannot hide `javascript:` and the like. */
function decodeCharRefs(text: string): string {
  return text.replace(/&#(x[0-9a-f]+|[0-9]+);?/gi, (ref, code: string) => {
    const n = code[0] === "x" || code[0] === "X" ? parseInt(code.slice(1), 16) : parseInt(code, 10);
    return n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : ref;
  });
}
