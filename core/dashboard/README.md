# Bảng điều khiển (local)

Studio chỉ làm một việc: **đăng nội dung ClipNest gửi sang lên Facebook / YouTube**.

```bash
bash core/dashboard/start.sh          # tự tắt tiến trình cũ, mở trình duyệt
# hoặc: node core/dashboard/server.mjs
```
→ http://127.0.0.1:8787 · Ctrl+C để dừng

**Chỉ nghe trên 127.0.0.1** — không ai ngoài máy này vào được. Token không bao giờ xuất hiện trong HTML hay phản hồi API.

## Cấu trúc

Không có bước build, không framework. Server chỉ phục vụ `public/` (html, css, js, svg, ico) và chặn đường dẫn ra ngoài.

```
core/dashboard/
├── server.mjs                  route JSON /api/*, phục vụ public/, nhận file từ ClipNest
└── public/
    ├── index.html              Đăng bài: hàng chờ video, mỗi nền tảng một khối riêng
    ├── quan-ly.html            Quản lý: bài đã đăng trên Facebook / YouTube, sửa và xoá
    ├── ket-noi.html            Kết nối: token Facebook, kênh YouTube, thêm nơi đăng
    ├── css/styles.css
    └── js/
        ├── shared/api.js       api(), h() dựng DOM, toast(), safeHref()
        ├── shared/layout.js    thanh trên: điều hướng, chọn nơi đăng, công tắc chế độ thử / đăng thật
        └── pages/              dang.js · quan-ly.js · ket-noi.js
```

Quy ước: dữ liệu từ server luôn gán bằng `textContent` (hàm `h()`), link ngoài qua `safeHref()` (chỉ http/https). Sửa file trong `public/` không cần khởi động lại server.

## Đăng bài

Mỗi video trong `assets/inbox/` của nơi đăng đang chọn là một thẻ:

| | Facebook | YouTube |
|---|---|---|
| Nội dung | một caption | tiêu đề (≤ 100 ký tự) + mô tả |
| Loại / quyền xem | Reels, video thường, ảnh | riêng tư, không công khai, công khai |
| Thời điểm | ngay, hẹn giờ (Reels, ảnh), lưu nháp (Reels) | ngay, hẹn giờ (ép riêng tư tới giờ đó) |

## Quản lý

Ba tab: Facebook (bài đã đăng), Facebook hẹn giờ, YouTube. Danh sách đọc từ nền tảng nên cả bài không do Studio đăng cũng quản lý được. Sửa Facebook = caption; sửa YouTube = tiêu đề, mô tả, quyền xem, giờ hẹn (có giờ hẹn thì video để riêng tư tới giờ đó). Xoá hỏi xác nhận và bắt buộc `confirm: true` ở API. Ở chế độ thử, sửa và xoá không gọi nền tảng.

## Duyệt

Video từ ClipNest cần tích ô **duyệt** trước khi đăng. Caption do ClipNest gửi sẵn (tiêu đề + mô tả đã dịch), sửa được. Đăng nhiều nơi thì file ở lại hàng chờ tới nơi cuối cùng rồi mới chuyển sang `used/`.

## API

| Nhóm | Route |
|---|---|
| Nơi đăng | `GET /api/khong_gian` · `POST /api/chon_khong_gian` · `POST /api/tao_khong_gian` |
| Facebook | `GET/POST /api/cau_hinh` · `GET /api/token_trangthai` · `POST /api/doi_token` · `POST /api/dryrun` |
| YouTube | `GET /api/youtube` · `POST /api/youtube_cau_hinh` · `GET /api/youtube_auth_url` · `POST /api/youtube_check` · `POST /api/youtube_ngat` · `GET /api/youtube_san_sang` (kiểm từng bước, rẻ) · `POST /api/youtube_thu_dang` (đăng video thử rồi xoá) |
| Hàng chờ và đăng | `GET /api/pipeline` · `POST /api/caption` · `POST /api/ownership` · `POST /api/publish` · `POST /api/youtube_publish` · `POST /api/upload` · `GET /media` |
| Quản lý bài đã đăng | `GET /api/fb_bai` · `GET /api/fb_hen_gio` · `POST /api/fb_sua` · `POST /api/fb_xoa` · `GET /api/yt_video` · `POST /api/yt_sua` · `POST /api/yt_xoa` |
| ClipNest | `POST /api/clipnest/nhan` · `POST /api/clipnest/caption` · `POST /api/clipnest/phu_de` · `POST /api/clipnest/anh_bia` · `GET /api/clipnest/trang_thai` |
