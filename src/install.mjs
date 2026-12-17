// Встановлення українського перекладу Path of Exile 2.
// Працює на Windows та SteamOS/Linux (через Proton/Wine).
import fs from 'fs';
import path from 'path';
import { execSync, spawnSync, spawn } from 'child_process';
import os from 'os';
import { getSteamLibraries, getEpicInstalls, storeOf } from './find.mjs';

const root = path.resolve(import.meta.dirname, '..');
process.chdir(root);

// Журнал поруч зі скриптом: вікно консолі в користувача закривається або губиться,
// а так завжди є що надіслати, коли встановлення не вдалось.
const LOG = path.join(root, 'install.log');
try { fs.writeFileSync(LOG, `== ${new Date().toISOString()} ==\n`); } catch {}
function log(text) {
    try { fs.appendFileSync(LOG, text + '\n'); } catch {}
}

// Запуск з виводом у консоль наживо І хвостом у install.log (13.12.2026, issue #3: у лозі не було причини падіння ApplyPolish).
function runLogged(cmd, args) {
    return new Promise((resolve) => {
        const tail = [];
        const keep = (buf, err) => {
            (err ? process.stderr : process.stdout).write(buf);
            for (const l of buf.toString('utf8').split(/\r?\n/)) if (l.trim()) { tail.push((err ? '! ' : '  ') + l); if (tail.length > 60) tail.shift(); }
        };
        let p;
        try { p = spawn(cmd, args, { stdio: ['inherit', 'pipe', 'pipe'] }); }
        catch (e) { log('  ! не вдалося запустити: ' + e.message); return resolve(1); }
        p.stdout.on('data', (b) => keep(b, false));
        p.stderr.on('data', (b) => keep(b, true));
        p.on('error', (e) => { tail.push('! ' + e.message); });
        p.on('close', (code) => { log('  --- вивід (останні рядки) ---'); tail.forEach(log); log(`  --- код виходу: ${code} ---`); resolve(code ?? 1); });
    });
}

function say(text, color = '0') {
    log(text);
    const colors = {
        'Gray': '\x1b[90m',
        'Red': '\x1b[31m',
        'Cyan': '\x1b[36m',
        'Green': '\x1b[32m',
        '0': '\x1b[0m'
    };
    const c = colors[color] || colors['0'];
    console.log(`${c}${text}${colors['0']}`);
}

function fail(text) {
    say(`\nПОМИЛКА: ${text}`, 'Red');
    process.exit(1);
}

// -----------------------------------------
// Пошук гри
// -----------------------------------------
function findPoe2() {
    if (process.env.POE2_DIR && fs.existsSync(path.join(process.env.POE2_DIR, 'Bundles2', '_.index.bin'))) {
        return process.env.POE2_DIR;
    }
    const parent = path.dirname(root);
    if (fs.existsSync(path.join(parent, 'Bundles2', '_.index.bin'))) {
        return parent; // LBK unpacked into game dir
    }
    const found = [];
    for (const lib of getSteamLibraries()) {
        const p = path.join(lib, 'steamapps', 'common', 'Path of Exile 2');
        if (fs.existsSync(path.join(p, 'Bundles2', '_.index.bin'))) found.push(p);
    }
    for (const e of getEpicInstalls()) found.push(e.dir);
    const uniq = [...new Map(found.map((p) => [path.resolve(p).toLowerCase(), path.resolve(p)])).values()];
    if (uniq.length > 1) {
        // Раніше брали першу Steam-копію мовчки: у кого гра і в Steam, і в Epic, переклад ішов не туди, куди чекали.
        fail('Знайшов кілька копій Path of Exile 2:\n' + uniq.map((p) => `  ${p}  (${storeOf(p) === 'epic' ? 'Epic Games' : 'Steam'})`).join('\n')
            + '\nОберіть одну: у командному рядку set POE2_DIR=<шлях з переліку> і запустіть INSTALL.bat з того ж вікна.\nАбо розпакуйте архів прямо в теку потрібної гри.');
    }
    return uniq[0] ?? null;
}

// -----------------------------------------
// Пошук Oodle (oo2core)
// -----------------------------------------
function walkDirForOodle(dir, depth) {
    if (depth === 0) return null;
    try {
        const entries = fs.readdirSync(dir, { withFileTypes: true });
        for (const entry of entries) {
            if (entry.name.toLowerCase() === 'oo2core_9_win64.dll') {
                return path.join(dir, entry.name);
            }
            if (entry.isDirectory()) {
                const found = walkDirForOodle(path.join(dir, entry.name), depth - 1);
                if (found) return found;
            }
        }
    } catch {}
    return null;
}

function findOodle(gameDir) {
    // Найпевніше місце — тека самої гри: oo2core_9_win64.dll лежить поруч з PathOfExile.exe.
    // Раніше туди не дивились, і в кого гра стоїть не в стандартній теці Steam/Epic, пошук марно обходив диски й падав.
    const opts = [process.env.POE2_OODLE, path.join(root, 'oo2core_9_win64.dll'),
                  gameDir && path.join(gameDir, 'oo2core_9_win64.dll')];
    for (const o of opts) {
        if (o && fs.existsSync(o)) return o;
    }

    say('  Шукаю oo2core серед ваших ігор (може зайняти хвилину)...', 'Gray');
    let gameRoots = [];
    for (const lib of getSteamLibraries()) {
        gameRoots.push(path.join(lib, 'steamapps', 'common'));
    }
    // Drives
    for (let i = 65; i <= 90; i++) {
        const drive = String.fromCharCode(i) + ':\\';
        if (fs.existsSync(drive)) {
            gameRoots.push(path.join(drive, 'Program Files', 'Epic Games'));
            gameRoots.push(path.join(drive, 'Epic Games'));
            gameRoots.push(path.join(drive, 'Games'));
            gameRoots.push(path.join(drive, 'XboxGames'));
        }
    }

    gameRoots = [...new Set(gameRoots)].filter(r => fs.existsSync(r));
    for (const rootDir of gameRoots) {
        try {
            const games = fs.readdirSync(rootDir, { withFileTypes: true });
            for (const g of games) {
                if (g.isDirectory()) {
                    const hit = walkDirForOodle(path.join(rootDir, g.name), 4);
                    if (hit) return hit;
                }
            }
        } catch {}
    }
    return null;
}

// -----------------------------------------
// Wine/Proton detection & Config
// -----------------------------------------
function isWine() {
    if (process.env.WINEPREFIX || process.env.WINEUSERNAME) return true;
    try {
        execSync('reg query "HKLM\\Software\\Wine"', { stdio: 'ignore' });
        return true;
    } catch {
        return false;
    }
}

// Справжня тека «Документи»: її часто перенесено в OneDrive (C:\\Users\\…\\OneDrive\\Документи) — 13.12.2026, у Дена так і було.
function documentsDirs() {
    const out = [];
    try {
        const r = execSync('powershell -NoProfile -Command "[Console]::OutputEncoding=[Text.Encoding]::UTF8; [Environment]::GetFolderPath(\'MyDocuments\')"',
            { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout: 15000 }).trim();
        if (r) out.push(r);
    } catch {}
    const h = os.homedir();
    for (const d of ['Documents', path.join('OneDrive', 'Documents'), path.join('OneDrive', 'Документи'), path.join('OneDrive', 'Dokumenty')]) out.push(path.join(h, d));
    return [...new Set(out)];
}

function getConfigPath(gamePath) {
    const cands = documentsDirs().map((d) => path.join(d, 'My Games', 'Path of Exile 2', 'poe2_production_Config.ini'));
    let p = cands.find((c) => fs.existsSync(c)) ?? cands[0];
    if (isWine()) {
        // Proton path: <steam_library>/steamapps/compatdata/2694490/pfx/drive_c/users/steamuser/Documents/My Games/Path of Exile 2/poe2_production_Config.ini
        // gamePath is typically <steam_library>/steamapps/common/Path of Exile 2
        const steamLib = path.dirname(path.dirname(path.dirname(gamePath)));
        const protonConfig = path.join(steamLib, 'steamapps', 'compatdata', '2694490', 'pfx', 'drive_c', 'users', 'steamuser', 'Documents', 'My Games', 'Path of Exile 2', 'poe2_production_Config.ini');
        if (fs.existsSync(protonConfig)) {
            return protonConfig;
        }
    }
    return p;
}

// -----------------------------------------
// Main Installation
// -----------------------------------------
say('== Український переклад Path of Exile 2 ==', 'Cyan');
// версія українізатора й збірка гри, під яку його зроблено — у лог (issue #3: з логу не було видно, яку версію ставили)
let ver = {};
try { ver = JSON.parse(fs.readFileSync(path.join(root, 'translations', 'version.json'), 'utf8')); } catch {}
say(`Українізатор ${ver.release ?? '?'} (${ver.date ?? '?'}), зроблено під гру ${ver.game_version ?? '?'}, Steam build ${ver.game_steam_build ?? '?'}`, 'Gray');

say('Крок 1/7: Пошук гри...');
const game = findPoe2();
if (!game) {
    fail("Не знайшов Path of Exile 2. Задайте шлях: set POE2_DIR=D:\\...\\Path of Exile 2 та запустіть INSTALL.bat знову.");
}
const store = storeOf(game);
say(`  Знайдено: ${game}${store === 'epic' ? ' (Epic Games)' : store === 'steam' ? ' (Steam)' : ''}`);
if (store === 'epic') {
    const e = getEpicInstalls().find((x) => path.resolve(x.dir).toLowerCase() === path.resolve(game).toLowerCase());
    if (e?.version) say(`  Гра: Epic ${e.version}`);
}
// збірка встановленої гри — з appmanifest Steam (steamapps\\appmanifest_2694490.acf поруч із common)
try {
    const acf = fs.readFileSync(path.join(game, '..', '..', 'appmanifest_2694490.acf'), 'utf8');
    const bid = (acf.match(/"buildid"\s+"(\d+)"/) || [])[1];
    if (bid) {
        say(`  Гра: Steam build ${bid}`);
        if (ver.game_steam_build && String(ver.game_steam_build) !== bid) {
            say(`  Увага: українізатор зроблено під build ${ver.game_steam_build}, а гра — build ${bid}. Якщо гру оновили, візьміть найновішу версію перекладу.`, 'Red');
        }
    }
} catch { log('  (збірку гри не прочитав: нема appmanifest)'); }

try {
    const tasklist = execSync('tasklist /FI "IMAGENAME eq PathOfExile*" /NH', { stdio: 'pipe' }).toString();
    if (tasklist.toLowerCase().includes('pathofexile')) {
        fail('Гра запущена. Закрийте Path of Exile 2 і запустіть INSTALL.bat знову.');
    }
} catch {}

say('Крок 2/7: Перевірка середовища...');
if (isWine()) say('  Середовище: Wine / Proton (Linux/SteamOS)');
else say('  Середовище: Windows');

say('Крок 3/7: Пошук oo2core_9_win64.dll...');
const bin = path.join(root, 'bin');
const injectExe = path.join(bin, 'ApplyPolish.exe');
if (!fs.existsSync(injectExe)) {
    fail('Немає bin\\ApplyPolish.exe — завантажте повний архів релізу, а не лише код.');
}
const dllOut = path.join(bin, 'oo2core.dll');
if (!fs.existsSync(dllOut)) {
    const found = findOodle(game);
    if (!found) {
        fail(`Не знайшов oo2core_9_win64.dll. Найпростіше — встановити переклад через LBK Launcher (там усе вкладено).\nАбо скопіюйте oo2core_9_win64.dll (є в теці Binaries\\Win64 ігор на Unreal Engine 4/5) сюди:\n  ${root}\nі запустіть INSTALL.bat знову.`);
    }
    say(`  Знайдено: ${found}`);
    fs.copyFileSync(found, dllOut);
} else {
    say('  Знайдено локальний oo2core.dll');
}
// яка саме бібліотека Oodle (issue #3: «локальний oo2core» міг лишитись з іншої гри чи старого встановлення)
try {
    const buf = fs.readFileSync(dllOut);
    const sha = (await import('crypto')).createHash('sha256').update(buf).digest('hex').toUpperCase();
    log(`  oo2core: ${dllOut}, ${buf.length} байт, SHA-256 ${sha}`);
    if (sha !== '6F5D41A7892EA6B2DB420F2458DAD2F84A63901C9A93CE9497337B16C195F457') {
        say('  Увага: oo2core.dll інший, ніж той, з яким ми перевіряли (Oodle 2.9, 637 952 байти). Якщо запис у гру не вдасться — візьміть версію з LBK Launcher.', 'Gray');
    }
} catch {}

say('Крок 4/7: Перевірка залежностей...');
if (!fs.existsSync(path.join(root, 'node_modules', 'pathofexile-dat'))) {
    say('  Встановлюю npm-залежності...', 'Gray');
    const npm = os.platform() === 'win32' ? 'npm.cmd' : 'npm';
    const res = spawnSync(npm, ['install', '--omit=dev', '--no-audit', '--no-fund'], { stdio: 'inherit' });
    if (res.status !== 0) {
        fail('npm install не вдався. Перевірте інтернет і спробуйте ще раз.');
    }
}

say('Крок 5/7: Підготовка файлів перекладу...');
process.env.POE2_DIR = game;
const applyMjs = path.join(root, 'src', 'apply.mjs');
const nodeExe = path.join(root, 'node', 'node.exe');
const execNode = fs.existsSync(nodeExe) ? nodeExe : process.execPath;
const resApply = await runLogged(execNode, [applyMjs]);
if (resApply !== 0) {
    fail('Не вдалося підготувати файли перекладу (див. повідомлення вище).');
}

say('Крок 6/7: Запис у гру (ApplyPolish)...');
const staging = path.join(root, 'out', 'staging');

function hasFiles(dir) {
    if (!fs.existsSync(dir)) return false;
    const entries = fs.readdirSync(dir, { withFileTypes: true });
    for (const e of entries) {
        if (e.isDirectory()) {
            if (hasFiles(path.join(dir, e.name))) return true;
        } else {
            return true;
        }
    }
    return false;
}

// Бекап для видалення без лаунчера (17.12.2026): ApplyPolish не чіпає бандли гри — пише новий Bundles2\LibGGPK3\*.bundle.bin
// і переписує лише Bundles2\_.index.bin. Тож видалення = повернути індекс + прибрати LibGGPK3 + повернути субтитри роликів.
// Індекс копіюємо, лише коли він ще не наш (гра чиста або щойно оновилась); state.applied — sha256 індексу після нашого запису.
const B = await import('./backup.mjs');
const BK = B.backupDir(game);
const indexPath = B.indexFile(game);
let bkState = B.readState(game);
const indexNow = B.sha256File(indexPath);
if (bkState.applied === indexNow) {
    log('  Індекс уже наш (бекап від попереднього встановлення лишається).');
} else if (await B.liveIsTranslated(game)) {
    // переклад стоїть від версії без бекапу (до 2.0.9) — чистого індексу взяти нізвідки
    bkState = { original: null, applied: null, store, date: new Date().toISOString() };
    B.writeState(game, bkState);
    say('  Переклад уже стоїть від старої версії: бекапу оригіналу нема, видалення — через перевірку файлів гри в лаунчері.', 'Gray');
} else {
    fs.mkdirSync(BK, { recursive: true });
    fs.copyFileSync(indexPath, path.join(BK, '_.index.bin'));
    bkState = { original: indexNow, applied: null, store, date: new Date().toISOString() };
    B.writeState(game, bkState);
    say('  Збережено оригінальний індекс гри (для видалення перекладу).', 'Gray');
}

if (!hasFiles(staging)) {
    say('  Усі файли вже перекладені (немає нових змін для запису).');
} else {
    const resInject = await runLogged(injectExe, [
        path.join(game, 'Bundles2', '_.index.bin'),
        staging
    ]);
    if (resInject !== 0) {
        fail('Запис у гру не вдався. Відкотити: запустіть INSTALL.bat /uninstall' + (store === 'epic'
            ? ' або в Epic Games: Бібліотека -> Path of Exile 2 -> ... -> Керувати -> Перевірити.'
            : ' або Steam: Перевірити цілісність файлів гри.'));
    }
}
if (bkState.original) { bkState.applied = B.sha256File(indexPath); B.writeState(game, bkState); }

// Субтитри роликів-переходів лежать поза бандлами (Art/Videos/*_EN.srt): текст наш, таймінг з файлу гри.
// Кількість реплік не збіглась (гру оновили) — файл не чіпаємо, ролик лишиться англійською.
try {
    const vids = JSON.parse(fs.readFileSync(path.join(root, 'translations', 'videos_uk.json'), 'utf8'));
    let ok = 0, total = 0;
    for (const [name, lines] of Object.entries(vids)) {
        total++;
        const file = path.join(game, 'Art', 'Videos', `${name}_EN.srt`);
        if (!fs.existsSync(file)) continue;
        const cues = fs.readFileSync(file, 'utf8').replace(/^﻿/, '').replace(/\r/g, '').trim().split(/\n\s*\n/);
        if (cues.length !== lines.length) { log(`  srt ${name}: реплік ${cues.length}, у перекладі ${lines.length} — пропущено`); continue; }
        // оригінал субтитрів — у бекап, якщо файл ще англійський (без кирилиці)
        if (!B.hasCyrillic(cues.join(''))) {
            const srtBk = path.join(BK, 'Videos', `${name}_EN.srt`);
            fs.mkdirSync(path.dirname(srtBk), { recursive: true });
            fs.copyFileSync(file, srtBk);
        }
        const out = cues.map((c, i) => { const l = c.split('\n'); return [l[0], l[1], ...lines[i]].join('\r\n'); });
        fs.writeFileSync(file, '﻿' + out.join('\r\n\r\n') + '\r\n', 'utf8');
        ok++;
    }
    say(`  Субтитри роликів: ${ok} з ${total}.`);
} catch (e) {
    say(`  Субтитри роликів пропущено: ${e.message}`, 'Cyan');
}

say('Крок 7/7: Налаштування мови...');
const configPath = getConfigPath(game);
if (fs.existsSync(configPath)) {
    let text = fs.readFileSync(configPath, 'utf8');
    if (/^language=(?!en\s*$)\S+/m.test(text)) {
        text = text.replace(/^language=\S+/m, 'language=en');
        fs.writeFileSync(configPath, '\uFEFF' + text.replace(/^\uFEFF/, ''), 'utf8');
        say('  Мову гри перемкнено на English (переклад записано поверх англійської).');
    } else {
        say('  Мова гри вже налаштована на English.');
    }
} else {
    say(`  УВАГА: Конфігураційний файл гри не знайдено (${configPath}). Якщо переклад не з'явиться, оберіть English у налаштуваннях гри.`, 'Cyan');
}

say('\nГотово! Запустіть гру (мова в налаштуваннях — English).', 'Green');
say('Після кожного оновлення гри запускайте INSTALL.bat знову.', 'Gray');
say('Видалити переклад: INSTALL.bat /uninstall (або «Видалити» в LBK Launcher).', 'Gray');
