# assets/ — Ảnh & video

## 📥 CHỖ UPLOAD: `assets/inbox/`
Đường dẫn đầy đủ để copy/kéo-thả:
```
/Users/mac/Desktop/workspaces/reup-auto-video-workspace/social-content-studio/khong-gian/tracy-nguyen/assets/inbox/
```
Thả xong nhắn: *"có video mới trong inbox"* — tôi sẽ xem rồi viết caption.

### Video cho Reels — yêu cầu
| | |
|---|---|
| Tỉ lệ | **9:16 dọc** (1080×1920). Ngang thì dùng `fb_publish_video` chứ không lên Reels |
| Độ dài | 15–45 giây (review quán 30–45s, đời thường 10–20s) |
| Định dạng | `.mp4` (H.264 + AAC) tốt nhất. `.mov` iPhone cũng được |
| Dung lượng | dưới 100MB cho nhanh; API chịu được lớn hơn nhưng upload lâu |
| Nội dung | **không quay mặt khách/nhân viên** (H52, H53), không cảnh người say (H47), không cảnh tự lái xe sau khi uống (H48) |

### 2 kiểu đăng video — khác nhau thật
| Tool | Endpoint | Kết quả |
|---|---|---|
| `fb_publish_reel` | `/{page}/video_reels` (upload 3 pha) | Vào tab **Reels**, hiện ở feed dạng reel, có thể được đề xuất cho người chưa follow |
| `fb_publish_video` | `/{page}/videos` | **Video thường**, vào tab Video, không vào Reels |

`fb_publish_reel` có `video_state`:
- `DRAFT` — lưu nháp, **chỉ admin thấy** → dùng để test an toàn
- `SCHEDULED` — hẹn giờ (cần `scheduled_publish_time`, ≥10 phút nữa)
- `PUBLISHED` — lên công khai ngay

```
assets/
├── inbox/    ← BẠN THẢ FILE VÀO ĐÂY (chưa dùng)
├── used/     ← file đã lên bài, tôi tự chuyển sang, kèm ngày
└── frames/   ← ảnh cắt từ video (tự sinh, đừng sửa tay)
```

## Tôi xem được gì
| Loại | Xem được? | Cách xử lý |
|---|---|---|
| `.jpg .jpeg .png .webp .gif` | ✅ Xem trực tiếp | Tôi mở và mô tả được nội dung ảnh |
| `.heic` (ảnh iPhone) | ⚠️ | Tôi tự convert sang jpg rồi xem |
| `.mp4 .mov` | ⚠️ Không xem video | Tôi cắt frame mỗi 2s vào `frames/` rồi xem từng frame |
| `.pdf` | ✅ | Đọc được |
| Ảnh chụp màn hình tin nhắn | ✅ nhưng **phải che tên/SĐT** trước khi thả vào |

## Cách đặt tên (không bắt buộc, nhưng giúp tôi hiểu nhanh)
```
YYYY-MM-DD_bối-cảnh_ghi-chú.jpg
2026-08-19_ca-phe-dau-hem_het-da.jpg
2026-08-19_dong-hang_toi-muon.mp4
```
Nếu không đặt tên, cứ thả vào — tôi sẽ hỏi lại ảnh chụp ở đâu nếu không đoán được.

## Kèm ghi chú (khuyến nghị)
Tạo file cùng tên đuôi `.txt` cạnh ảnh để cho tôi biết sự thật đằng sau ảnh:
```
assets/inbox/2026-08-19_ca-phe.jpg
assets/inbox/2026-08-19_ca-phe.txt   ← "chụp 6h40 sáng, hôm nay quán hết đá"
```
Càng nhiều chi tiết thật, caption càng ít bịa.

## Luật ảnh (nhắc lại từ `00-RULES.md` A2, A6, A7)
- ❌ Không dùng ảnh người khác gán là ảnh Tracy
- ❌ Không đăng ảnh lộ: biển số xe, số nhà, CCCD, mã đơn, tên/SĐT khách trong tin nhắn
- ❌ Không đăng ảnh mặt người chưa xin phép, ảnh trẻ em
- ✅ Ảnh không lộ mặt (bàn tay, ly cà phê, góc phòng, đường phố) luôn an toàn nhất
- ✅ Ảnh phải khớp bối cảnh trong `03-life-context.md` (đúng quán, đúng phòng, đúng xe)
- ✅ Ưu tiên ảnh chụp bằng điện thoại, hơi lệch, không chỉnh màu — trông thật hơn ảnh studio

_Cập nhật: 2026-08-19_
