#!/bin/bash
# Đổi token ngắn hạn -> page token VĨNH VIỄN, rồi ghi vào .env
#
# Dùng:
#   bash core/lay-token.sh <APP_ID> <APP_SECRET> <TOKEN_NGAN_HAN>
#
# Ghi vào .env của KHÔNG GIAN đang chọn.
#
# APP_ID + APP_SECRET: developers.facebook.com/apps > tracy-nguyen > Settings > Basic
# TOKEN_NGAN_HAN     : developers.facebook.com/tools/explorer (User Token, 6 quyền)
#
# App Secret chỉ dùng tại chỗ, KHÔNG được ghi vào file nào.

set -uo pipefail
cd "$(dirname "$0")"
API=https://graph.facebook.com/v21.0

# .env nằm trong KHÔNG GIAN đang chọn, không nằm trong core/
KG=$(python3 -c "import json;print(json.load(open('../khong-gian/_current.json'))['current'])" 2>/dev/null)
[ -z "$KG" ] && { echo "Chưa chọn không gian nào (khong-gian/_current.json)"; exit 1; }
ENVF="../khong-gian/$KG/.env"
[ -f "$ENVF" ] || { echo "Không thấy $ENVF"; exit 1; }
PAGE_ID=$(grep '^FB_PAGE_ID=' "$ENVF" | cut -d= -f2- | tr -d ' "'"'"'')
[ -z "$PAGE_ID" ] && { echo "Thiếu FB_PAGE_ID trong $ENVF"; exit 1; }

if [ $# -ne 3 ]; then
  echo "Thiếu tham số."
  echo "  bash core/lay-token.sh <APP_ID> <APP_SECRET> <TOKEN_NGAN_HAN>"
  exit 1
fi
APP_ID=$1; APP_SECRET=$2; SHORT=$3
echo "Không gian: $KG  ·  page $PAGE_ID"

loi() { python3 -c "
import sys,json
try: d=json.load(sys.stdin)
except: print('KHONG_PHAI_JSON'); sys.exit()
print(d.get('error',{}).get('message','')) if 'error' in d else print('')
" ; }

echo "[1/4] Đổi sang user token dài hạn (60 ngày)…"
R1=$(curl -s -G "$API/oauth/access_token" \
  --data-urlencode "grant_type=fb_exchange_token" \
  --data-urlencode "client_id=$APP_ID" \
  --data-urlencode "client_secret=$APP_SECRET" \
  --data-urlencode "fb_exchange_token=$SHORT")
E=$(echo "$R1" | loi); [ -n "$E" ] && { echo "  ✗ $E"; exit 1; }
LONG=$(echo "$R1" | python3 -c "import sys,json;print(json.load(sys.stdin).get('access_token',''))")
[ -z "$LONG" ] && { echo "  ✗ không lấy được token dài hạn"; exit 1; }
echo "  ✓ ${#LONG} ký tự"

echo "[2/4] Lấy page token từ token dài hạn…"
R2=$(curl -s -G "$API/me/accounts" --data-urlencode "fields=id,name,access_token" --data-urlencode "access_token=$LONG")
E=$(echo "$R2" | loi); [ -n "$E" ] && { echo "  ✗ $E"; exit 1; }
PAGE_TOKEN=$(echo "$R2" | PAGE_ID="$PAGE_ID" python3 -c "
import sys,json,os
d=json.load(sys.stdin); pid=os.environ['PAGE_ID']
hit=[p for p in d.get('data',[]) if p['id']==pid]
if not hit:
    print('', end='')
    sys.stderr.write('  page khả dụng: ' + ', '.join(f\"{p['name']} ({p['id']})\" for p in d.get('data',[])) + '\n')
else: print(hit[0].get('access_token',''), end='')
")
[ -z "$PAGE_TOKEN" ] && { echo "  ✗ không thấy page $PAGE_ID trong danh sách"; exit 1; }
echo "  ✓ ${#PAGE_TOKEN} ký tự"

echo "[3/4] Kiểm token mới…"
R3=$(curl -s -G "$API/$PAGE_ID" --data-urlencode "fields=id,name,followers_count" --data-urlencode "access_token=$PAGE_TOKEN")
E=$(echo "$R3" | loi); [ -n "$E" ] && { echo "  ✗ $E"; exit 1; }
echo "  ✓ $(echo "$R3" | python3 -c "import sys,json;d=json.load(sys.stdin);print(d['name'],'·',d.get('followers_count'),'follower')")"
EXP=$(curl -s -G "$API/debug_token" --data-urlencode "input_token=$PAGE_TOKEN" --data-urlencode "access_token=$APP_ID|$APP_SECRET" \
  | python3 -c "import sys,json;d=json.load(sys.stdin).get('data',{});e=d.get('expires_at');print('KHÔNG HẾT HẠN' if e in (0,None) else __import__('datetime').datetime.fromtimestamp(e).strftime('%d/%m/%Y %H:%M'))" 2>/dev/null)
echo "  hạn dùng: ${EXP:-không đọc được}"

echo "[4/4] Ghi vào $ENVF…"
cp "$ENVF" "$ENVF.bak.$(date +%Y%m%d-%H%M%S)"
python3 - "$PAGE_TOKEN" "$ENVF" <<'PY'
import sys,re
tok=sys.argv[1]; env=sys.argv[2]; s=open(env).read()
s=re.sub(r'^FB_PAGE_ACCESS_TOKEN=.*$', 'FB_PAGE_ACCESS_TOKEN='+tok, s, flags=re.M) \
  if re.search(r'^FB_PAGE_ACCESS_TOKEN=', s, re.M) else s.rstrip()+'\nFB_PAGE_ACCESS_TOKEN='+tok+'\n'
open(env,'w').write(s)
PY
echo "  ✓ đã ghi (bản cũ lưu ở .env.bak.*)"
echo
echo "XONG. Khởi động lại bảng điều khiển để nạp token mới:"
echo "  bash core/dashboard/start.sh"
