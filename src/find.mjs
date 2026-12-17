// Пошук копій Path of Exile 2: бібліотеки Steam і Epic Games (спільне для install.mjs і uninstall.mjs).
import fs from 'fs';
import path from 'path';
import os from 'os';
import { execSync } from 'child_process';

export function getSteamLibraries() {
    const libs = new Set();
    try {
        const out = execSync('reg query "HKCU\\SOFTWARE\\Valve\\Steam" /v SteamPath', { stdio: 'pipe' }).toString();
        const match = out.match(/SteamPath\s+REG_SZ\s+(.+)/);
        if (match) libs.add(match[1].trim().replace(/\\\\/g, '\\'));
    } catch {}

    const list = Array.from(libs);
    for (const steam of list) {
        const vdf = path.join(steam, 'steamapps', 'libraryfolders.vdf');
        if (fs.existsSync(vdf)) {
            try {
                const text = fs.readFileSync(vdf, 'utf8');
                const matches = text.matchAll(/"path"\s+"([^"]+)"/g);
                for (const m of matches) {
                    libs.add(m[1].replace(/\\\\/g, '\\'));
                }
            } catch {}
        }
    }
    return Array.from(libs);
}

// Epic Games: новий лаунчер (EGL v2) веде журнал %LOCALAPPDATA%\com.epicgames.eglv2\installations.jsonl
// (останній запис за installationId перемагає), старий — ProgramData\Epic\EpicGamesLauncher\Data\Manifests\*.item.
// 17.12.2026: перевірено на PoE2 з Epic (W:\epic\PathOfExile2, exe PathOfExileEGS.exe).
export function getEpicInstalls() {
    const dirs = [];
    try {
        const local = process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local');
        const jsonl = path.join(local, 'com.epicgames.eglv2', 'installations.jsonl');
        const last = new Map();
        for (const line of fs.readFileSync(jsonl, 'utf8').split('\n')) {
            try { const r = JSON.parse(line); if (r.installationId) last.set(r.installationId, r); } catch {}
        }
        for (const r of last.values()) {
            if (r.complete && !r.deleted && r.dir) dirs.push({ dir: r.dir, version: r.version });
        }
    } catch {}
    try {
        const pd = process.env.ProgramData || 'C:\\ProgramData';
        const man = path.join(pd, 'Epic', 'EpicGamesLauncher', 'Data', 'Manifests');
        for (const f of fs.readdirSync(man).filter((f) => f.endsWith('.item'))) {
            try { const m = JSON.parse(fs.readFileSync(path.join(man, f), 'utf8')); if (m.InstallLocation) dirs.push({ dir: m.InstallLocation, version: m.AppVersionString }); } catch {}
        }
    } catch {}
    return dirs.filter((d) => fs.existsSync(path.join(d.dir, 'PathOfExileEGS.exe')) && fs.existsSync(path.join(d.dir, 'Bundles2', '_.index.bin')));
}

export function storeOf(dir) {
    if (fs.existsSync(path.join(dir, 'PathOfExileEGS.exe'))) return 'epic';
    if (fs.existsSync(path.join(dir, 'PathOfExileSteam.exe'))) return 'steam';
    return 'other';
}

