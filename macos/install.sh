#!/bin/bash
# Точка входу для LBK Launcher: він запускає на macOS лише .sh/.run/.bin, а .command просто копіює.
# Встановлення: install.sh; видалення: install.sh /uninstall /SILENT /silent
exec /bin/bash "$(cd "$(dirname "$0")" && pwd)/install.command" "$@"
