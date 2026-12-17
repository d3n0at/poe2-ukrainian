// Видалення українського перекладу Path of Exile 2 (INSTALL.bat /uninstall; так само викликає LBK Launcher).
// Є свіжий бекап → повертаємо оригінальний індекс, прибираємо Bundles2\LibGGPK3 і повертаємо субтитри роликів.
// Бекапу нема або гру вже оновили → перевірка файлів через лаунчер (Steam сам; Epic — підказка гравцю).
import fs from 'fs';
import path from 'path';
import { spawnSync, execSync } from 'child_process';
import * as B from './backup.mjs';
import { getSteamLibraries, getEpicInstalls } from './find.mjs';

const root = path.resolve(import.meta.dirname, '..');
const LOG = path.join(root, 'uninstall.log');
try { fs.writeFileSync(LOG, `== ${new Date().toISOString()} ==\n`); } catch {}
const say = (t) => { console.log(t); try { fs.appendFileSync(LOG, t + '\n'); } catch {} };

function findGame() {
    for (const p of [process.env.POE2_DIR, path.dirname(root)]) {
        if (p && fs.existsSync(B.indexFile(p))) return p;
    }
    // архів з GitHub розпаковано поза грою: беремо копію, де лежить наш бекап
    const all = [...getSteamLibraries().map((l) => path.join(l, 'steamapps', 'common', 'Path of Exile 2')),
                 ...getEpicInstalls().map((e) => e.dir)];
    const ours = all.filter((p) => fs.existsSync(path.join(B.backupDir(p), 'state.json')));
    if (ours.length > 1) {
        console.error('Переклад стоїть у кількох копіях гри: ' + ours.join(', ') + '. Задайте POE2_DIR і запустіть знову.');
        process.exit(1);
    }
    return ours[0] ?? null;
}

const game = findGame();
if (!game) { say('Не знайшов гру з нашим перекладом (тека перекладу не в теці гри, POE2_DIR не задано) — нічого не змінено.'); process.exit(0); }
try {
    const t = execSync('tasklist /FI "IMAGENAME eq PathOfExile*" /NH', { stdio: 'pipe' }).toString();
    if (t.toLowerCase().includes('pathofexile')) {
        console.error('Гра запущена. Закрийте Path of Exile 2 і видаліть переклад знову.');
        process.exit(1);
    }
} catch {}
const epic = fs.existsSync(path.join(game, 'PathOfExileEGS.exe'));
say(`Гра: ${game}${epic ? ' (Epic Games)' : ''}`);

const st = B.readState(game);
const bkIndex = path.join(B.backupDir(game), '_.index.bin');
const now = B.sha256File(B.indexFile(game));

if (st.original && st.applied === now && fs.existsSync(bkIndex) && B.sha256File(bkIndex) === st.original) {
    fs.copyFileSync(bkIndex, B.indexFile(game));
    fs.rmSync(path.join(game, 'Bundles2', 'LibGGPK3'), { recursive: true, force: true });
    let srt = 0;
    const vdir = path.join(B.backupDir(game), 'Videos');
    if (fs.existsSync(vdir)) {
        for (const f of fs.readdirSync(vdir)) { fs.copyFileSync(path.join(vdir, f), path.join(game, 'Art', 'Videos', f)); srt++; }
    }
    fs.rmSync(B.backupDir(game), { recursive: true, force: true });
    say(`Переклад видалено: індекс гри відновлено, субтитрів роликів повернуто: ${srt}.`);
    process.exit(0);
}

// бекап не підходить: гру оновили після встановлення або переклад ставила стара версія без бекапу
say(st.original ? 'Гру оновлено після встановлення перекладу: бекап застарів.' : 'Бекапу оригіналу нема (переклад ставила версія до 2.0.9).');
if (epic) {
    say('Щоб повернути англійські файли: Epic Games -> Бібліотека -> Path of Exile 2 -> ... -> Керувати -> Перевірити.');
} else {
    spawnSync('cmd', ['/c', 'start', '', 'steam://validate/2694490'], { stdio: 'ignore' });
    say('Запущено перевірку цілісності файлів у Steam — вона поверне англійські файли.');
}
fs.rmSync(B.backupDir(game), { recursive: true, force: true });
process.exit(0);
