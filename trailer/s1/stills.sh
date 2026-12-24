#!/bin/zsh
# Finished frames as one sheet: trailer/s1/stills.sh <t1,t2,...> <out.jpg> [columns]
cd ${0:a:h}/../..; KB=${KB_TMP:-/private/tmp/kb-s1}; n=$(( ${#${(s:,:)1}} )); c=${3:-3}
KB_TMP=$KB KB_FILM=s1 node trailer/render.mjs --still $1 && $KB/tools/node_modules/ffmpeg-static/ffmpeg -y -v error -i $KB/stills/s%03d.jpg -vf "scale=960:-1,tile=${c}x$(( (n + c - 1) / c )):padding=6" -frames:v 1 -update 1 -q:v 3 $2
