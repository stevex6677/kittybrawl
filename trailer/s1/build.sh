#!/bin/zsh
# Sound mix + picture -> trailer/out/kitty-brawl-s1-qualifiers.mp4, from the clips film.sh left in $KB_TMP/clips.
set -e
cd ${0:a:h}/../..
export KB_TMP=${KB_TMP:-/private/tmp/kb-s1} KB_FILM=s1
FF=$KB_TMP/tools/node_modules/ffmpeg-static/ffmpeg OUT=trailer/out/kitty-brawl-s1-qualifiers.mp4
mkdir -p trailer/out $KB_TMP/out; : > $KB_TMP/out/parts.txt; pids=()
node trailer/s1/mix.mjs & pids+=($!)
for i in {0..5}; do node trailer/render.mjs --from $((i * 10)) --to $((i * 10 + 10)) --out $KB_TMP/out/part$i.mp4 & pids+=($!); echo "file part$i.mp4" >> $KB_TMP/out/parts.txt; done
for p in $pids; do wait $p; done
$FF -y -loglevel error -f concat -i $KB_TMP/out/parts.txt -i $KB_TMP/audio/mix.wav -map 0:v -map 1:a -c:v copy -c:a aac -b:a 320k -t 60 -movflags +faststart $OUT
echo "wrote $OUT"
node trailer/render.mjs --png 0 --out trailer/out/kitty-brawl-s1-cover.png # the cover, also the film's first two frames
