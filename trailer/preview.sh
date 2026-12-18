#!/bin/zsh
# Quick low-res takes as numbered contact sheets in $KB_TMP/prev (needs the dev server). Safe to run several at once.
#   trailer/preview.sh <fps> <cols> <rows> shot[@seed][:from:to] ...      e.g. trailer/preview.sh 3 5 5 duck@54:0.6:8 duck@5:0.6:8
cd ${0:a:h}/..
KB=${KB_TMP:-/private/tmp/kb-trailer}; FF=$KB/tools/node_modules/ffmpeg-static/ffmpeg; mkdir -p $KB/prev
fps=$1 c=$2 r=$3; shift 3
for s in $@; do
  (p=(${(s/:/)s}); a=(); [[ -n $p[2] ]] && a=(--from $p[2] --to $p[3])
   node trailer/capture.mjs $p[1] $a --fps $fps --w 960 --h 540 --noaudio --out $KB/prev/$p[1] 2>&1 | tail -1
   $FF -y -loglevel error -i $KB/prev/$p[1]/f%05d.jpg -vf "scale=640:-1,drawtext=fontfile=/System/Library/Fonts/Supplemental/Arial\ Bold.ttf:text='%{eif\:n\:d}':x=6:y=h-26:fontsize=20:fontcolor=white:box=1:boxcolor=black@0.6,tile=${c}x${r}" -frames:v 1 -q:v 3 $KB/prev/$p[1].jpg && echo "  sheet: $KB/prev/$p[1].jpg") &
  while (( $(jobs -r | wc -l) >= 5 )); do sleep 0.2; done
done
wait
