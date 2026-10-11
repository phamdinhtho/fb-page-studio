# AGENTS.md

Studio chỉ làm một việc: đăng nội dung ClipNest gửi sang lên Facebook / YouTube và quản lý bài đã đăng (xem, sửa, xoá). Mỗi Page / kênh là một nơi đăng trong `khong-gian/<slug>/`, code ở `core/`. Cấu trúc chi tiết xem [README.md](README.md).

## Ràng buộc

- Không đọc, in hay commit token và file `.env` của nơi đăng (`khong-gian/*/.env`).
- Không có luật caption hay persona: caption do ClipNest gửi sang, Studio chỉ kiểm giới hạn của nền tảng (YouTube: tiêu đề ≤ 100 ký tự, mô tả ≤ 5000 byte) và chặn đăng trùng.
- Chế độ thử (`FB_DRY_RUN`, mặc định `true`) chặn cả đăng, sửa và xoá. Mọi thao tác ghi mới phải tôn trọng công tắc này.
- Xoá bài trên nền tảng không hoàn tác được: bắt buộc `confirm: true`.
- Không import chéo với ClipNest; chỉ nói chuyện qua HTTP (`/api/clipnest/*`). Chỉ nơi đăng có `che_do: "reup"` nhận video từ ClipNest.
- Giao diện ở `core/dashboard/public/`: dữ liệu từ server gán bằng `textContent` (hàm `h()`), link ngoài qua `safeHref()`. Không build, không thư viện.
- Ngôn ngữ giao diện, thông báo và commit: tiếng Việt.

## Kiểm tra

```bash
node core/test-clipnest.mjs && node core/test-youtube.mjs
```

@MEMORY.md
