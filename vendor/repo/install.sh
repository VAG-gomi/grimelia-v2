#!/bin/sh
# Jerusalem installer: needs Node 18+. Copies language to ~/.jerusalem
# Works from any cwd (copies the directory this script lives in, not
# the caller's cwd), never copies .git or node_modules, and prints a
# run command with absolute paths that works from any cwd.
set -e
command -v node >/dev/null || { echo "Install Node 18+ first"; exit 1; }
SRC=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
DEST="$HOME/.jerusalem"
mkdir -p "$DEST"
if [ "$SRC" != "$DEST" ]; then
  for entry in "$SRC"/* "$SRC"/.[!.]*; do
    [ -e "$entry" ] || continue
    case "$(basename -- "$entry")" in
      .git|node_modules) continue ;;
    esac
    cp -r "$entry" "$DEST/"
  done
fi
if command -v cc >/dev/null; then
  if cc -O2 -std=c11 -o "$DEST/jerusalem-native" "$DEST/native/jerusalem.c" -lm 2>/dev/null; then
    echo "Native runtime built: \"$DEST/jerusalem-native\" (no Node needed to run programs)"
  else
    echo "Native runtime build failed; JS route still works"
  fi
else
  echo "No C compiler found; native runtime not built (JS route works)"
fi
echo "Jerusalem installed. Run: node \"$DEST/src/cli.mjs\" --run \"$DEST/examples/program.jerusalem\""
