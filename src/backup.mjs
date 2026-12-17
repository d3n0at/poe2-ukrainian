// Бекап і відкат перекладу без лаунчера (17.12.2026, перевірено на Steam і Epic).
// ApplyPolish не чіпає бандли гри: пише новий Bundles2\LibGGPK3\*.bundle.bin і переписує лише Bundles2\_.index.bin.
// Отже видалення = повернути оригінальний індекс + прибрати LibGGPK3 + повернути англійські субтитри роликів.
import fs from 'fs';
import path from 'path';
import { createHash } from 'crypto';

export const backupDir = (game) => path.join(game, 'poe2ua_backup');
const stateFile = (game) => path.join(backupDir(game), 'state.json');
export const indexFile = (game) => path.join(game, 'Bundles2', '_.index.bin');
export const sha256File = (p) => createHash('sha256').update(fs.readFileSync(p)).digest('hex');

export function readState(game) {
    try { return JSON.parse(fs.readFileSync(stateFile(game), 'utf8')); } catch { return {}; }
}
export function writeState(game, st) {
    fs.mkdirSync(backupDir(game), { recursive: true });
    fs.writeFileSync(stateFile(game), JSON.stringify(st, null, 1));
}

// Чи в грі зараз наш переклад: англійська ClientStrings (UTF-16) з нашим «Увійти» або тисячами ї/є/ґ.
// Не просто «кирилиця»: чиста гра має її і в .csd (блок усіх мов), і в ClientStrings (назви мов) — перевірено 17.12.2026:
// чиста Steam — «Увійти» нема, ї/є/ґ 1 раз; перекладена Epic — «Увійти» є, ї/є/ґ 4277 разів.
export async function liveIsTranslated(game) {
    const { makeLoader } = await import('./vendor/loader.mjs');
    const loader = await makeLoader(game);
    const buf = await loader.tryGetFileContents('Data/Balance/ClientStrings.datc64');
    if (!buf) return false;
    const s = Buffer.from(buf).toString('utf16le');
    return s.includes('Увійти') || (s.match(/[їєґЇЄҐ]/g) || []).length > 100;
}

// субтитри роликів англійські — кирилиці в чистих .srt нема (перевірено на 6 файлах Steam)
export const hasCyrillic = (s) => /[А-ЯІЇЄҐа-яіїєґ]/.test(s);
