#!/bin/bash
# Український переклад Path of Exile 2 для macOS (Steam). Подвійний клік або: bash install.command
# Кладе готові файли перекладу (індекс, бандл, субтитри роликів) у теку гри. Оригінали — у <гра>/poe2ua_backup,
# видалення: uninstall.command. Працює лише з тією версією гри, під яку зібрано архів (manifest.txt).
cd "$(dirname "$0")" || exit 1
HERE="$(pwd)"
# LBK Launcher запускає цей файл і для видалення: install.command /uninstall /SILENT /silent
case "$1" in [/-][Uu][Nn][Ii][Nn][Ss][Tt][Aa][Ll][Ll]) exec /bin/bash "$HERE/uninstall.command" "$@";; esac
# пауза лише у вікні Терміналу (подвійний клік); з LBK — без неї
pause() { [ -t 1 ] && { echo; read -r -p "Натисніть Enter, щоб закрити..." _ 2>/dev/null </dev/tty; }; return 0; }
LOG="$HERE/install.log"
: > "$LOG"
say() { echo "$*"; echo "$*" >> "$LOG"; }
fail() { say ""; say "ПОМИЛКА: $*"; say "Журнал: $LOG"; pause; exit 1; }
val() { grep "^$1=" "$HERE/manifest.txt" | head -1 | cut -d= -f2-; }
sha() { shasum -a 256 "$1" | cut -d' ' -f1; }

say "== Український переклад Path of Exile 2 для macOS =="
[ -f "$HERE/manifest.txt" ] || fail "Нема manifest.txt — розпакуйте архів повністю."
BASE=$(val base_index); APPLIED=$(val applied_index)
say "Переклад $(val release), під гру $(val game_version) (індекс ${BASE:0:12})"

# 1. Пошук гри: POE2_DIR, тека над архівом (якщо розпаковано в гру), бібліотеки Steam
cands=()
[ -n "$POE2_DIR" ] && cands+=("$POE2_DIR")
cands+=("$(dirname "$HERE")")
VDF="$HOME/Library/Application Support/Steam/steamapps/libraryfolders.vdf"
if [ -f "$VDF" ]; then
  while IFS= read -r lib; do cands+=("$lib/steamapps/common/Path of Exile 2"); done \
    < <(grep '"path"' "$VDF" | sed -E 's/.*"path"[[:space:]]+"([^"]+)".*/\1/')
fi
cands+=("$HOME/Library/Application Support/Steam/steamapps/common/Path of Exile 2")
found=()
for c in "${cands[@]}"; do
  [ -f "$c/Bundles2/_.index.bin" ] || continue
  dup=0; for f in "${found[@]}"; do [ "$f" = "$c" ] && dup=1; done
  [ $dup = 0 ] && found+=("$c")
done
[ ${#found[@]} -eq 0 ] && fail "Не знайшов Path of Exile 2. Задайте шлях: POE2_DIR=\"/шлях/до/Path of Exile 2\" bash install.command"
if [ -n "$POE2_DIR" ] && [ -f "$POE2_DIR/Bundles2/_.index.bin" ]; then GAME="$POE2_DIR"
elif [ -f "$(dirname "$HERE")/Bundles2/_.index.bin" ]; then GAME="$(dirname "$HERE")"  # розпаковано в теку гри (LBK)
elif [ ${#found[@]} -gt 1 ]; then
  say "Знайшов кілька копій гри:"; i=1; for f in "${found[@]}"; do say "  $i) $f"; i=$((i+1)); done
  [ -t 1 ] || fail "Кілька копій гри: розпакуйте архів у теку потрібної гри або задайте POE2_DIR."
  read -r -p "Номер копії: " n </dev/tty
  GAME="${found[$((n-1))]}"; [ -n "$GAME" ] || fail "Не обрано копію."
else GAME="${found[0]}"; fi
say "Гра: $GAME"

pgrep -f "PathOfExileClient.app" >/dev/null && fail "Гра запущена. Закрийте Path of Exile 2 і запустіть знову."

# 2. Чи та версія гри
IDX="$GAME/Bundles2/_.index.bin"; BK="$GAME/poe2ua_backup"
NOW=$(sha "$IDX")
if [ "$NOW" = "$APPLIED" ]; then
  say "Переклад цієї версії вже стоїть — перезаписую файли."
elif [ "$NOW" = "$BASE" ]; then
  mkdir -p "$BK/Videos" || fail "Не можу створити $BK"
  cp "$IDX" "$BK/_.index.bin" || fail "Не вдалось зберегти оригінальний індекс."
  for f in "$HERE"/files/Art/Videos/*.srt; do b=$(basename "$f"); [ -f "$GAME/Art/Videos/$b" ] && cp "$GAME/Art/Videos/$b" "$BK/Videos/$b"; done
  printf 'original=%s\napplied=%s\n' "$BASE" "$APPLIED" > "$BK/state.txt"
  say "Збережено оригінальні файли гри: $BK"
elif [ -f "$BK/state.txt" ] && [ "$NOW" = "$(grep '^applied=' "$BK/state.txt" | cut -d= -f2)" ] && [ "$(sha "$BK/_.index.bin")" = "$BASE" ]; then
  say "Стоїть попередня версія перекладу — оновлюю. Збережені оригінали гри лишаються: $BK"
elif [ -f "$BK/state.txt" ]; then
  fail "Гру оновлено після встановлення перекладу, а цей архів зроблено під іншу версію. Спершу: Steam -> Path of Exile 2 -> Властивості -> Встановлені файли -> Перевірити цілісність файлів гри; потім візьміть переклад під нову версію гри."
else
  fail "Версія гри не та, під яку зроблено цей архів (індекс ${NOW:0:12}, потрібен ${BASE:0:12}). Оновіть гру в Steam або візьміть новішу версію перекладу: https://github.com/d3n0at/poe2-ukrainian/releases"
fi

# 3. Запис: спершу бандли, індекс останнім (тоді гра або стара, або вже з перекладом)
mkdir -p "$GAME/Bundles2/LibGGPK3"
( cd "$HERE/files" && find . -type f ! -name '_.index.bin' ) | while IFS= read -r rel; do
  rel="${rel#./}"; mkdir -p "$GAME/$(dirname "$rel")"
  cp "$HERE/files/$rel" "$GAME/$rel.tmp" && mv -f "$GAME/$rel.tmp" "$GAME/$rel" || echo "FAIL $rel" >> "$LOG"
done
grep -q '^FAIL' "$LOG" && fail "Не всі файли записано (див. журнал)."
cp "$HERE/files/Bundles2/_.index.bin" "$IDX.tmp" && mv -f "$IDX.tmp" "$IDX" || fail "Не вдалось записати індекс."
[ -f "$BK/_.index.bin" ] && printf 'original=%s\napplied=%s\n' "$BASE" "$APPLIED" > "$BK/state.txt"

# 4. Перевірка: контрольні суми всіх файлів
bad=0
while read -r h rel; do
  [ -z "$rel" ] && continue
  [ "$(sha "$GAME/$rel")" = "$h" ] || { say "  не збіглось: $rel"; bad=1; }
done < "$HERE/SHA256SUMS"
[ $bad = 0 ] || fail "Файли записались з помилкою. Видаліть переклад (uninstall.command) і спробуйте ще раз."

# 5. Мова гри — English (переклад записано поверх англійської)
CFG="$GAME/Preferences/poe2_production_Config.ini"
if [ -f "$CFG" ] && grep -Eq '^language=' "$CFG" && ! grep -Eq '^language=en[[:space:]]*$' "$CFG"; then
  sed -i '' -E 's/^language=.*/language=en/' "$CFG" && say "Мову гри перемкнено на English."
fi

say ""; say "Готово! Запустіть гру (мова — English)."
say "Видалити переклад: uninstall.command (або «Видалити» в LBK Launcher). Після оновлення гри візьміть нову версію перекладу."
pause
exit 0
