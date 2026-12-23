#!/bin/sh
# Builds the native test programs into build/. Pass extra compiler flags as arguments.
set -e
cd "$(dirname "$0")/.."
mkdir -p build
node tools/flatten.ts
SRC="core/config.c core/pipe.c core/ecu.c core/vehicle.c core/turbo.c core/heat.c core/rotary.c core/twostroke.c core/engine.c"
F="-O3 -march=native -ffast-math -flto -Wall -Wextra -Wno-unused-function -Wno-misleading-indentation"
gcc $F "$@" $SRC core/test/test.c -o build/coretest -lm &
gcc $F -DREAL=double -DREAL_IS_DOUBLE=1 "$@" $SRC core/test/test.c -o build/coretest64 -lm &
wait %1; wait %2
