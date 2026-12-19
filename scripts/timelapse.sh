#!/bin/bash
# `npm run timelapse [-- <night>]`: ~/moonrust-shots/<night>/timelapse.mp4, 30 fps, 1920 px wide.
set -eu

SHOTS_ROOT="$HOME/moonrust-shots"
NIGHT_ID='^[0-9]{4}-[0-9]{2}-[0-9]{2}(-[0-9]+)?$'

night=${1:-}
if [ -z "$night" ]; then
  # The newest night that has screenshots.
  night=$(ls "$SHOTS_ROOT" 2>/dev/null | grep -E "$NIGHT_ID" | sort -t- -k1,1n -k2,2n -k3,3n -k4,4n | tail -n 1 || true)
fi
if [[ ! $night =~ $NIGHT_ID ]]; then
  echo "timelapse: screenshots MISSING: no night in ~/moonrust-shots (or a bad night id)" >&2
  exit 1
fi

dir="$SHOTS_ROOT/$night"
# Oldest first by file time: the names are clock times, which wrap at midnight.
frames=()
while IFS= read -r frame; do
  frames+=("$frame")
done < <(ls -1tr "$dir"/*.jpg 2>/dev/null)
if [ "${#frames[@]}" -eq 0 ]; then
  echo "timelapse: screenshots MISSING in ~/moonrust-shots/$night" >&2
  exit 1
fi

if ! command -v ffmpeg >/dev/null 2>&1; then
  echo "ffmpeg is not installed. In iMovie instead: new movie, import the ${#frames[@]} images in"
  echo "~/moonrust-shots/$night, add them all to the timeline in name order, set each still to 0.1 s,"
  echo "then File > Share > File at 1080p."
  exit 0
fi

cat "${frames[@]}" | ffmpeg -y -loglevel error -f image2pipe -framerate 30 -c:v mjpeg -i - \
  -vf scale=1920:-2 -r 30 -c:v libx264 -pix_fmt yuv420p "$dir/timelapse.mp4"
echo "timelapse: ${#frames[@]} frames -> ~/moonrust-shots/$night/timelapse.mp4"
