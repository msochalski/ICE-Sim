#!/bin/sh
# Builds sim/core.wasm. Needs clang with the wasm32 target and wasm-ld (Ubuntu: apt install clang lld).
set -e
cd "$(dirname "$0")/.."
CLANG=${CLANG:-clang}
$CLANG --target=wasm32 -O3 -flto -msimd128 -mbulk-memory -ffast-math -fno-builtin-memset -fno-builtin-memcpy -ffreestanding -nostdlib -Wall \
  -Wl,--no-entry -Wl,--lto-O3 -Wl,--strip-all -Wl,-z,stack-size=131072 \
  core/config.c core/pipe.c core/ecu.c core/vehicle.c core/turbo.c core/heat.c core/rotary.c core/twostroke.c core/engine.c core/sound.c core/api.c -o sim/core.wasm
ls -l sim/core.wasm
