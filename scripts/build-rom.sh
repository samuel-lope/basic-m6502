#!/usr/bin/env bash
set -euo pipefail

mkdir -p build

ca65 -D osi -I vendor/msbasic -I asm asm/cf_basic.s -o build/cf_basic.o
ld65 -C asm/basic.cfg build/cf_basic.o -o build/basic.bin -Ln build/basic.lbl

node --experimental-strip-types scripts/embed-rom.ts
ls -lh build/basic.bin src/rom.ts
