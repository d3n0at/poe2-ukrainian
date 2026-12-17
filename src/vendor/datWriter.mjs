// Append-only .datc64 string patcher.
//
// To change a string we append `UTF16LE(text) + 4 zero bytes` to the variable
// data section and rewrite ONLY that field's 8-byte offset in the fixed row.
// The fixed-row layout, every other field, and all untouched strings are left
// byte-for-byte identical — minimal blast radius, no global reserialization.
import { readDatFile, readColumn, getHeaderLength } from './poedat.mjs';
import { importHeaders } from './schema.mjs';
import { ARRAY_OK } from './translatable.mjs';

const TERMINATOR = Buffer.from([0, 0, 0, 0]); // 4 zero bytes (matches reader)

// Returns the scalar (non-array, non-interval) string columns of a table.
// Колонки без назви в схемі (name '') отримують стале ім'я `_c<номер колонки>`: раніше всі вони мали
// однакове ім'я '' і в readScalarStrings перетирали одна одну (13.12.2026, назви досягнень, «Act I» тощо).
function scalarStringHeaders(headers) {
  return headers
    .map((h, i) => (h.name ? h : { ...h, name: `_c${i}` }))
    .filter((h) => h.type.string && !h.type.array && !h.type.interval);
}

// Колонки-масиви рядків з білого списку ARRAY_OK (translatable.mjs, 15.12.2026: кімнати Сехемів).
function arrayStringHeaders(headers, tableName) {
  return headers
    .map((h, i) => (h.name ? h : { ...h, name: `_c${i}` }))
    .filter((h) => h.type.string && h.type.array && !h.type.interval && ARRAY_OK.has(`${tableName}.${h.name}`));
}

/**
 * Patch scalar string columns of one German .datc64 file.
 *
 * @param origBytes  Uint8Array/Buffer of the original .datc64
 * @param tableName  e.g. "ClientStrings"
 * @param schema     loaded community schema
 * @param validFor   ValidFor.PoE2
 * @param translate  (sourceStr, ctx) => translatedStr | null   (null/eq => leave as-is)
 * @returns { bytes, stats } or null if the table can't be safely handled
 */
const TAIL_SLACK = { MapPins: new Set(['Name', 'FlavourText']) };

// opts (17.12.2026, macOS): Мак-клієнт читає .datcl64 — ті самі таблиці й розмітка рядків, але рядки UTF-32LE
// (wchar_t 4 байти). Тоді origBytes = .datcl64, opts.valuesFrom = оригінальний .datc64-близнюк (звідти читаємо значення
// й схему: наш читач знає лише UTF-16), opts.enc = 'utf32le'. Термінатор той самий — 4 нульові байти.
const encode = (s, enc) => {
  if (enc !== 'utf32le') return Buffer.from(s, 'utf16le');
  const cps = [...s];
  const b = Buffer.alloc(cps.length * 4);
  cps.forEach((ch, i) => b.writeUInt32LE(ch.codePointAt(0), i * 4));
  return b;
};

export function patchTable(origBytes, tableName, schema, validFor, translate, opts = {}) {
  const enc = opts.enc ?? 'utf16le';
  const src16 = opts.valuesFrom ?? origBytes; // звідки читати значення (UTF-16)
  let headers;
  try {
    headers = importHeaders(tableName, datFileOf(src16), schema, validFor);
  } catch {
    return null; // unknown column type => incomplete schema => skip for safety
  }
  if (!headers) return null;

  const datFile = datFileOf(origBytes);
  const { rowCount, rowLength } = datFile;
  const valFile = opts.valuesFrom ? datFileOf(src16) : datFile;
  if (valFile.rowCount !== rowCount || valFile.rowLength !== rowLength) return null; // близнюки мають збігатися

  // Safety: the schema must describe the row's full width. If the community
  // schema is incomplete/outdated the cumulative offsets would be wrong, so we
  // refuse to touch the table rather than corrupt it.
  const last = headers[headers.length - 1];
  const schemaRowLength = headers.length ? last.offset + getHeaderLength(last, datFile) : 0;
  // 17.12.2026 (PoE2 1.0.0c): GGG дописали колонки в КІНЕЦЬ рядка, а спільнотна схема ще стара. Для таблиць зі списку
  // дозволяємо лишок у кінці рядка й перекладаємо ЛИШЕ колонки на початку (їхні зсуви перевірені витягом: рядки читаються осмислено).
  let onlyCols = null;
  if (schemaRowLength !== rowLength) {
    onlyCols = TAIL_SLACK[tableName];
    if (!onlyCols || rowLength < schemaRowLength) return null;
  }

  let strHeaders = scalarStringHeaders(headers);
  if (onlyCols) strHeaders = strHeaders.filter((h) => onlyCols.has(h.name));
  if (!strHeaders.length && !arrayStringHeaders(headers, tableName).length) return { bytes: Buffer.from(origBytes), stats: { rows: rowCount, columns: 0, changed: 0 } };

  // Pre-read each string column's values (uses the reference reader => correct).
  const columnValues = strHeaders.map((h) => readColumn(h, valFile));

  const newFixed = Buffer.from(datFile.dataFixed); // mutable copy
  const varChunks = [Buffer.from(datFile.dataVariable)]; // [0] keeps the 0xBB magic
  let varLen = datFile.dataVariable.length;
  let changed = 0;

  for (let c = 0; c < strHeaders.length; ++c) {
    const header = strHeaders[c];
    const values = columnValues[c];
    for (let row = 0; row < rowCount; ++row) {
      const src = values[row];
      const out = translate(src, { table: tableName, column: header.name, row });
      if (out == null || out === src) continue;

      const strBuf = Buffer.concat([encode(out, enc), TERMINATOR]);
      const newOffset = varLen;
      varChunks.push(strBuf);
      varLen += strBuf.length;

      const fieldPos = row * rowLength + header.offset;
      newFixed.writeBigUInt64LE(BigInt(newOffset), fieldPos); // low4=offset, high4=0
      changed++;
    }
  }

  // Масиви: нові рядки дописуються в кінець, потім новий масив 8-байтових посилань (незмінені елементи — старі
  // посилання), а в рядку таблиці міняється лише посилання на масив (кількість та сама). Решта байтів — без змін.
  const arrHeaders = onlyCols ? [] : arrayStringHeaders(headers, tableName);
  for (const header of arrHeaders) {
    const values = readColumn(header, valFile);
    const { memsize } = datFile;
    for (let row = 0; row < rowCount; ++row) {
      const arr = values[row];
      if (!arr || !arr.length) continue;
      const fieldPos = row * rowLength + header.offset;
      const oldArrOff = datFile.readerFixed.getUint32(fieldPos + memsize, true);
      const ptrs = arr.map((_, i) => datFile.readerVariable.getUint32(oldArrOff + i * memsize, true));
      let any = false;
      for (let i = 0; i < arr.length; ++i) {
        const out = translate(arr[i], { table: tableName, column: header.name, row, index: i });
        if (out == null || out === arr[i]) continue;
        const strBuf = Buffer.concat([encode(out, enc), TERMINATOR]);
        ptrs[i] = varLen;
        varChunks.push(strBuf);
        varLen += strBuf.length;
        changed++;
        any = true;
      }
      if (!any) continue;
      const arrBuf = Buffer.alloc(arr.length * memsize);
      ptrs.forEach((p, i) => arrBuf.writeBigUInt64LE(BigInt(p), i * memsize));
      const newArrOff = varLen;
      varChunks.push(arrBuf);
      varLen += arrBuf.length;
      newFixed.writeBigUInt64LE(BigInt(newArrOff), fieldPos + memsize);
    }
  }

  const head = Buffer.alloc(4);
  head.writeUInt32LE(rowCount, 0);
  const bytes = Buffer.concat([head, newFixed, ...varChunks]);
  return { bytes, stats: { rows: rowCount, columns: strHeaders.length, changed } };
}

function datFileOf(bytes) {
  return readDatFile('.datc64', bytes instanceof Buffer ? bytes : Buffer.from(bytes));
}

// Re-read a patched file and return scalar string columns as {name: values[]}.
// Used by the round-trip test to prove the writer produced a valid file.
export function readScalarStrings(bytes, tableName, schema, validFor) {
  const datFile = datFileOf(bytes);
  const headers = importHeaders(tableName, datFile, schema, validFor);
  const out = {};
  for (const h of scalarStringHeaders(headers)) out[h.name] = readColumn(h, datFile);
  for (const h of arrayStringHeaders(headers, tableName)) out[h.name] = readColumn(h, datFile).flat();
  return out;
}
