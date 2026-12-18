#!/bin/zsh
# Films every trailer clip at 1080p60 into $KB_TMP/clips (one at a time: parallel runs lose the GPU context). Needs the dev server on port 5861 (or $KB_PORT). Usage: trailer/film.sh [clip ...]
cd ${0:a:h}/..
OUT=${KB_TMP:-/private/tmp/kb-trailer}/clips; mkdir -p $OUT
CLIPS=(open:0:6.2 pillow:0.5:2.8 snow:0.6:2.9 feeder:1:8.5 rack:0.8:4.5 pan:0.7:3.9 feint:0:4.9
  mug:0.2:4.2 ledge:0.1:5.2 seesaw:0:6.8 revive:0:2.2 guard:2.7:8.7 crew:1.1:9.9 bounce:0.1:4.9 rain:0:6.4 u-momo:0.6:6 u-hana:0.8:6.1 finale:0.6:7.8)
for c in $CLIPS; do
  p=(${(s/:/)c}); [[ $# -gt 0 && ! " $* " == *" $p[1] "* ]] && continue
  node trailer/capture.mjs $p[1] --from $p[2] --to $p[3] --out $OUT/$p[1] 2>&1
done
