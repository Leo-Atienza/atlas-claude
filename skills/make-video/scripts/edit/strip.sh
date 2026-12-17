#!/usr/bin/env bash
# strip.sh <start> <duration> <fps> <name> [tile]  -> probe/<name>_NN.jpg, right half of the screen with timestamps
set -euo pipefail
V="raw.mp4"  # set this per job
start=$1; dur=$2; fps=$3; name=$4; tile=${5:-3x3}
ffmpeg -hide_banner -loglevel error -y -ss "$start" -t "$dur" -copyts -i "$V" -an \
  -vf "fps=$fps,crop=1180:880:740:0,scale=800:-2,drawtext=fontfile=arial.ttf:text='%{pts}':x=300:y=4:fontsize=26:fontcolor=yellow:box=1:boxcolor=black@0.85:boxborderw=5,tile=$tile" \
  -q:v 3 "probe/${name}_%02d.jpg"
ls probe | grep "^${name}_"
