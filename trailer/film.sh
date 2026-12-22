#!/bin/zsh
# Films every trailer clip at 1080p60 into $KB_TMP/clips (one at a time: parallel runs lose the GPU context). Needs the dev server on port 5861 (or $KB_PORT). Usage: trailer/film.sh [clip ...]
cd ${0:a:h}/..
OUT=${KB_TMP:-/private/tmp/kb-trailer}/clips; mkdir -p $OUT
CLIPS=(open:0:6.3 pillow:0.5:2.9 snow:0.6:3.0 watergun:0.7:3.2 feeder:1:8.6 rack:0.8:4.6 pan:0.6:4.0
  mug:0.8:5.2 seesaw:0:6.8 brawl:0.1:6.3 revive:0:2.9 guard:2.7:8.8 crew:1.1:10.1 bounce:0.1:4.9
  rain:1.1:6.4 u-momo:0.6:4.6 u-hana:0.8:6.0 finale:0.6:7.0)
for c in $CLIPS; do
  p=(${(s/:/)c}); [[ $# -gt 0 && ! " $* " == *" $p[1] "* ]] && continue
  node trailer/capture.mjs $p[1] --from $p[2] --to $p[3] --out $OUT/$p[1] 2>&1
done
# The game's own menus: friends joining, and the victory shelf
for c in lobby win; do [[ $# -gt 0 && ! " $* " == *" $c "* ]] || node trailer/menus.mjs $c --out $OUT/$c 2>&1; done
