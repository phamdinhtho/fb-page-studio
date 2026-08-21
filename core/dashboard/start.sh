#!/bin/bash
# Mở bảng điều khiển. Dùng: bash core/dashboard/start.sh
cd "$(dirname "$0")"
PORT=${PORT:-8787}
PIDS=$(lsof -ti tcp:$PORT 2>/dev/null)
if [ -n "$PIDS" ]; then echo "Tắt tiến trình cũ đang giữ cổng $PORT ($PIDS)"; kill $PIDS; sleep 1; fi
echo "Mở http://127.0.0.1:$PORT"
( sleep 1.5; open "http://127.0.0.1:$PORT" ) &
PORT=$PORT exec node server.mjs
