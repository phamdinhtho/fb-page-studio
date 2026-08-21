# Hướng dẫn bật MCP đăng bài Facebook

## MCP này làm được gì
| Tool | Việc |
|---|---|
| `fb_check` | Kiểm tra kết nối + xem đang DRY_RUN hay đăng thật |
| `fb_lint_caption` | Soi caption theo `00-RULES.md` mà không đăng |
| `fb_publish_text` | Đăng bài chữ |
| `fb_publish_photos` | Đăng 1–4 ảnh từ `assets/` |
| `fb_publish_video` | Đăng video |
| `fb_list_posts` | Lấy bài gần đây + like/comment/share |
| `fb_list_comments` | Lấy comment mới |
| `fb_reply_comment` | Trả lời comment |
| `fb_hide_comment` | Ẩn comment xấu (hoàn tác được) |
| `fb_insights` | Số liệu 28 ngày |

Page là **blog cá nhân, không bán hàng** → lint tự chặn 8 nhóm giọng bán hàng (A9) và
6 nhóm giọng "content kiến thức" rẻ tiền (G36/G37/G42). Vi phạm **A9/A4 thì `force:true`
cũng không đăng được** — phải sửa caption.

**Chốt an toàn:** mặc định `FB_DRY_RUN=true` → mọi lệnh đăng chỉ *in ra* việc sẽ làm,
không có gì lên page. Mọi lệnh đăng còn bị **chặn nếu caption vi phạm `00-RULES.md`**.

---

## MCP chính thức của Meta thì sao?
Đã kiểm tra 2 link bạn gửi. **Meta Devtools MCP không đăng bài được** — nó chỉ để quản lý
app, xem webhook, kiểm tra compliance và tra tài liệu. Meta còn một **Ads MCP** (chỉ quảng cáo).
Chưa có MCP chính thức nào của Meta cho việc đăng bài lên Page → giữ `tracy-fb` là đúng.

Devtools MCP vẫn hữu ích cho **đúng việc bạn đang vướng** (cấu hình quyền của app). Nó là
remote MCP dùng OAuth, mà session này không chạy được OAuth — bạn cần bật nó trong một
session tương tác (`/mcp`) nếu muốn dùng.

---

## ✅ KẾT QUẢ TEST CUỐI (2026-08-19)

```
đọc thông tin page      ✅  Tracy Nguyen · Personal blog · 13 follower
đọc bài đã đăng         ✅  5 bài, đủ like/comment/share
đọc comment             ✅  sau khi thêm pages_read_user_content vào Use case
số liệu insights        ✅  page_post_engagements 18 · page_views_total 39 · new follows 1
đăng bài                ⏳  chưa kiểm — phải đăng thật 1 bài mới biết
```
Quyền token đang có: `pages_show_list`, `pages_read_engagement`, `pages_read_user_content`,
`pages_manage_posts`, `pages_manage_engagement`, `read_insights`, `public_profile`.

Vẫn đang `FB_DRY_RUN=true` — chưa có gì lên page.

---

## Lịch sử chẩn đoán (giữ lại để khỏi mắc lại)

Đã test thật với token bạn đưa. Hai phát hiện:

**1. Page ID trong URL không phải Page ID thật.** Đã sửa trong `khong-gian/<page>/.env`:
| | |
|---|---|
| URL `profile.php?id=` | `61576307245881` ❌ không dùng được với Graph API |
| **Page ID thật** | **`662001610325359`** ✅ |
| Tên page | Tracy Nguyen |
| Category Facebook đang gán | **Blog cá nhân** — khớp đúng định hướng page |

**2. Token thiếu 4 quyền.** Token hiện tại là *user token* (server đã tự đổi sang page
token giúp bạn), nhưng chỉ được cấp:
```
đang có   : pages_show_list, business_management, public_profile
còn thiếu : pages_read_engagement    ← đọc page & bài đã đăng
            pages_manage_posts       ← ĐĂNG BÀI
            pages_manage_engagement  ← trả lời / ẩn comment
            read_insights            ← số liệu
bỏ được   : business_management (MCP này không dùng)
```
→ `san_sang_dang_bai: false`. Chưa đăng được gì cho tới khi cấp thêm 4 quyền này.

### Cách sửa (5 phút)
1. Mở https://developers.facebook.com/tools/explorer/
2. Chọn đúng app đang dùng → **User or Page: User Token**
3. Bấm **Add a Permission**, tick đủ 4 quyền còn thiếu ở trên (KHÔNG tick `pages_read_user_content` — scope này đã bị Meta bỏ)
4. **Generate Access Token** → duyệt lại, nhớ **chọn page Tracy Nguyen** ở bước chọn page
5. Copy token mới, dán vào `FB_PAGE_ACCESS_TOKEN` trong `khong-gian/<page>/.env` (server tự đổi sang page token)
6. Nhắn tôi *"test lại fb_check"* — mong đợi `san_sang_dang_bai: true`

Nên làm luôn bước đổi token dài hạn ở **Bước 2** bên dưới, nếu không cứ 1–2 tiếng lại phải lấy token mới.

---

## Nghịch lý quyền comment (đã gặp và ĐÃ GIẢI QUYẾT 2026-08-19)

**Hiện tượng:** Graph API trả `(#10) This endpoint requires the 'pages_read_user_content'
permission`, nhưng khi tick quyền đó trong Graph API Explorer thì Facebook báo
`Invalid Scopes: pages_read_user_content` và **không tạo được token nào cả**.

Đã thử 4 đường vòng, **tất cả đều bị chặn**:
| Cách | Kết quả |
|---|---|
| `GET /{post-id}/comments` (v21) | ❌ #10 |
| `GET /{post-id}/comments` (v19 — bản cũ) | ❌ #10 |
| Mở rộng field `comments{...}` trên `published_posts` | ❌ #10 |
| Chỉ lấy `comments.summary(true)` (đếm thôi) | ❌ #10 |

**Nguyên nhân:** app đang dùng cơ chế **Use cases** mới của Meta. Quyền nào chưa được gắn
vào một use case đang bật thì Explorer coi là *invalid* — kể cả khi API vẫn đòi quyền đó.

**Cách mở:**
1. https://developers.facebook.com/apps → app `tracy-nguyen` → **Use cases**
2. Tìm use case về quản lý Trang → bấm **Customize**
3. Ở tab **Permissions**, bấm **Add** cho `pages_read_user_content`
   (và kiểm tra `pages_read_engagement`, `pages_manage_posts`, `pages_manage_engagement`
   cũng đang ở trạng thái được cấp)
4. Quay lại Graph API Explorer, tạo token mới → lúc này scope sẽ hợp lệ

✅ **Đã làm theo cách này và thành công.** Sau khi thêm quyền vào Use case, Explorer cấp
được `pages_read_user_content` bình thường và `fb_list_comments` đọc được comment.

Kết luận: scope này **không bị Meta bỏ** — nó chỉ *invalid* khi chưa gắn vào Use case của app.

**Nếu vẫn không được:** đọc/trả comment thủ công bằng Meta Business Suite. Việc **đăng bài
không bị ảnh hưởng** — đó là `pages_manage_posts`, độc lập hoàn toàn.

---

## Số liệu insights — nhiều metric đã bị Meta khai tử
`page_impressions`, `page_impressions_unique`, `page_fans`, `page_fan_adds`,
`page_fan_removes` đều trả *"must be a valid insights metric"*. `fb_insights` giờ tự thử
từng metric và chỉ trả về cái còn sống, không còn lỗi cả cụm.

---

## Bước 1 — Tạo App & lấy Page Access Token
1. Vào https://developers.facebook.com/apps → **Create App** → loại **Business**.
2. Trong app, thêm sản phẩm **Facebook Login for Business** (hoặc dùng luôn Graph API Explorer).
3. Mở **Graph API Explorer**: https://developers.facebook.com/tools/explorer/
4. Chọn app vừa tạo → **User or Page: Get Page Access Token** → chọn page *Tracy Nguyen* (id `662001610325359`).
5. Ở mục Permissions, tick đúng **6 quyền** sau rồi bấm **Generate Access Token**:

| Quyền | Bắt buộc cho | Không có thì mất gì |
|---|---|---|
| `pages_show_list` | lấy page token qua `/me/accounts` | không kết nối được gì |
| `pages_read_engagement` | `fb_check`, `fb_list_posts` | không đọc được page & bài đã đăng |
| `pages_read_user_content` | `fb_list_comments`, `fb_hide_comment` | không đọc được comment |
| `pages_manage_posts` | `fb_publish_text/photos/video` | không đăng được bài |
| `pages_manage_engagement` | `fb_reply_comment`, `fb_hide_comment` | không trả lời / ẩn comment được |
| `read_insights` | `fb_insights` | không xem được số liệu |

⚠️ **`pages_read_user_content` phải được thêm vào Use case của app TRƯỚC**, nếu không
Explorer báo *"Invalid Scopes"* và không tạo được token nào (chỉ 1 scope sai là hỏng cả lần
generate). Xem mục *Nghịch lý quyền comment* bên dưới.

**Không cần**: `business_management`, `pages_manage_metadata`, `pages_messaging`, `publish_video`.
`public_profile` Facebook tự cấp, không bỏ được.
6. Copy token (đây là token ngắn hạn, ~1–2 giờ).

## Bước 2 — Đổi sang token dài hạn (không hết hạn)

**Cách nhanh:** chạy script làm sẵn, nó lo cả 2 bước + kiểm tra + ghi `.env`:
```bash
bash core/lay-token.sh <APP_ID> <APP_SECRET> <TOKEN_NGAN_HAN>
```
App Secret chỉ dùng tại chỗ, không ghi vào file nào. Bản `.env` cũ được backup tự động.

**Hoặc làm tay:**
Token page lấy từ token user dài hạn sẽ **không có ngày hết hạn**. Làm 2 lệnh:

```bash
APP_ID=...; APP_SECRET=...; SHORT_TOKEN=...   # token vừa copy

# 2a. đổi thành user token dài hạn (60 ngày)
curl -s "https://graph.facebook.com/v21.0/oauth/access_token?grant_type=fb_exchange_token&client_id=$APP_ID&client_secret=$APP_SECRET&fb_exchange_token=$SHORT_TOKEN"

# 2b. lấy page token vĩnh viễn từ user token dài hạn ở trên
curl -s "https://graph.facebook.com/v21.0/me/accounts?access_token=<USER_TOKEN_DAI_HAN>"
```
Trong kết quả 2b, tìm object có `"id": "662001610325359"` và lấy `access_token` của nó.
(Hoặc cứ dán user token dài hạn vào `.env` — `server.js` tự gọi `/me/accounts` để lấy
page token, và báo lỗi rõ nếu `FB_PAGE_ID` không khớp page nào.)

## Bước 3 — Điền vào `.env`
```
FB_PAGE_ID=662001610325359
FB_PAGE_ACCESS_TOKEN=<token page vĩnh viễn>
FB_DRY_RUN=true
```

## Bước 4 — Khởi động lại Claude Code
MCP được khai báo ở `.mcp.json` ngoài thư mục gốc. Sau khi khởi động lại, nhắn:
> "chạy fb_check"

Nếu ra tên page → xong. Khi nào muốn đăng thật, sửa `FB_DRY_RUN=false`.

---

## Lưu ý
- Trong 60 ngày đầu app ở chế độ **Development**: token chỉ tác động lên page mà bạn là
  admin — đủ dùng, **không cần App Review**.
- Facebook giới hạn ~50 bài/ngày qua API và có rate limit theo giờ. Lịch 1 bài/ngày
  của `07-posting-playbook.md` không bao giờ chạm ngưỡng.
- Token bị lộ = người khác đăng được lên page bạn. `.env` đã được `.gitignore`.
- Nếu token hết hạn, Graph API trả code `190` → lặp lại Bước 1–2.
