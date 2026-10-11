# Studio: đăng bài và quản lý bài đã đăng

Studio làm **một việc**: đăng nội dung [ClipNest](../clipnest) gửi sang lên **Facebook** và **YouTube**, rồi cho xem, sửa và xoá những gì đã đăng.

```bash
bash core/dashboard/start.sh      # http://127.0.0.1:8787
node core/test-clipnest.mjs       # luồng nhận từ ClipNest, đăng, quản lý bài Facebook
node core/test-youtube.mjs        # OAuth, đăng, quản lý video YouTube (máy chủ Google giả)
```

Chỉ cần Node 22, không có thư viện ngoài. Chỉ nghe trên `127.0.0.1`.

## Ba trang

| Trang | Làm gì |
|---|---|
| **Đăng bài** | Hàng chờ video ClipNest gửi sang: xem, sửa caption, duyệt nguồn, chọn Facebook (Reels / video / ảnh) và/hoặc YouTube (tiêu đề + mô tả + quyền xem), đăng ngay hoặc hẹn giờ |
| **Quản lý** | Bài đã đăng đọc trực tiếp từ nền tảng: Facebook, Facebook hẹn giờ, YouTube. Xem link, sửa caption / tiêu đề / mô tả / quyền xem / giờ hẹn, xoá |
| **Kết nối** | Page ID và token Facebook, kênh YouTube (OAuth), thêm nơi đăng mới |

Công tắc **chế độ thử / đăng thật** ở thanh trên dùng chung cho đăng, sửa và xoá. Mặc định là chế độ thử: danh sách vẫn đọc thật, thao tác ghi thì không gọi nền tảng.

Chi tiết cấu trúc và API: [core/dashboard/README.md](core/dashboard/README.md).

## Nơi đăng

Mỗi Page Facebook hoặc kênh YouTube là một thư mục `khong-gian/<slug>/`:

```
khong-gian/<slug>/
├── page.json        tên + "che_do": "reup" nếu nhận video từ ClipNest
├── .env             FB_PAGE_ID, FB_PAGE_ACCESS_TOKEN, YT_*, FB_DRY_RUN (KHÔNG theo dõi git)
├── assets/          inbox/ (chờ đăng) · bank/ · used/ (đã đăng)
└── posts/           luu/ (sổ bài đã đăng) · clipnest.json (mã Kho ClipNest → đã đăng ở đâu)
```

`khong-gian/_current.json` là con trỏ nơi đăng đang chọn, tự sinh, không theo dõi git.

## Với ClipNest

ClipNest gọi `POST /api/clipnest/nhan` (video), `/api/clipnest/caption`, `/api/clipnest/phu_de`, và hỏi `GET /api/clipnest/trang_thai`. Chỉ nơi đăng có `"che_do": "reup"` mới nhận. Gửi lại cùng mã Kho không tạo bản thứ hai; link gốc được dùng để chống đăng trùng.

## Đã bỏ

Dây chuyền agent sáng tạo, MCP server, soạn tay, số liệu, quản lý comment, luật caption và persona của từng page. Toàn bộ còn trong git ở tag `luu-tru-truoc-khi-don`:

```bash
git show luu-tru-truoc-khi-don:core/lib/agents.mjs
git checkout luu-tru-truoc-khi-don -- core/lib/dinhhuong.mjs   # khôi phục một file
```
