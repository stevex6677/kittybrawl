#!/bin/zsh
# Films the replay clips at 1080p60, one at a time (parallel runs can lose the GPU context). Usage: trailer/s1/film.sh [clip ...]
cd ${0:a:h}/../..
[[ $# -gt 0 ]] || set -- hook1 hook2 code games onevthree triple buzzer upset
for c in "$@"; do node trailer/s1/capture.mjs $c 2>&1; done
