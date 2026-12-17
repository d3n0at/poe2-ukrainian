// Звірка .datcl64 (UTF-32, macOS) з .datc64 (UTF-16) у ВСТАНОВЛЕНІЙ грі: кожна рядкова колонка кожного рядка має збігатися.
//   POE2_DIR=<гра> node src/test_datcl.mjs [Таблиця ...]
import { loadSchema, ValidFor, POE2_LANG_PATH } from './vendor/schema.mjs';
import { makeLoader } from './vendor/loader.mjs';
import { readDatFile, readColumn } from './vendor/poedat.mjs';
import { importHeaders } from './vendor/schema.mjs';

const game = process.env.POE2_DIR;
const schema = await loadSchema();
const L = await makeLoader(game);
const only = new Set(process.argv.slice(2));
const u32 = (dv, off) => { let s = ''; for (let p = off; p + 4 <= dv.byteLength; p += 4) { const c = dv.getUint32(p, true); if (!c) break; s += String.fromCodePoint(c); } return s; };
let tables = 0, cells = 0, bad = 0, uk = 0;
for (const t of schema.tables) {
  if (!(t.validFor & ValidFor.PoE2) || (only.size && !only.has(t.name)) || !t.columns.some((c) => c.type === 'string')) continue;
  const p = `${POE2_LANG_PATH.English}/${t.name}`;
  const a = await L.tryGetFileContents(p + '.datc64'), b = await L.tryGetFileContents(p + '.datcl64');
  if (!a || !b) continue;
  const fa = readDatFile('.datc64', Buffer.from(a)), fb = readDatFile('.datc64', Buffer.from(b));
  let headers; try { headers = importHeaders(t.name, fa, schema, ValidFor.PoE2); } catch { continue; }
  if (!headers || fa.rowLength !== fb.rowLength) continue;
  const last = headers[headers.length - 1]; if (!last) continue;
  tables++;
  for (const h of headers.filter((x) => x.type.string && !x.type.array && !x.type.interval)) {
    let vals; try { vals = readColumn(h, fa); } catch { continue; }
    for (let r = 0; r < fa.rowCount; r++) {
      const off = fb.readerFixed.getUint32(r * fb.rowLength + h.offset, true);
      const v = u32(fb.readerVariable, off);
      cells++;
      if (v !== vals[r]) { if (bad++ < 10) console.log('НЕ ЗБІГ', t.name, h.name, r, JSON.stringify(vals[r]).slice(0, 60), '≠', JSON.stringify(v).slice(0, 60)); }
      else if (/[іїєґІЇЄҐ]/.test(v)) uk++;
    }
  }
}
console.log(`таблиць ${tables}, клітинок ${cells}, не збіглось ${bad}, з українськими літерами ${uk}`);
process.exit(bad ? 1 : 0);
