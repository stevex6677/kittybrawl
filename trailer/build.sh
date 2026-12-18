#!/bin/zsh
# Cuts the film from the clips already in $KB_TMP/clips: sound mix -> picture -> trailer/out/kitty-brawl-trailer.mp4 (about 3.5 min).
set -e
cd ${0:a:h}/..
KB=${KB_TMP:-/private/tmp/kb-trailer}; mkdir -p trailer/out $KB/{audio,out}
node trailer/mix.mjs
node trailer/render.mjs
END=$(node -p "import('./trailer/timeline.mjs').then((m) => console.log(m.END)), ''" | tr -d '\n')
$KB/tools/node_modules/ffmpeg-static/ffmpeg -y -loglevel error -i $KB/out/picture.mp4 -i $KB/audio/mix.wav -map 0:v -map 1:a -c:v copy -c:a aac -b:a 320k -t $END -movflags +faststart trailer/out/kitty-brawl-trailer.mp4
echo "wrote trailer/out/kitty-brawl-trailer.mp4 (${END}s)"
