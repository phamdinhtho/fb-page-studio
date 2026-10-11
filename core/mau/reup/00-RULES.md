# 00-RULES — page reup (nhận video từ ClipNest)

Bản khởi đầu cho page chạy `che_do: "reup"`. Sửa theo page; luật cứng dùng chung (A9 không bán hàng, A4, bộ lint
trong `core/lib/core.mjs`) vẫn áp dụng như mọi page.

## Nguồn (thay cho A2/H50 của page tự quay)
- Mọi file đến từ ClipNest đều là **nội dung của người khác đã qua xử lý** (dịch, lồng tiếng, chỉnh sửa). Không bao giờ khai là "tự quay".
- Mỗi file mang khối `NGUỒN CLIPNEST` trong `.txt` (link gốc, kênh gốc, mã Kho). Đọc khối đó trước khi viết caption.
- Một nguồn chỉ đăng một lần: cùng mã Kho hoặc cùng link gốc đã đăng thì chặn.
- File chỉ được đăng sau khi chủ page **duyệt** ở bước nguồn gốc.

## Caption
- Viết theo ý của clip đã xử lý, không dịch sát chữ tiêu đề gốc. Không bịa chi tiết ngoài những gì thấy trong frame.
- Không giả làm người quay: không dùng "mình quay", "hôm nay mình đi...". Nói về clip, không nói như chủ clip.
- Dòng đầu của caption là **tiêu đề** (≤ 100 ký tự) khi đăng YouTube; phần còn lại là mô tả. Facebook dùng cả caption.
- Chữ cháy sẵn trong hình (phụ đề, watermark nền tảng gốc) ghi đè caption: caption phải khớp ý chữ đó.

## Hình ảnh
- Không có luật 53 (người trong khung) cho page này. Nếu mặt người hiện rõ, cận cảnh, hoặc là trẻ em thì ghi vào `.notes.md`
  để chủ page cân nhắc khi duyệt.
- Reels Facebook cần 9:16 và ít nhất 3 giây. YouTube nhận mọi tỉ lệ (Studio kiểm riêng từng đích, xem trường `dich` của bước kiểm kỹ thuật).

## Nhịp đăng
- Đăng ít và đều. Mức mặc định: tối đa 2 video/ngày/nền tảng cho tới khi chủ page chỉnh lại.
- Video đã lồng tiếng tổng hợp: YouTube bật nhãn nội dung tổng hợp (mặc định của `youtube.mjs`), Facebook bật nhãn AI nếu có.
