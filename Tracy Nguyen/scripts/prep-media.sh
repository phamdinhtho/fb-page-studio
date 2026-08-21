#!/bin/bash
# Chuẩn hoá file trong assets/inbox/ để Claude xem được.
# Dùng: bash scripts/prep-media.sh
set -uo pipefail
cd "$(dirname "$0")/.."
IN=assets/inbox; FR=assets/frames
shopt -s nullglob nocaseglob

echo "== HEIC -> JPG =="
for f in "$IN"/*.heic; do
  out="${f%.*}.jpg"
  [ -f "$out" ] && continue
  sips -s format jpeg "$f" --out "$out" >/dev/null && echo "  ✓ $(basename "$out")"
done

echo "== Video -> frames (mỗi 2s) =="
if command -v ffmpeg >/dev/null; then
  for f in "$IN"/*.mp4 "$IN"/*.mov; do
    base=$(basename "${f%.*}")
    [ -f "$FR/${base}_001.jpg" ] && continue
    mkdir -p "$FR"
    ffmpeg -loglevel error -i "$f" -vf fps=1/2,scale=720:-2 "$FR/${base}_%03d.jpg" \
      && echo "  ✓ $base -> $(ls "$FR/${base}"_*.jpg 2>/dev/null | wc -l | tr -d ' ') frame"
  done
else
  echo "  ⚠ Chưa có ffmpeg. Cài: brew install ffmpeg"
fi

echo "== Ảnh quá lớn (>4MB) -> thu nhỏ bản xem =="
for f in "$IN"/*.jpg "$IN"/*.jpeg "$IN"/*.png; do
  sz=$(stat -f%z "$f" 2>/dev/null || echo 0)
  if [ "$sz" -gt 4194304 ]; then
    sips -Z 1600 "$f" >/dev/null && echo "  ✓ thu nhỏ $(basename "$f")"
  fi
done

echo; echo "== Sẵn sàng trong inbox =="
ls -1 "$IN" 2>/dev/null | grep -viE '\.(txt|heic)$|^\.' || echo "  (trống)"
