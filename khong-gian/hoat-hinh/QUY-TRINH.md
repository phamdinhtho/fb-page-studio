# QUY TRÌNH — page hoạt hình 2D

Không quay gì cả. Nội dung do một **dây chuyền 7 agent** làm ra, rồi đi vào đúng
quy trình 8 bước sẵn có như mọi file media khác.

```
                    ┌──────────── vòng sửa (tối đa 2) ───────────┐
                    │                                            │
  Ý TƯỞNG ──> BIÊN KỊCH ──> HOẠ SĨ ──> DỰNG PHIM ──> COPYWRITER ──> KIỂM DUYỆT ──> BÀN GIAO
   Claude       Claude        fal      fal+ffmpeg      Claude          Claude        cục bộ
   $0.02        $0.02       $0.012       $0.60         $0.02           $0.02          $0
                                       (chỉ reel)                    (xem ảnh)
                                                                                        │
                                                        assets/inbox/ ◄──────────────────┘
                                                              │
                                                    quy trình 8 bước
                                                              │
                                              KHÁCH bấm Tự đăng + Đã đăng → ghi sổ
```

**Không agent nào tự đăng.** Bàn giao xong là dừng. Luật D23.

## Từng agent làm gì

| Agent | Đọc gì | Ra gì |
|---|---|---|
| **Ý tưởng** | `06-content-pillars.md` (trụ còn thiếu) + `posts/_index.md` (đã đăng gì) | 3–5 ý, chọn 1, nói vì sao |
| **Biên kịch** | ý đã chọn + `01-identity.md` (style lock) + `NHAN-VAT.md` | từng cảnh: tả hình + tả chuyển động |
| **Hoạ sĩ** | kịch bản + **character sheet** trong `assets/bank/nhan-vat/` | keyframe từng cảnh |
| **Dựng phim** | keyframe + chuyển động | clip từng cảnh, ffmpeg ghép 1080×1920 |
| **Copywriter** | ý tưởng + kịch bản + `08-post-templates.md` | caption, tự soi lint, tự sửa 1 lần nếu vi phạm cứng |
| **Kiểm duyệt** | **xem thật keyframe** + caption + kết quả lint | điểm /10 + đúng mắt xích nào phải làm lại |
| **Bàn giao** | tất cả | file vào inbox, khai nguồn AI, ghi `.caption.md` `.notes.md` `phieu.md` |

## Đổi tính cách agent

Tab **Nhân sự** hiện 7 agent như 7 người: vai đang dùng, đọc file nào, ra cái gì, model nào,
giá bao nhiêu. Bốn agent dùng Claude thì sửa được **vai** ngay trên giao diện — muốn kiểm duyệt
khó tính hơn, muốn copywriter viết ngắn hơn, sửa một câu là xong, không cần sửa code.

Vai đã sửa lưu ở `11-vai-agent.md` trong không gian này, nên **mỗi page có agent tính cách riêng**.
Để trống rồi lưu là trả về bản mặc định (file tự xoá).

## Vòng sửa

Kiểm duyệt trả `chưa đạt` kèm danh sách vấn đề, mỗi vấn đề chỉ đúng một mắt xích:
`bien_kich` · `hoa_si` · `copywriter`. Mắt xích nào phải làm lại thì **những mắt xích
ăn theo cũng làm lại**:

```
bien_kich  làm lại -> hoa_si, dung_phim làm lại theo
hoa_si     làm lại -> dung_phim làm lại theo
copywriter làm lại -> không kéo ai theo
```

**Dựng phim chỉ được máy làm lại 1 lần.** Đó là khâu đắt nhất ($0.60/lượt), nên sau
lần thứ hai dây chuyền dừng tự sửa, bàn giao kèm nhận xét, để chủ page tự quyết.

## Hồ sơ — chạy lại được từng mắt xích

Mỗi lần giao việc sinh ra một hồ sơ:

```
posts/drafts/anime/2026-08-21-0600/
├── ho-so.json          trạng thái từng mắt xích, dữ liệu, chi phí (theo dõi git)
├── phieu.md            ý tưởng · caption · từng cảnh · ý đã loại (theo dõi git)
├── keyframe-1..N.jpg   (.gitignore chặn)
├── canh-1..N.mp4       (.gitignore chặn)
└── ghep.mp4            (.gitignore chặn)
```

Agent gãy giữa đường thì **gọi lại là chạy tiếp từ đúng chỗ gãy**, không làm lại từ đầu
— tiền đã tiêu ở các mắt xích trước không mất.

```bash
node core/bin/sangtao.mjs tiep --kg hoat-hinh --id 2026-08-21-0600
node core/bin/sangtao.mjs lai  --kg hoat-hinh --id 2026-08-21-0600 --buoc copywriter --ghi-chu "caption khô quá"
```

## Ba cách khởi động

| Cách | Dùng khi |
|---|---|
| **Tab Sáng tạo** trong dashboard | ngồi máy, muốn xem dây chuyền chạy trực tiếp |
| **launchd** — `core/launchd/*.plist.example` | mỗi ngày 6:00, máy Mac đang bật |
| **GitHub Actions** — `.github/workflows/agent-sangtao.yml` | mỗi ngày, **máy tắt vẫn chạy** |

## Trước khi chạy thật

1. `ANTHROPIC_API_KEY` và `FAL_KEY` vào `core/.env` (xem `core/env.example`)
2. Điền `01-identity.md` — nhất là **style lock**, thiếu nó thì mỗi bài một style
3. Điền `06-content-pillars.md` — agent Ý tưởng dựa vào đây để biết tuần này thiếu gì
4. Sinh nhân vật: tab Sáng tạo → thẻ Nhân vật, hoặc
   `node core/bin/sangtao.mjs nhan-vat --kg hoat-hinh --ten "Mai" --ta "..."`
5. Bấm **Chạy thử** trước — in ra kế hoạch và chi phí, không gọi API, không tiêu đồng nào

## Chi phí

| | 1 bài | 1 bài/ngày, 1 tháng |
|---|---|---|
| POST 2 ảnh | ~$0.09 | ~$2.7 |
| REEL 4 cảnh × 5s (20 giây) | ~$0.69 | ~$21 |
| REEL 6 cảnh × 5s (30 giây) | ~$1.00 | ~$30 |

Trần chặn cứng `SANGTAO_TRAN_NGAY=2` USD — hồ sơ nào ước vượt là không cho chạy.

_Tạo: 2026-08-21_
