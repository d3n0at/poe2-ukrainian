#!/bin/bash
# Видалення українського перекладу Path of Exile 2 на macOS: повертає оригінальні файли з <гра>/poe2ua_backup.
cd "$(dirname "$0")" || exit 1
HERE="$(pwd)"
say() { echo "$*"; }
# пауза лише у вікні Терміналу; LBK запускає без неї (аргументи /uninstall /SILENT /silent)
pause() { [ -t 1 ] && { echo; read -r -p "Натисніть Enter, щоб закрити..." _ 2>/dev/null </dev/tty; }; return 0; }
sha() { shasum -a 256 "$1" | cut -d' ' -f1; }

cands=()
[ -n "$POE2_DIR" ] && cands+=("$POE2_DIR")
cands+=("$(dirname "$HERE")")
VDF="$HOME/Library/Application Support/Steam/steamapps/libraryfolders.vdf"
if [ -f "$VDF" ]; then
  while IFS= read -r lib; do cands+=("$lib/steamapps/common/Path of Exile 2"); done \
    < <(grep '"path"' "$VDF" | sed -E 's/.*"path"[[:space:]]+"([^"]+)".*/\1/')
fi
GAME=""
for c in "${cands[@]}"; do [ -f "$c/poe2ua_backup/state.txt" ] && { GAME="$c"; break; }; done
[ -z "$GAME" ] && { say "Переклад не знайдено (нема poe2ua_backup у теці гри) — нічого не змінено."; pause; exit 0; }
say "Гра: $GAME"
pgrep -f "PathOfExileClient.app" >/dev/null && { say "Гра запущена. Закрийте Path of Exile 2 і запустіть знову."; pause; exit 1; }

BK="$GAME/poe2ua_backup"
ORIG=$(grep '^original=' "$BK/state.txt" | cut -d= -f2); APPLIED=$(grep '^applied=' "$BK/state.txt" | cut -d= -f2)
NOW=$(sha "$GAME/Bundles2/_.index.bin")
if [ "$NOW" = "$APPLIED" ] && [ "$(sha "$BK/_.index.bin")" = "$ORIG" ]; then
  cp "$BK/_.index.bin" "$GAME/Bundles2/_.index.bin.tmp" && mv -f "$GAME/Bundles2/_.index.bin.tmp" "$GAME/Bundles2/_.index.bin"
  for f in "$BK"/Videos/*.srt; do [ -f "$f" ] && cp "$f" "$GAME/Art/Videos/"; done
  rm -rf "$GAME/Bundles2/LibGGPK3" "$BK"
  rm -f "$HERE/install.log"
  say "Переклад видалено: оригінальні файли гри повернуто."
else
  rm -rf "$BK"; rm -f "$HERE/install.log"
  say "Гру оновлено після встановлення перекладу — збережені файли вже застарі."
  say "Поверніть англійські файли: Steam -> Path of Exile 2 -> Властивості -> Встановлені файли -> Перевірити цілісність файлів гри."
  open "steam://validate/2694490" 2>/dev/null
fi
pause
exit 0
