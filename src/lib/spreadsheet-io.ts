import { parseDelimitedText, sanitizeCsvCell } from "./lms-validation";

/**
 * Pure TypeScript zero-dependency Spreadsheet IO utility supporting:
 * - CSV / TSV parsing and safe formula-neutralized CSV export
 * - OOXML XLSX generation (uncompressed ZIP store entries readable by Excel, LibreOffice, Google Sheets)
 * - OOXML XLSX parsing (supports method 0 store & method 8 deflate via DecompressionStream or Node zlib)
 */

function escapeXml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function sanitizeExportCell(val: unknown): string {
  const raw = val === null || val === undefined ? "" : String(val);
  return /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
}

const CRC32_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let j = 0; j < 8; j++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[i] = c >>> 0;
  }
  return table;
})();

function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) {
    c = CRC32_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function u16le(n: number): number[] {
  return [n & 0xff, (n >>> 8) & 0xff];
}

function u32le(n: number): number[] {
  return [n & 0xff, (n >>> 8) & 0xff, (n >>> 16) & 0xff, (n >>> 24) & 0xff];
}

function readU16le(buf: Uint8Array, offset: number): number {
  return buf[offset] | (buf[offset + 1] << 8);
}

function readU32le(buf: Uint8Array, offset: number): number {
  return (
    (buf[offset] |
      (buf[offset + 1] << 8) |
      (buf[offset + 2] << 16) |
      (buf[offset + 3] << 24)) >>>
    0
  );
}

function encodeZipStore(entries: Array<{ name: string; content: string }>): Uint8Array {
  const encoder = new TextEncoder();
  const localParts: Uint8Array[] = [];
  const centralParts: Uint8Array[] = [];
  let offset = 0;

  for (const entry of entries) {
    const nameBytes = encoder.encode(entry.name);
    const dataBytes = encoder.encode(entry.content);
    const crc = crc32(dataBytes);
    const size = dataBytes.length;

    const localHeader = new Uint8Array([
      0x50, 0x4b, 0x03, 0x04, // Local file header signature
      ...u16le(20), // Version needed
      ...u16le(0x0800), // UTF-8 filename flag
      ...u16le(0), // Compression: store
      ...u16le(0), // Mod time
      ...u16le(0x5421), // Mod date
      ...u32le(crc),
      ...u32le(size),
      ...u32le(size),
      ...u16le(nameBytes.length),
      ...u16le(0),
      ...nameBytes,
    ]);

    localParts.push(localHeader, dataBytes);

    const centralHeader = new Uint8Array([
      0x50, 0x4b, 0x01, 0x02, // Central directory signature
      ...u16le(20), // Version made by
      ...u16le(20), // Version needed
      ...u16le(0x0800), // UTF-8 flag
      ...u16le(0), // Store
      ...u16le(0),
      ...u16le(0x5421),
      ...u32le(crc),
      ...u32le(size),
      ...u32le(size),
      ...u16le(nameBytes.length),
      ...u16le(0),
      ...u16le(0),
      ...u16le(0),
      ...u16le(0),
      ...u32le(0),
      ...u32le(offset),
      ...nameBytes,
    ]);

    centralParts.push(centralHeader);
    offset += localHeader.length + dataBytes.length;
  }

  let centralSize = 0;
  for (const part of centralParts) centralSize += part.length;

  const endRecord = new Uint8Array([
    0x50, 0x4b, 0x05, 0x06,
    ...u16le(0),
    ...u16le(0),
    ...u16le(entries.length),
    ...u16le(entries.length),
    ...u32le(centralSize),
    ...u32le(offset),
    ...u16le(0),
  ]);

  const totalLen = offset + centralSize + endRecord.length;
  const out = new Uint8Array(totalLen);
  let pos = 0;
  for (const p of localParts) {
    out.set(p, pos);
    pos += p.length;
  }
  for (const p of centralParts) {
    out.set(p, pos);
    pos += p.length;
  }
  out.set(endRecord, pos);
  return out;
}

function columnIndexToLetters(idxZeroBased: number): string {
  let n = idxZeroBased;
  let s = "";
  while (n >= 0) {
    s = String.fromCharCode((n % 26) + 65) + s;
    n = Math.floor(n / 26) - 1;
  }
  return s;
}

function columnLettersToIndex(letters: string): number {
  let res = 0;
  const upper = letters.toUpperCase();
  for (let i = 0; i < upper.length; i++) {
    res = res * 26 + (upper.charCodeAt(i) - 64);
  }
  return Math.max(0, res - 1);
}

export function buildXlsxWorkbookFromRows(
  sheetName: string,
  headers: string[],
  rows: Array<Array<string | number | boolean | null | undefined>>
): Uint8Array {
  const safeSheetName = escapeXml(sheetName.replace(/[\\/?*[\]:]/g, " ").trim().slice(0, 31) || "Data");
  const allRows: Array<Array<string | number>> = [
    headers.map((h) => sanitizeExportCell(h)),
    ...rows.map((r) => r.map((c) => sanitizeExportCell(c))),
  ];

  const rowsXml = allRows
    .map((cells, rIdx) => {
      const rowNum = rIdx + 1;
      const cellXml = cells
        .map((val, cIdx) => {
          const ref = `${columnIndexToLetters(cIdx)}${rowNum}`;
          const text = escapeXml(String(val));
          return `<c r="${ref}" t="inlineStr"><is><t xml:space="preserve">${text}</t></is></c>`;
        })
        .join("");
      return `<row r="${rowNum}">${cellXml}</row>`;
    })
    .join("");

  const contentTypesXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>
  <Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>
  <Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>
</Types>`;

  const rootRelsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>
</Relationships>`;

  const workbookXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <sheets>
    <sheet name="${safeSheetName}" sheetId="1" r:id="rId1"/>
  </sheets>
</workbook>`;

  const workbookRelsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>
  <Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
</Relationships>`;

  const stylesXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <fonts count="1"><font><sz val="11"/><name val="Calibri"/></font></fonts>
  <fills count="1"><fill><patternFill patternType="none"/></fill></fills>
  <borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>
  <cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
  <cellXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/></cellXfs>
</styleSheet>`;

  const sheetXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <sheetData>${rowsXml}</sheetData>
</worksheet>`;

  return encodeZipStore([
    { name: "[Content_Types].xml", content: contentTypesXml },
    { name: "_rels/.rels", content: rootRelsXml },
    { name: "xl/workbook.xml", content: workbookXml },
    { name: "xl/_rels/workbook.xml.rels", content: workbookRelsXml },
    { name: "xl/styles.xml", content: stylesXml },
    { name: "xl/worksheets/sheet1.xml", content: sheetXml },
  ]);
}

export const SIMPLE_BULK_USERS_TEMPLATE_CSV = [
  ["name", "status"],
  ["Andi Saputra", "Aktif"],
  ["Budi Santoso", "Aktif"],
  ["Citra Amelia", "Nonaktif"],
]
  .map((r) => r.map(sanitizeCsvCell).join(","))
  .join("\n");

export function buildSimpleUsersTemplateXlsx(): Uint8Array {
  return buildXlsxWorkbookFromRows(
    "Template Import User",
    ["name", "status"],
    [
      ["Andi Saputra", "Aktif"],
      ["Budi Santoso", "Aktif"],
      ["Citra Amelia", "Nonaktif"],
    ]
  );
}

async function inflateDeflateRaw(compressed: Uint8Array): Promise<Uint8Array> {
  if (typeof DecompressionStream !== "undefined") {
    const ds = new DecompressionStream("deflate-raw");
    const writer = ds.writable.getWriter();
    await writer.write(new Uint8Array(compressed));
    await writer.close();
    const outBuf = await new Response(ds.readable).arrayBuffer();
    return new Uint8Array(outBuf);
  }
  throw new Error(
    "Browser/runtime ini belum mendukung DecompressionStream (deflate-raw) untuk membaca XLSX terkompresi. Silakan gunakan format CSV atau perbarui browser."
  );
}

async function unzipXlsxEntries(buffer: Uint8Array): Promise<Map<string, string>> {
  const files = new Map<string, string>();
  const decoder = new TextDecoder("utf-8");

  // Locate End of Central Directory (PK\x05\x06)
  let eocdOffset = -1;
  const minOffset = Math.max(0, buffer.length - 65557);
  for (let i = buffer.length - 22; i >= minOffset; i--) {
    if (
      buffer[i] === 0x50 &&
      buffer[i + 1] === 0x4b &&
      buffer[i + 2] === 0x05 &&
      buffer[i + 3] === 0x06
    ) {
      eocdOffset = i;
      break;
    }
  }
  if (eocdOffset < 0) {
    throw new Error("Berkas XLSX tidak valid (struktur ZIP tidak ditemukan).");
  }

  const totalEntries = readU16le(buffer, eocdOffset + 10);
  const cdOffset = readU32le(buffer, eocdOffset + 16);
  let ptr = cdOffset;

  for (let i = 0; i < totalEntries && ptr + 46 <= buffer.length; i++) {
    if (
      buffer[ptr] !== 0x50 ||
      buffer[ptr + 1] !== 0x4b ||
      buffer[ptr + 2] !== 0x01 ||
      buffer[ptr + 3] !== 0x02
    ) {
      break;
    }
    const method = readU16le(buffer, ptr + 10);
    const compressedSize = readU32le(buffer, ptr + 20);
    const nameLen = readU16le(buffer, ptr + 28);
    const extraLen = readU16le(buffer, ptr + 30);
    const commentLen = readU16le(buffer, ptr + 32);
    const localHeaderOffset = readU32le(buffer, ptr + 42);
    const name = decoder.decode(buffer.slice(ptr + 46, ptr + 46 + nameLen));
    ptr += 46 + nameLen + extraLen + commentLen;

    if (!name.endsWith(".xml")) continue;
    if (localHeaderOffset + 30 > buffer.length) continue;
    const lNameLen = readU16le(buffer, localHeaderOffset + 26);
    const lExtraLen = readU16le(buffer, localHeaderOffset + 28);
    const dataStart = localHeaderOffset + 30 + lNameLen + lExtraLen;
    const rawSlice = buffer.slice(dataStart, dataStart + compressedSize);

    if (method === 0) {
      files.set(name, decoder.decode(rawSlice));
    } else if (method === 8) {
      const inflated = await inflateDeflateRaw(rawSlice);
      files.set(name, decoder.decode(inflated));
    } else {
      throw new Error(`Metode kompresi XLSX (${method}) tidak didukung.`);
    }
  }

  return files;
}

function unescapeXmlText(text: string): string {
  return text
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, num) => String.fromCharCode(Number(num)))
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) => String.fromCharCode(parseInt(hex, 16)))
    .replace(/&amp;/g, "&");
}

function parseSharedStringsXml(xml: string | undefined): string[] {
  if (!xml) return [];
  const out: string[] = [];
  const siMatches = xml.matchAll(/<(?:\w+:)?si\b[^>]*>([\s\S]*?)<\/(?:\w+:)?si>/g);
  for (const m of siMatches) {
    const inner = m[1];
    const tMatches = Array.from(inner.matchAll(/<(?:\w+:)?t\b[^>]*>([\s\S]*?)<\/(?:\w+:)?t>/g));
    const joined = tMatches.map((tm) => unescapeXmlText(tm[1])).join("");
    out.push(joined);
  }
  return out;
}

function parseWorksheetXml(xml: string, sharedStrings: string[]): string[][] {
  const rows: string[][] = [];
  const rowMatches = xml.matchAll(/<(?:\w+:)?row\b[^>]*>([\s\S]*?)<\/(?:\w+:)?row>/g);

  for (const rm of rowMatches) {
    const rowBody = rm[1];
    const rowCells: string[] = [];
    const cellMatches = rowBody.matchAll(/<(?:\w+:)?c\b([^>]*)(?:\/>|>([\s\S]*?)<\/(?:\w+:)?c>)/g);

    for (const cm of cellMatches) {
      const attrs = cm[1] || "";
      const body = cm[2] || "";
      const refMatch = attrs.match(/\br="([A-Za-z]+)\d+"/);
      const colIdx = refMatch ? columnLettersToIndex(refMatch[1]) : rowCells.length;
      const typeMatch = attrs.match(/\bt="([^"]+)"/);
      const cellType = typeMatch ? typeMatch[1] : "";

      let value = "";
      if (cellType === "inlineStr") {
        const tMatches = Array.from(body.matchAll(/<(?:\w+:)?t\b[^>]*>([\s\S]*?)<\/(?:\w+:)?t>/g));
        value = tMatches.map((tm) => unescapeXmlText(tm[1])).join("");
      } else if (cellType === "s") {
        const vMatch = body.match(/<(?:\w+:)?v[^>]*>([\s\S]*?)<\/(?:\w+:)?v>/);
        const sIdx = vMatch ? Number(vMatch[1]) : -1;
        value = Number.isInteger(sIdx) && sIdx >= 0 && sIdx < sharedStrings.length ? sharedStrings[sIdx] : "";
      } else if (cellType === "str") {
        const vMatch = body.match(/<(?:\w+:)?v[^>]*>([\s\S]*?)<\/(?:\w+:)?v>/);
        value = vMatch ? unescapeXmlText(vMatch[1]) : "";
      } else if (cellType === "b") {
        const vMatch = body.match(/<(?:\w+:)?v[^>]*>([\s\S]*?)<\/(?:\w+:)?v>/);
        value = vMatch?.[1]?.trim() === "1" ? "Aktif" : "Nonaktif";
      } else {
        const vMatch = body.match(/<(?:\w+:)?v[^>]*>([\s\S]*?)<\/(?:\w+:)?v>/);
        value = vMatch ? unescapeXmlText(vMatch[1]) : "";
      }

      while (rowCells.length <= colIdx) rowCells.push("");
      rowCells[colIdx] = value.trim();
    }

    rows.push(rowCells);
  }

  return rows;
}

export async function parseXlsxBuffer(buffer: Uint8Array): Promise<string[][]> {
  const xmlMap = await unzipXlsxEntries(buffer);
  const sharedStrings = parseSharedStringsXml(xmlMap.get("xl/sharedStrings.xml"));

  const sheetXml =
    xmlMap.get("xl/worksheets/sheet1.xml") ||
    Array.from(xmlMap.entries()).find(([k]) => /^xl\/worksheets\/sheet\d+\.xml$/i.test(k))?.[1];

  if (!sheetXml) {
    throw new Error("Worksheet pertama tidak ditemukan di dalam file XLSX.");
  }
  return parseWorksheetXml(sheetXml, sharedStrings);
}

export async function parseSpreadsheetFile(file: {
  name: string;
  arrayBuffer: () => Promise<ArrayBuffer>;
  text: () => Promise<string>;
}): Promise<{ rows: string[][]; format: "csv" | "xlsx" }> {
  const lowerName = (file.name || "").toLowerCase();
  if (lowerName.endsWith(".xlsx")) {
    const ab = await file.arrayBuffer();
    const rows = await parseXlsxBuffer(new Uint8Array(ab));
    return { rows, format: "xlsx" };
  }
  const text = await file.text();
  return { rows: parseDelimitedText(text), format: "csv" };
}
