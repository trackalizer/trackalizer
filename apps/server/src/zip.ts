import { inflateRawSync } from "node:zlib";

export interface ZipEntry {
  name: string;
  /** Where the entry's data starts; entries that share it have the same content. */
  offset: number;
  /** Content, null if the entry is not readable (unknown compression, broken data, larger than allowed). */
  read: () => Buffer | null;
}

/** Default upper limit for the content of one entry. */
export const MAX_ZIP_ENTRY_BYTES = 50 * 1024 * 1024;

/**
 * Entries of a ZIP archive via its central directory; null if it is not a ZIP. Enough for
 * entries stored plain or deflated (APKs, MyFitnessPal exports). An entry whose content would
 * exceed `maxEntryBytes` reads as null.
 */
export function zipEntries(zip: Uint8Array, maxEntryBytes = MAX_ZIP_ENTRY_BYTES): ZipEntry[] | null {
  const buf = Buffer.from(zip.buffer, zip.byteOffset, zip.byteLength);
  // End of central directory: signature 0x06054b50 within the last 64 KiB + 22 bytes
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65_557); i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) return null;
  const count = buf.readUInt16LE(eocd + 10);
  let p = buf.readUInt32LE(eocd + 16);
  const entries: ZipEntry[] = [];
  for (let n = 0; n < count && p + 46 <= buf.length; n++) {
    if (buf.readUInt32LE(p) !== 0x02014b50) return null;
    const method = buf.readUInt16LE(p + 10);
    const compressedSize = buf.readUInt32LE(p + 20);
    const nameLen = buf.readUInt16LE(p + 28);
    const extraLen = buf.readUInt16LE(p + 30);
    const commentLen = buf.readUInt16LE(p + 32);
    const localOffset = buf.readUInt32LE(p + 42);
    entries.push({
      name: buf.toString("utf8", p + 46, p + 46 + nameLen),
      offset: localOffset,
      read: () => {
        if (localOffset + 30 > buf.length || buf.readUInt32LE(localOffset) !== 0x04034b50) return null;
        const start = localOffset + 30 + buf.readUInt16LE(localOffset + 26) + buf.readUInt16LE(localOffset + 28);
        const data = buf.subarray(start, start + compressedSize);
        try {
          if (method === 0) return data.length > maxEntryBytes ? null : Buffer.from(data);
          // Stops inflating (and throws) once the output would exceed the limit
          return method === 8 ? inflateRawSync(data, { maxOutputLength: maxEntryBytes }) : null;
        } catch {
          return null;
        }
      },
    });
    p += 46 + nameLen + extraLen + commentLen;
  }
  return entries;
}

/** Reads one file from a ZIP archive; null if missing or not readable. */
export function readZipEntry(zip: Uint8Array, name: string, maxEntryBytes = MAX_ZIP_ENTRY_BYTES): Buffer | null {
  return zipEntries(zip, maxEntryBytes)?.find((e) => e.name === name)?.read() ?? null;
}
