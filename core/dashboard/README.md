# Bảng điều khiển (local)

```bash
bash core/dashboard/start.sh          # tự tắt tiến trình cũ, mở trình duyệt
# hoặc: node core/dashboard/server.mjs
```
→ http://127.0.0.1:8787 · Ctrl+C để dừng

**Chỉ nghe trên 127.0.0.1** — không ai ngoài máy này vào được. Token không bao giờ
xuất hiện trong HTML hay trong phản hồi API.

Tông màu theo **Facebook light**: nền `#f0f2f5`, thẻ trắng có đổ bóng, xanh thương hiệu
`#1877f2`, chữ `#050505` / `#65676b`. Tất cả nằm trong biến CSS ở đầu `index.html` —
đổi tông chỉ cần sửa khối `:root`.

Menu là **thanh dọc bên trái**, chia 4 nhóm và mỗi mục có icon (SVG khai báo 1 lần ở đầu
`index.html`, nét ăn theo màu chữ nên tab đang mở tự thành xanh):

| Nhóm | Tab |
|---|---|
| Đăng bài | Quy trình · Soạn tay · Đăng nhanh |
| Page | Bài đã đăng · Comment · Số liệu |
| Tư liệu | Media · Lưu trữ |
| Hệ thống | Trạng thái · Cấu hình |

Màn hẹp dưới 860px: menu tự đổi về hàng ngang cuộn được, tên nhóm ẩn đi.
Sửa `index.html` **không cần khởi động lại server** (đọc lại file mỗi lần tải trang).

## Các tab
| Tab | Làm gì |
|---|---|
| **Trạng thái** | 5 khả năng API (đọc page / bài / comment / số liệu / đăng), loại token, tiến độ 5 trụ nội dung, số liệu 28 ngày, danh sách quán đã review |
| **Quy trình** | **Nút upload** (kéo-thả, tự đổi tên, bắt khai nguồn) · 6 bước kiểm tự động · xem trước · xác nhận đăng · tự ghi sổ |
| **Đăng nhanh** | Soạn reel / chữ / ảnh / video thường. **Lint trực tiếp khi đang gõ**. Chọn file từ `assets/inbox` và `assets/bank`. Reels chọn được DRAFT / PUBLISHED / SCHEDULED |
| **Bài đã đăng** | 15 bài gần nhất kèm like/comment/share, mở trên Facebook, xoá |
| **Comment** | Comment gom theo bài, trả lời và ẩn ngay tại chỗ |
| **Media** | `inbox` / `bank` / `used` kèm nội dung file `.txt` ghi nguồn của từng file |
| **Cấu hình** | Sửa `FB_PAGE_ID` / `FB_PAGE_ACCESS_TOKEN` — ghi vào `khong-gian/<page>/.env`, gọi thử Graph API, sai thì **tự hoàn tác**. Hiện **trạng thái token** (còn dùng được / hết hạn lúc nào). Có nút **đổi token ngắn hạn → page token vĩnh viễn** |

## Số liệu theo thời gian
`posts/so-lieu.jsonl` — **chỉ ghi thêm, không sửa dòng cũ**. Mỗi lần bấm *Tải số liệu*
(hoặc gọi `fb_so_sanh` qua MCP) là một lần đo; bài nào số không đổi thì bỏ qua, nên bấm
nhiều lần cũng không làm phình file. Tab Số liệu vẽ đường **view theo ngày tuổi của bài**,
so được bài này với bài kia ở cùng độ tuổi.

Frontmatter trong `posts/luu/**.md` vẫn chỉ giữ số **mới nhất** — đó là ảnh chụp hiện tại;
còn lịch sử nằm ở file JSONL. 500 bài/năm đo mỗi ngày ≈ 1,8MB/năm.

## Ghi file nguyên tử
Mọi chỗ ghi file đi qua `ghiFile()` trong `core/lib/core.mjs`: ghi ra `.tmp-*` cùng thư mục
rồi `rename()`. Sập giữa chừng không để lại file hỏng, và dashboard với MCP chạy song song
không đọc trúng bản viết dở. Quyền file cũ được giữ nguyên (`.env` vẫn là `600`).

## Token: Facebook không có refresh token
Cách duy nhất để khỏi phải lấy lại token: token ngắn hạn (1 giờ) → `grant_type=fb_exchange_token`
→ user token dài hạn (60 ngày) → `GET /me/accounts` → **page token không có ngày hết hạn**.
Tab Cấu hình chạy đúng chuỗi này (nút *Đổi & lưu token vĩnh viễn*), hoặc chạy tay
`bash core/lay-token.sh <APP_ID> <APP_SECRET> <TOKEN_NGAN_HAN>`.
**App secret chỉ đi qua bộ nhớ, không ghi vào file nào.** Trước khi ghi token mới,
`.env` được sao lưu thành `.env.bak.<thời-điểm>`.
Token vĩnh viễn vẫn chết khi: đổi mật khẩu Facebook, gỡ quyền app, mất vai trò admin page,
hoặc FB vô hiệu session. Muốn bền hơn nữa thì dùng **System User token** (Meta Business Suite).

## Chốt an toàn trong giao diện
0. **Token không bao giờ ra khỏi máy chủ** — tab Cấu hình chỉ nhận token vào, phần hiển thị
   luôn là bản che (`EAAW…••••••ZDZD`). `khong-gian/<page>/.env` được ghi với quyền `600`.
1. **Nút chế độ ở góc trên phải** — xanh `Chế độ THỬ` / đỏ `ĐANG ĐĂNG THẬT`.
   Bấm để đổi, ghi thẳng vào `khong-gian/<page>/.env`. Chuyển sang đăng thật phải xác nhận.
2. **Nút Đăng bị khoá** cho tới khi: có caption, **tick hết 10 mục checklist**
   (đọc từ `00-RULES.md`), và không có vi phạm cứng.
3. **Vi phạm cứng không mở được** bằng ô "bỏ qua cảnh báo mềm":
   A9 (bán hàng), A4/G42 (hứa kết quả), và các luật H-cứng
   (H45 nhắm người dưới 18, H46 cổ vũ uống nhiều, H48 tự lái sau khi uống, H54 chất kích thích).

## Dùng chung code với MCP
```
core/lib/core.mjs      luật lint + gọi Graph API + nạp .env
core/lib/actions.mjs   toàn bộ hành động (đăng, đọc, trả comment, xoá…)
        ├── mcp/server.js          (MCP cho Claude)
        └── core/dashboard/server.mjs   (HTTP cho giao diện)
```
Sửa luật ở `core.mjs` là **cả hai nơi cùng đổi** — không thể lệch nhau.

Sau khi sửa luật, chạy lại bộ test rồi **khởi động lại server** (Node cache module):
```bash
node core/test-lint.mjs
```
