import zlib from "node:zlib";

export interface ExtractedSlide {
  slideNumber: number;
  title: string;
  lines: string[];
}

export interface OfficePreviewResult {
  kind: "docx" | "doc" | "pptx";
  paragraphs?: string[];
  slides?: ExtractedSlide[];
}

const MAX_UNZIPPED_ENTRY_BYTES = 4 * 1024 * 1024;
const MAX_TOTAL_UNZIPPED_BYTES = 16 * 1024 * 1024;
const MAX_ENTRIES = 512;

function decodeXmlEntities(raw: string): string {
  return raw
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, dec) => String.fromCharCode(Number(dec) || 32))
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) => String.fromCharCode(parseInt(hex, 16) || 32));
}

function findEndOfCentralDirectory(buf: Buffer): number {
  const minOffset = Math.max(0, buf.length - 65557);
  for (let i = buf.length - 22; i >= minOffset; i -= 1) {
    if (
      buf[i] === 0x50 &&
      buf[i + 1] === 0x4b &&
      buf[i + 2] === 0x05 &&
      buf[i + 3] === 0x06
    ) {
      return i;
    }
  }
  return -1;
}

function readZipXmlEntries(
  buf: Buffer,
  filterName: (name: string) => boolean
): Map<string, string> {
  const result = new Map<string, string>();
  const eocdOffset = findEndOfCentralDirectory(buf);
  if (eocdOffset < 0) return result;

  const totalEntries = buf.readUInt16LE(eocdOffset + 10);
  const centralDirOffset = buf.readUInt32LE(eocdOffset + 16);
  let cursor = centralDirOffset;

  const count = Math.min(totalEntries, MAX_ENTRIES);
  let totalUnzippedBytes = 0;
  for (let i = 0; i < count; i += 1) {
    if (cursor + 46 > buf.length) break;
    if (buf.readUInt32LE(cursor) !== 0x02014b50) break;

    const compression = buf.readUInt16LE(cursor + 10);
    const compressedSize = buf.readUInt32LE(cursor + 20);
    const uncompressedSize = buf.readUInt32LE(cursor + 24);
    const nameLen = buf.readUInt16LE(cursor + 28);
    const extraLen = buf.readUInt16LE(cursor + 30);
    const commentLen = buf.readUInt16LE(cursor + 32);
    const localHeaderOffset = buf.readUInt32LE(cursor + 42);

    const entryName = buf
      .subarray(cursor + 46, cursor + 46 + nameLen)
      .toString("utf8");
    cursor += 46 + nameLen + extraLen + commentLen;

    if (!filterName(entryName)) continue;
    if (uncompressedSize > MAX_UNZIPPED_ENTRY_BYTES) continue;
    if (totalUnzippedBytes + uncompressedSize > MAX_TOTAL_UNZIPPED_BYTES) break;
    if (localHeaderOffset + 30 > buf.length) continue;
    if (buf.readUInt32LE(localHeaderOffset) !== 0x04034b50) continue;

    const localNameLen = buf.readUInt16LE(localHeaderOffset + 26);
    const localExtraLen = buf.readUInt16LE(localHeaderOffset + 28);
    const dataStart = localHeaderOffset + 30 + localNameLen + localExtraLen;
    const dataEnd = Math.min(buf.length, dataStart + compressedSize);
    if (dataStart >= buf.length || dataEnd < dataStart) continue;

    const slice = buf.subarray(dataStart, dataEnd);
    let content: Buffer;
    try {
      if (compression === 0) {
        content = slice;
      } else if (compression === 8) {
        content = zlib.inflateRawSync(slice, {
          maxOutputLength: MAX_UNZIPPED_ENTRY_BYTES,
        });
      } else {
        continue;
      }
      totalUnzippedBytes += content.length;
      if (totalUnzippedBytes > MAX_TOTAL_UNZIPPED_BYTES) break;
      result.set(entryName, content.toString("utf8"));
    } catch {
      // Skip malformed zip entry safely
    }
  }
  return result;
}

function extractParagraphTexts(xml: string, tagName: "w:p" | "a:p"): string[] {
  const paragraphs: string[] = [];
  const pOpen = `<${tagName}`;
  const pClose = `</${tagName}>`;
  const tTag = tagName === "w:p" ? "w:t" : "a:t";
  const tOpen = `<${tTag}`;
  const tClose = `</${tTag}>`;

  let pPos = 0;
  while (paragraphs.length < 600) {
    const start = xml.indexOf(pOpen, pPos);
    if (start < 0) break;
    const afterChar = xml[start + pOpen.length];
    if (afterChar !== ">" && afterChar !== " " && afterChar !== "\t" && afterChar !== "\r" && afterChar !== "\n") {
      pPos = start + pOpen.length;
      continue;
    }
    const openEnd = xml.indexOf(">", start);
    if (openEnd < 0) break;
    const end = xml.indexOf(pClose, openEnd + 1);
    if (end < 0) break;

    const inner = xml.slice(openEnd + 1, end);
    pPos = end + pClose.length;

    const parts: string[] = [];
    let tPos = 0;
    while (parts.length < 2000) {
      const tStart = inner.indexOf(tOpen, tPos);
      if (tStart < 0) break;
      const tAfter = inner[tStart + tOpen.length];
      if (tAfter !== ">" && tAfter !== " " && tAfter !== "\t" && tAfter !== "\r" && tAfter !== "\n") {
        tPos = tStart + tOpen.length;
        continue;
      }
      const tOpenEnd = inner.indexOf(">", tStart);
      if (tOpenEnd < 0) break;
      const tEnd = inner.indexOf(tClose, tOpenEnd + 1);
      if (tEnd < 0) break;
      parts.push(decodeXmlEntities(inner.slice(tOpenEnd + 1, tEnd)));
      tPos = tEnd + tClose.length;
    }

    const line = parts.join("").replace(/\s+/g, " ").trim();
    if (line) {
      paragraphs.push(line);
    }
  }
  return paragraphs;
}

function extractLegacyDocParagraphs(buf: Buffer): string[] {
  // Check plain text / RTF / UTF-16LE readable segments safely
  const head = buf.subarray(0, 64).toString("utf8");
  if (head.startsWith("{\\rtf")) {
    const stripped = buf
      .toString("latin1")
      .replace(/\{\\[^{}]+\}/g, " ")
      .replace(/\\[a-z]+-?\d*\s?/gi, " ")
      .replace(/[{}]/g, "\n");
    return stripped
      .split(/\r?\n/)
      .map((s) => s.trim())
      .filter((s) => s.length >= 3)
      .slice(0, 300);
  }

  const asciiRuns = buf
    .toString("latin1")
    .match(/[A-Za-z0-9\u00C0-\u024F.,:;!?()/%+\-\s]{6,}/g);
  if (!asciiRuns) return [];
  const clean = asciiRuns
    .map((s) => s.replace(/\s+/g, " ").trim())
    .filter((s) => s.length >= 6 && !/^[\d\s.\-]+$/.test(s))
    .slice(0, 200);
  return Array.from(new Set(clean));
}

export function extractOfficeDocumentPreview(
  buf: Buffer,
  ext: string
): OfficePreviewResult {
  const lower = ext.toLowerCase();
  if (lower === ".docx") {
    const entries = readZipXmlEntries(buf, (name) => name === "word/document.xml");
    const docXml = entries.get("word/document.xml") || "";
    const paragraphs = docXml ? extractParagraphTexts(docXml, "w:p") : [];
    return { kind: "docx", paragraphs };
  }

  if (lower === ".pptx") {
    const entries = readZipXmlEntries(buf, (name) =>
      /^ppt\/slides\/slide\d+\.xml$/i.test(name)
    );
    const slides: ExtractedSlide[] = Array.from(entries.entries())
      .map(([name, xml]) => {
        const numMatch = name.match(/slide(\d+)\.xml$/i);
        const slideNumber = numMatch ? Number(numMatch[1]) : 1;
        const lines = extractParagraphTexts(xml, "a:p");
        return {
          slideNumber,
          title: lines[0] || `Slide ${slideNumber}`,
          lines: lines.slice(lines.length > 1 ? 1 : 0),
        };
      })
      .sort((a, b) => a.slideNumber - b.slideNumber);
    return { kind: "pptx", slides };
  }

  return {
    kind: "doc",
    paragraphs: extractLegacyDocParagraphs(buf),
  };
}
