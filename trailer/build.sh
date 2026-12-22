#!/bin/zsh
# Cuts the film from the clips already in $KB_TMP/clips: sound mix + picture -> trailer/out/kitty-brawl-trailer.mp4.
# The picture is drawn in four parts side by side, then joined without re-encoding.
set -e
cd ${0:a:h}/..
KB=${KB_TMP:-/private/tmp/kb-trailer}; mkdir -p trailer/out $KB/{audio,out}
FF=$KB/tools/node_modules/ffmpeg-static/ffmpeg
END=$(node --input-type=module -e "import { END } from './trailer/timeline.mjs'; console.log(END)")
pids=(); : > $KB/out/parts.txt
node trailer/mix.mjs & pids+=($!)
for i in 0 1 2 3; do
  # Whole-second cuts keep every part on a frame boundary.
  a=$(( END * i / 4 )); a=${a%.*}; b=$(( END * (i + 1) / 4 )); [[ $i -lt 3 ]] && b=${b%.*}
  node trailer/render.mjs --from $a --to $b --out $KB/out/part$i.mp4 & pids+=($!)
  echo "file part$i.mp4" >> $KB/out/parts.txt
done
for p in $pids; do wait $p; done
$FF -y -loglevel error -f concat -i $KB/out/parts.txt -c copy $KB/out/picture.mp4
$FF -y -loglevel error -i $KB/out/picture.mp4 -i $KB/audio/mix.wav -map 0:v -map 1:a -c:v copy -c:a aac -b:a 320k -t $END -movflags +faststart trailer/out/kitty-brawl-trailer.mp4
echo "wrote trailer/out/kitty-brawl-trailer.mp4 (${END}s)"
