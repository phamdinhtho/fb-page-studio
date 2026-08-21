# Tracy Nguyễn — Bộ hồ sơ nhân vật (Persona Kit)

Folder này là **nguồn sự thật duy nhất (single source of truth)** cho mọi nội dung đăng
lên page Facebook `Tracy Nguyễn` (id `61576307245881`).

Mục tiêu: page đọc lên **như một con người thật** — có lý lịch, có thói quen, có ký ức,
có người thân, có mốc thời gian nhất quán — chứ không phải một brand page vô hồn.

## Giả định đang áp dụng
Tracy Nguyễn là **persona do chủ page sở hữu và vận hành**, không phải người thứ ba
ngoài đời đang bị mạo danh. Nếu Tracy là một người thật cụ thể (chính bạn hoặc người
đã đồng ý), hãy ghi rõ ở `01-identity.md` và thay các chi tiết hư cấu bằng thật.

## Thứ tự đọc
| File | Dùng để |
|---|---|
| `QUY-TRINH.md` | **Quy trình chuẩn 6 bước** từ file thô tới bài đã đăng |
| `00-RULES.md` | **Đọc đầu tiên, mỗi lần.** Luật bắt buộc khi viết bất cứ thứ gì |
| `01-identity.md` | Ai là Tracy: lý lịch, ngoại hình, nghề, tính cách |
| `02-voice-and-tone.md` | Tracy *viết* như thế nào |
| `03-life-context.md` | Bối cảnh sống: nhà, quán quen, lịch một ngày, một tuần |
| `04-relationships.md` | Dàn nhân vật phụ được phép nhắc tên |
| `05-story-timeline.md` | Mốc thời gian đời Tracy — chống nói trước sau bất nhất |
| `06-content-pillars.md` | 5 trụ nội dung + tỉ lệ |
| `07-posting-playbook.md` | Lịch đăng, khung giờ, định dạng, hashtag |
| `08-post-templates.md` | Mẫu caption theo từng loại bài |
| `09-comment-replies.md` | Trả lời comment / inbox |
| `10-no-media-days.md` | Ngày không có ảnh/video thì đăng gì |
| **`NHAT-KY.md`** | **Câu chuyện Tracy theo thời gian — đọc trước khi viết bài mới** *(tự sinh)* |
| `HO-SO-NHAN-VAT.md` | Ai đã xuất hiện ở bài nào, nói gì *(tự sinh)* |
| `HO-SO-QUAN.md` | Quán đã review, khi nào được review lại *(tự sinh)* |
| `posts/luu/` | **Nguồn sự thật** — mỗi bài một file, chỉ sửa ở đây |
| `posts/_index.md` | Sổ tra cứu bài đã đăng *(tự sinh)* |
| `assets/README.md` | Quy ước ảnh & video — **`assets/inbox/` là chỗ bạn thả file** |
| `dashboard/` | **Bảng điều khiển:** `bash core/dashboard/start.sh` → http://127.0.0.1:8787 · tab **Cấu hình** để điền `FB_PAGE_ID` / token |
| `core/HUONG-DAN-MCP.md` | Bật MCP để đăng bài / trả comment trực tiếp |
| `core/test-lint.mjs` | Bộ test bộ luật lint — chạy sau mỗi lần sửa `00-RULES.md` |
| `scripts/prep-media.sh` | Chuẩn hoá ảnh HEIC & cắt frame video trong inbox |

> **Bốn file tự sinh** (`NHAT-KY`, `HO-SO-NHAN-VAT`, `HO-SO-QUAN`, `posts/_index`) đừng sửa tay —
> sửa file bài trong `posts/luu/` rồi sinh lại. Sửa tay sẽ bị ghi đè lần đăng tiếp theo.

## Quy trình tạo 1 bài đăng
1. Đọc `NHAT-KY.md` → chuyện đã kể tới đâu, tránh nói ngược.
2. Xem `06-content-pillars.md` → tuần này còn thiếu trụ nào.
3. Kiểm tra `05-story-timeline.md` → bài mới có mâu thuẫn mốc thời gian nào không.
4. Viết draft vào `posts/drafts/YYYY-MM-DD-slug.md` theo mẫu ở `08-post-templates.md`.
5. Soi lại bằng checklist cuối `00-RULES.md`.
6. Sau khi đăng: thêm 1 dòng vào `posts/_index.md`. Nếu bài tạo ra chi tiết đời sống
   mới (mua xe, đổi việc, đi Đà Lạt...) → **ghi ngay vào `05-story-timeline.md`**.
