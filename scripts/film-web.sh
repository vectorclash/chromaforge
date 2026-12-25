#!/bin/bash
# The home page's film, from its master: two sizes, each as a plain file (iPhones) and as a stream (everything else;
# src/v2/filmStream.js says why). They are too large for the repo: they go to public/film/, which git ignores.
#   scripts/film-web.sh <master.mp4> <version>
# A new cut needs a new version, here and in src/v2/Film.jsx: browsers keep these files for a year.
set -euo pipefail
OUT="$(cd "$(dirname "$0")/.." && pwd)/public/film/$2"
mkdir -p "$OUT"
make() { # height, crf, level, most
  nice ffmpeg -v error -y -i "$MASTER" -vf "scale=-2:$1:flags=lanczos" \
    -c:v libx264 -preset slow -profile:v high -level "$3" -pix_fmt yuv420p -crf "$2" -maxrate "$4M" -bufsize "$((2 * $4))M" \
    -g 60 -keyint_min 60 -sc_threshold 0 -color_primaries bt709 -color_trc bt709 -colorspace bt709 \
    -c:a aac -b:a 160k -movflags +faststart "$OUT/$1.mp4"
  # Half-second pieces: with longer ones the start waits for megabytes
  ffmpeg -v error -y -i "$OUT/$1.mp4" -c copy -movflags +empty_moov+default_base_moof+global_sidx \
    -frag_duration 500000 "$OUT/$1-stream.mp4"
}
MASTER="$1"
make 720 24 3.2 6
make 1080 25 4.2 10
ls -l "$OUT"
