// xlsx.js - read the cells of an Excel workbook in the browser.
//
// No page access in this file, so browser/tests can run it directly. An
// .xlsx file is a zip of XML files. Only what a table needs is read: sheet
// names, cell values, and which number formats are dates. Formulas give the
// value Excel last saved.

const MAX_UNZIPPED = 200 * 1024 * 1024;
const EXCEL_DATE_FORMATS = new Set([14, 15, 16, 17, 18, 19, 20, 21, 22, 45, 46, 47]);
const NOT_READABLE = "This Excel file could not be read. Save it again as .xlsx, or save the sheet as CSV.";

const startsWith = (bytes, signature) => signature.every((b, i) => bytes[i] === b);
function isExcel(bytes) { return startsWith(bytes, [0x50, 0x4b, 0x03, 0x04]); }
/** The older .xls format, which is also how a password-protected .xlsx is stored. */
function isLockedOrOldExcel(bytes) { return startsWith(bytes, [0xd0, 0xcf, 0x11, 0xe0]); }

/** List a zip's entries from the directory at its end. */
function zipEntries(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let end = bytes.length - 22;
  while (end >= 0 && view.getUint32(end, true) !== 0x06054b50) end -= 1;
  if (end < 0) throw new Error(NOT_READABLE);
  const entries = new Map();
  let at = view.getUint32(end + 16, true);
  for (let i = view.getUint16(end + 10, true); i > 0; i -= 1) {
    if (view.getUint32(at, true) !== 0x02014b50) throw new Error(NOT_READABLE);
    const nameLength = view.getUint16(at + 28, true);
    const name = new TextDecoder().decode(bytes.subarray(at + 46, at + 46 + nameLength));
    entries.set(name.replace(/^\//, ""), {
      method: view.getUint16(at + 10, true), packed: view.getUint32(at + 20, true), start: view.getUint32(at + 42, true),
    });
    at += 46 + nameLength + view.getUint16(at + 30, true) + view.getUint16(at + 32, true);
  }
  return entries;
}

/** One file from the zip, as text; "" when the workbook does not have it. */
async function zipText(bytes, entries, name) {
  const entry = entries.get(name);
  if (!entry) return "";
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const from = entry.start + 30 + view.getUint16(entry.start + 26, true) + view.getUint16(entry.start + 28, true);
  const packed = bytes.subarray(from, from + entry.packed);
  if (entry.method === 0) return new TextDecoder().decode(packed);
  if (entry.method !== 8) throw new Error(NOT_READABLE);
  const reader = new Blob([packed]).stream().pipeThrough(new DecompressionStream("deflate-raw")).getReader();
  const decoder = new TextDecoder();
  const parts = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > MAX_UNZIPPED) {
      await reader.cancel();
      throw new Error("This workbook is too large to open here. Save the sheet you need as CSV and try that.");
    }
    parts.push(decoder.decode(value, { stream: true }));
  }
  return parts.join("") + decoder.decode();
}

const NAMED = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };
const unescapeXml = (text) => text.replace(/&(#x[0-9a-f]+|#\d+|\w+);/gi, (whole, code) => {
  if (code[0] !== "#") return NAMED[code] ?? whole;
  return String.fromCodePoint(/^#x/i.test(code) ? parseInt(code.slice(2), 16) : Number(code.slice(1)));
});
const attribute = (tag, name) => {
  const found = new RegExp(`(?:^|\\s)${name}="([^"]*)"`).exec(tag);
  return found ? unescapeXml(found[1]) : null;
};
/** Every <name> element as [attributes, inside]; tolerates a namespace prefix. */
const elements = (xml, name) => [...xml.matchAll(
  new RegExp(`<(?:\\w+:)?${name}(?=[\\s/>])([^>]*?)(?:/>|>([\\s\\S]*?)</(?:\\w+:)?${name}>)`, "g"))]
  .map(([, tag, inside]) => [tag, inside || ""]);
/** The text of a cell, which Excel splits when part of it is bold. */
const richText = (xml) => elements(xml.replace(/<(?:\w+:)?rPh\b[\s\S]*?<\/(?:\w+:)?rPh>/g, ""), "t")
  .map(([, text]) => unescapeXml(text)).join("");

/** For each cell style, whether it shows a number as a date or a time. */
function dateStyles(xml) {
  const custom = new Map(elements(xml, "numFmt").map(([tag]) => [Number(attribute(tag, "numFmtId")), attribute(tag, "formatCode") || ""]));
  const [[, cells] = [null, ""]] = elements(xml, "cellXfs");
  return elements(cells, "xf").map(([tag]) => {
    const id = Number(attribute(tag, "numFmtId"));
    if (!custom.has(id)) return EXCEL_DATE_FORMATS.has(id);
    return /[ymdhs]/i.test(custom.get(id).replace(/"[^"]*"|\[[^\]]*\]|\\.|_.|\*./g, "").replace(/general/i, ""));
  });
}

/** Excel counts days; write them as 2026-01-31, with the time when there is one. */
function excelDate(serial, from1904) {
  const when = new Date(Math.round((serial + (from1904 ? 1462 : 0)) * 86400) * 1000 + Date.UTC(1899, 11, 30));
  if (Number.isNaN(when.getTime())) return String(serial);
  const [day, time] = when.toISOString().split("T");
  if (serial < 1) return time.slice(0, 5);
  return serial % 1 ? `${day} ${time.slice(0, 5)}` : day;
}

const columnNumber = (ref) => [.../^[A-Z]+/.exec(ref)[0]].reduce((n, letter) => 26 * n + letter.charCodeAt(0) - 64, 0) - 1;

/**
 * Open a workbook.
 * Inputs: bytes - a Uint8Array of the file.
 * Output: {sheets: [name], read(name)}; read gives {rows, headerRow}: the
 * filled part of the sheet as text cells, and how many blank rows were above.
 * Raises: an Error worded for the person who chose the file.
 */
async function openWorkbook(bytes) {
  const entries = zipEntries(bytes);
  const text = (name) => zipText(bytes, entries, name);
  const book = await text("xl/workbook.xml");
  if (!book) throw new Error(NOT_READABLE);
  const links = new Map(elements(await text("xl/_rels/workbook.xml.rels"), "Relationship")
    .map(([tag]) => [attribute(tag, "Id"), attribute(tag, "Target")]));
  const paths = new Map(elements(book, "sheet").filter(([tag]) => !/hidden/i.test(attribute(tag, "state") || ""))
    .map(([tag]) => [attribute(tag, "name"), links.get(attribute(tag, "r:id") || attribute(tag, "\\w+:id")) || ""])
    .filter(([, target]) => target.includes("worksheets/"))
    .map(([name, target]) => [name, target.startsWith("/") ? target.slice(1) : `xl/${target}`]));
  if (!paths.size) throw new Error("This workbook has no sheet with cells in it.");
  const shared = elements(await text("xl/sharedStrings.xml"), "si").map(([, inside]) => richText(inside));
  const isDate = dateStyles(await text("xl/styles.xml"));
  const from1904 = /<(?:\w+:)?workbookPr[^>]*date1904="(1|true)"/.test(book);

  const cellText = (tag, inside) => {
    const type = attribute(tag, "t") || "n";
    if (type === "inlineStr") return richText(inside);
    const [[, raw] = [null, ""]] = elements(inside, "v");
    const value = unescapeXml(raw);
    if (type === "s") return shared[Number(value)] ?? "";
    if (type === "b") return value === "1" ? "TRUE" : "FALSE";
    if (type === "e" || value === "") return ""; // #N/A, #DIV/0! and the like hold no value
    return type === "n" && isDate[Number(attribute(tag, "s") || 0)] ? excelDate(Number(value), from1904) : value;
  };

  return {
    sheets: [...paths.keys()],
    async read(name) {
      const xml = await text(paths.get(name));
      const rows = [];
      let next = 0, headerRow = -1;
      elements(xml, "row").forEach(([tag, inside]) => {
        const number = Number(attribute(tag, "r") || next + 1);
        next = number;
        const row = [];
        elements(inside, "c").forEach(([cell, content]) => {
          const ref = attribute(cell, "r");
          row[ref ? columnNumber(ref) : row.length] = cellText(cell, content);
        });
        if (!row.some((cell) => cell && cell.trim())) return;
        if (headerRow < 0) headerRow = number - 1;
        rows.push(row);
      });
      const width = rows.reduce((most, row) => Math.max(most, row.length), 0);
      const filled = Array.from({ length: width }, (_, c) => c).filter((c) => rows.some((row) => (row[c] || "").trim()));
      return { rows: rows.map((row) => filled.map((c) => row[c] || "")), headerRow: Math.max(0, headerRow) };
    },
  };
}

/** How this computer writes numbers, so a download opens properly in its Excel. */
function regionalStyle() {
  const comma = new Intl.NumberFormat().format(1.5).includes(",");
  return comma ? { delimiter: ";", decimal: "," } : { delimiter: ",", decimal: "." };
}

/** Type a sheet's columns; the output has the shape of parseCsv plus sheet and headerRow. */
function parseSheet({ rows, headerRow }, sheet, options = {}) {
  if (!rows.length) throw new Error(`The sheet "${sheet}" is empty.`);
  const file = typeTable(rows, { delimiter: ",", ...options });
  const style = regionalStyle();
  if (file.raw && style.decimal === ",") {
    file.raw = file.raw.map((row) => row.map((cell, c) => (file.columns[c].kind === "number" ? cell.replace(".", ",") : cell)));
  }
  return { ...file, ...style, sheet, headerRow };
}
