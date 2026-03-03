/**
 * Minimal ZIP file creator (STORE method, no compression).
 * Implements the ZIP format specification: https://pkware.cachefly.net/webdocs/casestudies/APPNOTE.TXT
 */

/** Precomputed CRC-32 lookup table */
const CRC_TABLE = (() => {
  const table = new Uint32Array(256);

  for (let i = 0; i < 256; i++) {
    let c = i;

    for (let j = 0; j < 8; j++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }

    table[i] = c;
  }

  return table;
})();

function crc32(data: Uint8Array): number {
  let crc = 0xffffffff;

  for (let i = 0; i < data.length; i++) {
    crc = CRC_TABLE[(crc ^ data[i]) & 0xff] ^ (crc >>> 8);
  }

  return (crc ^ 0xffffffff) >>> 0;
}

function writeUint16LE(view: DataView, offset: number, value: number): void {
  view.setUint16(offset, value, true);
}

function writeUint32LE(view: DataView, offset: number, value: number): void {
  view.setUint32(offset, value, true);
}

/**
 * Creates a ZIP blob from a record mapping file paths to file content strings.
 * Uses the STORE method (no compression) for simplicity and broad compatibility.
 *
 * @param files - Record of { filePath: fileContent }
 * @returns A Blob containing the ZIP archive
 */
export function createZipBlob(files: Record<string, string>): Blob {
  const encoder = new TextEncoder();

  interface FileEntry {
    name: Uint8Array;
    data: Uint8Array;
    crc: number;
    offset: number;
  }

  const entries: FileEntry[] = [];
  const parts: Uint8Array[] = [];
  let offset = 0;

  for (const [filePath, content] of Object.entries(files)) {
    // Strip leading slash if present (ZIP paths should be relative)
    const relativePath = filePath.startsWith('/') ? filePath.slice(1) : filePath;
    const name = encoder.encode(relativePath);
    const data = encoder.encode(content);
    const checksum = crc32(data);

    const localHeaderSize = 30 + name.length;
    const localHeader = new ArrayBuffer(localHeaderSize);
    const view = new DataView(localHeader);

    writeUint32LE(view, 0, 0x04034b50); // Local file header signature
    writeUint16LE(view, 4, 20); // Version needed to extract (2.0)
    writeUint16LE(view, 6, 0); // General purpose bit flag
    writeUint16LE(view, 8, 0); // Compression method: STORE
    writeUint16LE(view, 10, 0); // Last mod file time
    writeUint16LE(view, 12, 0); // Last mod file date
    writeUint32LE(view, 14, checksum); // CRC-32
    writeUint32LE(view, 18, data.length); // Compressed size
    writeUint32LE(view, 22, data.length); // Uncompressed size
    writeUint16LE(view, 26, name.length); // Filename length
    writeUint16LE(view, 28, 0); // Extra field length

    new Uint8Array(localHeader).set(name, 30);

    entries.push({ name, data, crc: checksum, offset });
    parts.push(new Uint8Array(localHeader), data);
    offset += localHeaderSize + data.length;
  }

  // Central directory
  const centralDirStart = offset;

  for (const entry of entries) {
    const centralHeaderSize = 46 + entry.name.length;
    const centralHeader = new ArrayBuffer(centralHeaderSize);
    const view = new DataView(centralHeader);

    writeUint32LE(view, 0, 0x02014b50); // Central directory signature
    writeUint16LE(view, 4, 20); // Version made by
    writeUint16LE(view, 6, 20); // Version needed to extract
    writeUint16LE(view, 8, 0); // General purpose bit flag
    writeUint16LE(view, 10, 0); // Compression method: STORE
    writeUint16LE(view, 12, 0); // Last mod file time
    writeUint16LE(view, 14, 0); // Last mod file date
    writeUint32LE(view, 16, entry.crc); // CRC-32
    writeUint32LE(view, 20, entry.data.length); // Compressed size
    writeUint32LE(view, 24, entry.data.length); // Uncompressed size
    writeUint16LE(view, 28, entry.name.length); // Filename length
    writeUint16LE(view, 30, 0); // Extra field length
    writeUint16LE(view, 32, 0); // File comment length
    writeUint16LE(view, 34, 0); // Disk number start
    writeUint16LE(view, 36, 0); // Internal file attributes
    writeUint32LE(view, 38, 0); // External file attributes
    writeUint32LE(view, 42, entry.offset); // Relative offset of local header

    new Uint8Array(centralHeader).set(entry.name, 46);
    parts.push(new Uint8Array(centralHeader));
    offset += centralHeaderSize;
  }

  // End of central directory record
  const centralDirSize = offset - centralDirStart;
  const eocd = new ArrayBuffer(22);
  const eocdView = new DataView(eocd);

  writeUint32LE(eocdView, 0, 0x06054b50); // End of central directory signature
  writeUint16LE(eocdView, 4, 0); // Disk number
  writeUint16LE(eocdView, 6, 0); // Start disk number
  writeUint16LE(eocdView, 8, entries.length); // Entries on disk
  writeUint16LE(eocdView, 10, entries.length); // Total entries
  writeUint32LE(eocdView, 12, centralDirSize); // Central directory size
  writeUint32LE(eocdView, 16, centralDirStart); // Central directory offset
  writeUint16LE(eocdView, 20, 0); // Comment length

  parts.push(new Uint8Array(eocd));

  return new Blob(parts, { type: 'application/zip' });
}

/**
 * Triggers a browser download for the given blob.
 */
export function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');

  anchor.href = url;
  anchor.download = filename;

  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);

  // Delay revocation to ensure the browser has time to start the download
  setTimeout(() => URL.revokeObjectURL(url), 100);
}
