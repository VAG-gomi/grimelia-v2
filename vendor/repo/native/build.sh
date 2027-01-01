#!/bin/sh
# Build the Jerusalem native runtime: own executable, no Node.
# Usage: sh native/build.sh [output]   (default ./jerusalem-native)
set -e
SRC=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
OUT=${1:-./jerusalem-native}
CC=${CC:-cc}
"$CC" -O2 -std=c11 -Wall -Wextra -o "$OUT" "$SRC/jerusalem.c" -lm
echo "built $OUT"
"$OUT" --version
