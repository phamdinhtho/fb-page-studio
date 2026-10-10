# QUY TRÌNH CHUẨN — từ file thô tới bài đã đăng

Mở bảng điều khiển: `bash core/dashboard/start.sh` → http://127.0.0.1:8787 → tab **Quy trình**

```
1. THẢ FILE          bạn      →  assets/inbox/
2. CẮT FRAME         1 nút    →  ffmpeg cắt 1 frame/2s vào assets/frames/
3. CLAUDE ĐỌC        Claude   →  xem frame, ghi <tên>.notes.md + viết <tên>.caption.md
4. MÁY KIỂM 8 BƯỚC   tự động  →  nhận file · kỹ thuật · nguồn · người trong khung · trùng lặp · ghi chú Claude · caption · lint
5. XEM TRƯỚC         bạn      →  video/ảnh + caption dựng đúng như trên Facebook
6. CHỌN CÁCH ĐĂNG    bạn      →  A. tự đăng trên app (có nhạc)  |  B. đăng qua phần mềm
7. TỰ LƯU TRỮ        tự động  →  used/ + posts/luu/<bài>.md + sinh lại 5 bảng tổng
```

---

## Bước 1 — Đưa file vào

### Cách 1 (khuyến nghị): nút upload trong tab Quy trình
Kéo-thả hoặc bấm chọn file. Cần điền 2 thứ:
- **Bối cảnh** — dùng để đặt tên file. Gõ tiếng Việt có dấu cũng được, hệ thống tự bỏ dấu:
  `Quán bar Thảo Điền` → `quan-bar-thao-dien`
- **Người trong khung** (bắt buộc — luật 53): chọn 1 trong 3 tầng, hoặc "có khách lạ" nếu
  không chắc. Chưa khai thì quy trình chặn ở bước 4. Khai lại sau cũng được, có nút ngay
  trong thẻ file.

Hệ thống tự làm:
- Đổi tên thành `YYYY-MM-DD_HHMM_bối-cảnh.mp4`, **giờ lấy từ thời điểm file được tạo/sửa**
  (không phải giờ upload) → đúng lúc bạn quay
- Lưu vào `assets/inbox/` (hoặc `assets/bank/` nếu bạn chọn dự trữ)
- Trùng tên thì tự thêm `-2`, `-3`
- Ghi file `.txt` kèm theo: tên gốc, dung lượng, lời khai nguồn, giờ upload
- Chỉ nhận `mp4 mov m4v jpg jpeg png webp gif heic`, tối đa **300MB/file**

> **Vì sao phải khai nguồn:** upload qua trình duyệt làm mất metadata
> `kMDItemWhereFroms` của macOS, nên máy không tự biết file tải từ đâu. Bước 3 dựa vào
> lời khai này. Ngoài ra tên file gốc có dấu hiệu tải từ web
> (`ytsave`, `snaptik`, `tiktok`, `douyin`, `download`, `youtube`…) sẽ **tự bị đánh dấu
> cần xác nhận dù bạn khai là tự quay**.

### Cách 2: copy tay vào folder
```
/Users/mac/Desktop/workspaces/reup-auto-video-workspace/social-content-studio/khong-gian/tracy-nguyen/assets/inbox/
```
Cách này giữ được `kMDItemWhereFroms`, nên máy tự phát hiện file tải từ web.
Kèm file `.txt` cùng tên để ghi bối cảnh thật → caption ít bịa hơn.

## Bước 2 — Cắt frame (chỉ với video)
Bấm **"Cắt frame cho Claude xem"** trong thẻ file. `ffmpeg` cắt 1 frame mỗi 2 giây
vào `assets/frames/<tên>/`.

**Vì sao cần bước này:** Claude đọc được ảnh, **không đọc được file video** và
**không nghe được tiếng**. Không cắt frame thì Claude chỉ đoán theo tên file — và
ngày 19/08 đã có một bài đăng sai nội dung đúng vì lý do đó.

Nếu chưa có ffmpeg: `brew install ffmpeg`. Không có thì hệ thống lùi về `qlmanage`
của macOS, chỉ được **1 frame** đại diện.

## Bước 3 — Claude đọc
Nhắn: **"xem frame và viết caption"**

Tôi sẽ ghi 2 file cạnh video:
- **`<tên>.notes.md`** — tôi thấy gì trong clip, và những điểm vướng luật
  (mặt người lộ rõ → H53 · chữ cháy sẵn trong hình → ghi đè caption · cảnh uống → H46/H47)
- **`<tên>.caption.md`** — caption khớp đúng nội dung, đúng giọng, đúng trụ

Bước 5 của phần kiểm tự động đọc `.notes.md`: có chữ "⚠" hoặc nhắc luật thì hiện
cảnh báo vàng để bạn thấy trước khi đăng.

## Bước 3 — 6 bước kiểm tự động

| Bước | Kiểm gì | Chặn khi nào |
|---|---|---|
| **1. Nhận file** | loại, dung lượng, tên có theo quy ước | không (chỉ cảnh báo tên) |
| **2. Kỹ thuật** | kích thước, tỉ lệ, thời lượng, codec — **đọc trực tiếp từ atom mp4**, không phụ thuộc Spotlight | tỉ lệ không phải 9:16 → chặn đăng Reels, gợi ý đăng video thường. Dưới 3s → chặn |
| **3. Nguồn gốc** | 3 nguồn thông tin: metadata `kMDItemWhereFroms` (nếu copy tay) · lời khai lúc upload · tên file gốc đáng ngờ | bất kỳ dấu hiệu nội dung không phải của mình mà chưa xác nhận → chặn. Bấm nút xác nhận → ghi vào `.txt` kèm ngày giờ (luật A2, H50) |
| **4. Người trong khung (53)** | đọc lời khai trong `.txt`: 53a không có mặt · 53b mặt người đóng Tracy · 53c bạn bè đã đồng ý | chưa khai → chặn (coi như khách lạ) · khai có khách lạ/nhân viên quán → chặn |
| **5. Trùng lặp** | **hash SHA-256** so với mọi file trong `used/`, + tên file trong `posts/_index.md` | trùng nội dung dù khác tên → chặn (luật D25, 90 ngày) |
| **6. Ghi chú Claude** | đã có `.notes.md` chưa — Claude ghi lại những gì thấy trong frame | chưa xem → chờ. Có điểm lưu ý → cảnh báo vàng |
| **7. Caption** | đã có `.caption.md` chưa | chưa có → chờ |
| **6. Soi luật** | toàn bộ lint: A9 bán hàng · nhóm G kiến thức · nhóm H rượu bia · C17 dấu vết AI · độ dài · emoji · hashtag | vi phạm **cứng** (A9, A4/G42, H45/H46/H48/H54) → chặn, không mở được |

Màu trạng thái: 🟢 đạt · 🟡 cảnh báo (vẫn đăng được) · 🔴 không đạt · ⚪ đang chờ · 🟣 cần xác nhận

## Bước 4 — Xem trước
Cột phải hiện video/ảnh phát được thật, kèm khung mô phỏng bài Facebook (avatar, tên page,
caption). Sửa caption thì khung xem trước đổi theo ngay.

## Bước 6 — Chọn 1 trong 2 cách (cùng một thẻ file)

Sau khi caption sạch và checklist xong, thẻ file hiện **2 lựa chọn song song**:

### A. Tôi tự đăng *(khuyến nghị cho reel)*
```
[Copy caption]  [Mở file]        -> đăng trên app Facebook, GẮN NHẠC thư viện
[dán link bài]
[Đã tự đăng → ghi lại]
```
Nhạc từ thư viện Facebook ảnh hưởng phân phối, mà API không gắn được. Nên đường A
là đường chính cho reel.

### B. Đăng qua phần mềm
```
Loại: Reels 9:16 / Video thường / Ảnh
Trạng thái: DRAFT (nháp) / PUBLISHED (công khai)
[Đăng qua phần mềm]
```
Nhanh, tự động hết, không phải mở app. Đổi lại không có nhạc.

**Cả hai đường đều ghi sổ y như nhau** — 3 ô *trụ · chi tiết mới · tên quán* nằm phía trên,
dùng chung. Khác duy nhất là trường `cach_dang` trong kho lưu trữ:
`tự đăng trên app` hay `qua API`.

Tab **Soạn tay** vẫn giữ, dùng khi muốn soạn caption trước mà chưa có file media.

## Bước 5 (cũ) — Xem trước
- Chọn **loại**: Reels (nếu 9:16) / Video thường / Ảnh
- Reels chọn **DRAFT** (nháp, chỉ admin thấy) hoặc **PUBLISHED** (công khai)
- Nút bấm đổi chữ theo chế độ: `Thử đăng` (xanh) hoặc `Xác nhận đăng thật` (đỏ)
- Chế độ thật thì có hộp xác nhận hiện đủ loại bài, tên file và caption trước khi gửi

## Bước 6 — Tự ghi sổ
Đăng thật thành công thì hệ thống tự làm, không cần nhớ:
- Chuyển `.mp4` + `.txt` + `.caption.md` sang `assets/used/`
- Thêm 1 dòng vào `posts/_index.md` (ngày, giờ, trụ, câu mở bài, tên file, link)
- **Tăng bộ đếm trụ** tương ứng
- Thêm file vào bảng "không dùng lại trong 90 ngày" kèm ngày được dùng lại
- Nếu bạn điền "chi tiết mới" → thêm dòng vào `05-story-timeline.md` (luật B10)

Ba ô cần điền trước khi bấm đăng: **trụ nội dung**, **chi tiết mới** (bỏ trống được),
**tên quán** (nếu là bài review).

---

## Bảng chặn nhanh

| Tình huống | Hệ thống làm gì |
|---|---|
| Video ngang 16:9 | Chặn Reels, tự đổi đề xuất sang "Video thường" |
| Video 7 giây | Cảnh báo vàng, vẫn đăng được (bài đời thường) |
| Video tải từ YouTube/web (copy tay) | Chặn — đọc `kMDItemWhereFroms` |
| Upload, khai "tải từ nơi khác" | Chặn tới khi bấm xác nhận sở hữu |
| Upload tên `YTSave_Shorts_x.mp4`, khai "tự quay" | **Vẫn chặn** — tên file đáng ngờ |
| Upload file `.sh`, `.zip` | Từ chối ngay, không lưu |
| Upload file 400MB | Từ chối, giới hạn 300MB |
| Video có chữ cháy sẵn trong hình | Claude ghi vào `.notes.md` → bước 5 cảnh báo vàng. Caption phải khớp chữ đó, vì người xem đọc chữ trong hình |
| Video có mặt người, khai 53a "không có mặt" | Claude xem frame thấy có mặt → ghi cảnh báo vào `.notes.md`, bước 6 hiện vàng |
| Chưa khai người trong khung | Chặn ở bước 4 — luật 53 mặc định coi như khách lạ |
| Khai có khách lạ / nhân viên quán | Chặn, không có ngoại lệ |
| File đã đăng rồi, đổi tên mới | Chặn — nhận ra bằng hash nội dung |
| Caption có "inbox mình nha" | Chặn cứng (A9) |
| Caption có "uống tới bến" | Chặn cứng (H46) |
| Caption viết không dấu "uong toi ben" | **Vẫn chặn** — lint đối chiếu cả bản bỏ dấu |
| Caption 320 từ | Cảnh báo vàng (C18) |
| Đang ở chế độ thử | In ra "sẽ làm gì", không gửi gì lên Facebook |

## Sau khi sửa luật
```bash
node core/test-lint.mjs                 # 24 test
bash core/dashboard/start.sh                # bắt buộc khởi động lại, Node cache module
```

_Cập nhật: 2026-08-19_

---

# QUY TRÌNH B — ĐĂNG TAY (tab "Soạn tay")

Dùng khi muốn **gắn nhạc từ thư viện Facebook** — reel đăng qua API không gắn nhạc được,
và đó là yếu tố ảnh hưởng phân phối (xem số liệu ở tab Số liệu).

```
1. CHỌN TRỤ + MẪU     chọn trụ còn thiếu, chọn mẫu trong 08-post-templates.md
2. CHÈN KHUNG         bấm "Chèn khung vào caption" -> có sẵn xương bài + ví dụ
3. VIẾT & SOI LUẬT    lint chạy trực tiếp khi gõ
4. XEM TRƯỚC          khung mô phỏng bài Facebook, đổi theo lúc gõ
5. LƯU NHÁP           vào posts/drafts/<ngày>-<quán>.md
6. COPY + MỞ FINDER   copy caption, mở Finder để kéo video vào app Facebook
7. ĐĂNG TRÊN APP      chọn page Tracy Nguyễn -> tạo Reel -> GẮN NHẠC -> dán caption
8. DÁN LINK + GHI SỔ  bấm "Đã đăng tay → ghi sổ"
```

## Bước 8 làm gì (đã test 20/08/2026)
| Việc | Kết quả thật khi test |
|---|---|
| Chuyển media sang `used/` | `2026-08-20_2000_test-ghi-so.mp4` + `.caption.md` |
| Thêm dòng vào `posts/_index.md` | ngày · giờ · trụ · câu mở bài · quán · file · chi tiết mới · link |
| Tăng bộ đếm trụ | `Trụ 1 Review quán: 0/7` → `1/7` |
| Ghi ngày được dùng lại | `20/08/2026` → dùng lại từ `18/11/2026` |
| Thêm vào `05-story-timeline.md` | `Tracy quen bartender ở Pure Bar` |
| Chuyển nháp vào `posts/drafts/da-dang/` | kèm `da_dang_tay` và `link` |

Không bấm bước 8 thì sổ sách rỗng — luật D24 và B10 coi như không có ai thực hiện.

## Mẫu caption có sẵn (13 mẫu, đọc từ `08-post-templates.md`)
| Mã | Dùng cho |
|---|---|
| **T0** | **Review quán — mẫu chính của page** |
| **T0b** | Review quán, bản không hợp mình |
| **T9** | Kiến thức đi quán |
| T1 · T2 · T3 | Chuyện nhỏ · mẩu hội thoại · đời thường đêm SG |
| T5 · T7 · T8 | Quan điểm · bài dài · ngày lễ |
| T6b · T6c | Sai & sửa · sửa sai công khai |

---

# LƯU TRỮ — câu chuyện của một người thật

## Nguồn sự thật: mỗi bài một file
```
posts/luu/2026/2026-08-19-di-ba-nguoi.md
```
Chứa: ngày · trụ · loại · cách đăng · link · media · quán · nhân vật ·
**canon** (chi tiết đời sống bài này tạo ra) · số liệu · caption · bối cảnh thật · ghi chú luật.

Chỉ sửa ở đây. Đổi cấu trúc về sau không phá dữ liệu cũ, và không bao giờ mất dòng
như hồi còn dùng bảng Markdown.

## 5 bảng tự sinh (đừng sửa tay)
| File | Đọc như |
|---|---|
| **`NHAT-KY.md`** | **nhật ký theo thời gian** — gom theo tháng, kèm bối cảnh và canon |
| `HO-SO-NHAN-VAT.md` | mỗi nhân vật xuất hiện ở bài nào, xếp theo số lần |
| `HO-SO-QUAN.md` | quán đã review, ngày được review lại (12 tháng) |
| `posts/_index.md` | bảng tra cứu, đếm trụ, media đã dùng |
| `posts/archive.jsonl` | cho máy: thống kê, chống trùng |

Sinh lại bất cứ lúc nào: tool `sinh_lai_bang`, hoặc route `POST /api/sinh_lai`.

## Mốc 19/08/2026
Bài trước ngày đó **không lưu trữ** (chủ page đã chốt) — đó là giai đoạn chưa có bộ luật.
`luuBai()` tự chặn và trả lý do, không cần nhớ.

## Trước khi viết bài mới
Đọc `NHAT-KY.md` và `HO-SO-NHAN-VAT.md`. Đó là chỗ giữ cho câu chuyện không bất nhất —
mẹ vẫn hỏi "ăn cơm chưa", anh Kiên vẫn pha loãng bớt, Tracy vẫn uống được một ly.
