# MEMORY.md — social-content-studio

Memory của project này lưu ở file này (không dùng `~/.claude/projects/.../memory`). Ghi thêm mục mới vào cuối, giữ ngắn.

## Phạm vi: chỉ đăng bài và quản lý bài đã đăng (người dùng chốt 11/10/2026)

Studio chỉ nhận nội dung từ ClipNest để đăng lên Facebook / YouTube và cho xem, sửa, xoá những gì đã đăng. Không còn dây chuyền agent sáng tạo, MCP server, soạn tay, số liệu, quản lý comment, luật caption hay persona.

- **Why:** người dùng muốn hai phần mềm ghép lại thành một luồng reup: ClipNest xử lý video, Studio đăng theo quy trình. Các tính năng còn lại thuộc thời Studio là xưởng nội dung của page Tracy / hoạt hình và làm phần mềm nặng, khó dùng.
- **How to apply:** không thêm lại tính năng ngoài hai việc trên nếu người dùng chưa yêu cầu. Phần cũ lấy lại từ tag git `luu-tru-truoc-khi-don`. Caption luôn đến từ ClipNest (tiêu đề + mô tả đã dịch), không nhờ Claude xem frame viết caption.

## Dữ liệu cũ đã dọn

`tracy-nguyen` và `hoat-hinh` chỉ còn là nơi đăng (`page.json`, `.env`, sổ `posts/luu/`). Persona và luật đã gỡ khỏi git (xem tag). Media, frame và nháp không nằm trong git nên đã **chuyển** (không xoá) sang `_luu-tru/social-content-studio-2026-10-11/` ở thư mục gốc workspace, kèm bản sao `.env`.

- **How to apply:** `_luu-tru/` chứa token và media thật; không commit, xoá bằng tay khi chắc chắn không cần.

## Giao diện và luồng đăng

- Ba trang `core/dashboard/public/`: Đăng bài, Quản lý, Kết nối; css và js tách riêng, server phục vụ `public/` và chặn đường dẫn ra ngoài.
- Mỗi nền tảng một khối riêng vì nội dung khác nhau: Facebook một caption + kiểu đăng; YouTube tiêu đề ≤ 100 ký tự + mô tả + quyền xem.
- Đăng nhiều nơi: giao diện gửi `ghi_so.xong` (false cho nơi chưa cuối, true cho nơi cuối) để file chỉ chuyển sang `used/` khi nơi cuối đăng xong; bài đăng hai nơi lưu hai id riêng.
- YouTube dùng scope `youtube.upload` + `youtube.force-ssl`, đủ để liệt kê, sửa và xoá video; không cần cấp quyền lại.
- **YouTube phải đăng được là ưu tiên số một** (người dùng, 11/10/2026). Chưa nơi đăng nào có khoá `YT_*`: cần người dùng tự cấp OAuth client và đồng ý trên Google. Trang Kết nối có "Kiểm tra sẵn sàng" (rẻ) và "Thử đăng thật" (video 1 giây `unlisted` rồi xoá) để biết chắc, kể cả khi project bị ép riêng tư.
- Sự thật đã kiểm trong tài liệu Google (9/2026): refresh token app Testing sống 7 ngày; `videos.insert` có bucket riêng 100 lượt/ngày từ 1/6/2026; trang lịch sử ghi project chưa verify tạo sau 28/7/2020 bị ép private nhưng trang `videos.insert` lại ghi không bị giới hạn: **mâu thuẫn, phải thử thật**.
- Ví dụ lỗi đã gặp: `list.map(fn)` truyền chỉ số mảng vào tham số thứ hai của `fn`; luôn bọc `(p) => fn(p, false)`.

## Nhận video từ ClipNest

`POST /api/clipnest/nhan` (byte thô + query `khong_gian`, `ma`, `nguon_url`, `dich`...), `/api/clipnest/caption` (JSON), `/api/clipnest/phu_de`, `/api/clipnest/anh_bia` (13/10/2026: ảnh bìa tiếng Việt lưu cạnh video với đuôi `.bia`, cố ý không dùng .jpg vì inbox coi mọi ảnh là một bài ảnh; YouTube tự đặt khi đăng, Facebook Reels chưa dùng), `GET /api/clipnest/trang_thai`. Sổ `posts/clipnest.json` theo mã Kho. Chống đăng trùng theo nội dung (SHA-256), tên file và link gốc. Chọn nơi đăng bằng AsyncLocalStorage (`chayTrongKhongGian`), không đổi `_current.json`.
