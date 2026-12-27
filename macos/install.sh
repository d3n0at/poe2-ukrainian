#!/bin/bash
# Точка входу для LBK Launcher: він запускає на macOS лише .sh/.run/.bin, а .command просто копіює.
# Встановлення: install.sh; видалення: install.sh /uninstall /SILENT /silent
[ "$(uname)" = Darwin ] || { echo "Цей архів лише для macOS. На Linux / Steam Deck потрібен Windows-архів (Proton)." >&2; exit 1; }
exec /bin/bash "$(cd "$(dirname "$0")" && pwd)/install.command" "$@"
