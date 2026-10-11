# Studio: đăng nội dung lên Facebook / YouTube

> **Định hướng hiện tại:** Studio chỉ làm một bước là đăng nội dung ClipNest gửi sang. Bảng điều khiển còn ba trang
> (Đăng bài, Đã đăng, Kết nối), xem [core/dashboard/README.md](core/dashboard/README.md). Dây chuyền agent sáng tạo,
> soạn tay, số liệu, comment, hồ sơ page **không còn trên giao diện**. Code của chúng ở `core/lib/` và MCP server còn
> nguyên, chờ dọn khi chốt cách lưu dữ liệu `hoat-hinh` và `tracy-nguyen`. Các phần mô tả bên dưới về persona, luật
> page và dây chuyền agent là bản cũ.

Mỗi page là **một không gian riêng**: bộ luật riêng, persona riêng, kho lưu trữ riêng,
token riêng. Code thì dùng chung một bộ.

```
social-content-studio/
├── core/                      CODE DÙNG CHUNG — không chứa dữ liệu của page nào
│   ├── lib/                     core · actions · pipeline · archive · drafts · solieu
│   ├── mcp-server.js            MCP cho Claude (22 tool)
│   ├── dashboard/               bảng điều khiển web
│   ├── test-lint.mjs            24 test bộ luật caption
│   ├── lay-token.sh             đổi token ngắn hạn -> vĩnh viễn
│   └── prep-media.sh            chuẩn hoá HEIC / cắt frame video
│
├── khong-gian/
│   ├── _current.json            con trỏ page đang chọn — TỰ SINH, không theo dõi git
│   ├── _da-xoa/                 thùng rác, giữ 30 ngày (không theo dõi git)
│   └── tracy-nguyen/            ← MỘT KHÔNG GIAN
│       ├── page.json              tên + mô tả page (theo dõi git)
│       ├── .env                   page id + token riêng (KHÔNG theo dõi git)
│       ├── 00-RULES.md            bộ luật riêng
│       ├── 01…10-*.md             persona, giọng, trụ nội dung, mẫu caption
│       ├── NHAT-KY.md             câu chuyện theo thời gian (tự sinh)
│       ├── HO-SO-NHAN-VAT.md      ai xuất hiện bài nào (tự sinh)
│       ├── HO-SO-QUAN.md          quán đã review (tự sinh)
│       ├── QUY-TRINH.md           quy trình 8 bước
│       ├── assets/                inbox · bank · used · frames
│       └── posts/                 luu/ (nguồn sự thật) · drafts/ · _index.md
└── .mcp.json
```

## Dây chuyền agent sáng tạo nội dung

Ngoài đường "chủ page tự quay rồi thả file vào", có thêm đường **máy tự làm nội dung**:
dây chuyền 7 agent chạy bằng `node core/bin/sangtao.mjs` (**không còn tab trên giao diện, workflow GitHub đã gỡ**).

```
Ý TƯỞNG -> BIÊN KỊCH -> HOẠ SĨ -> DỰNG PHIM -> COPYWRITER -> KIỂM DUYỆT -> BÀN GIAO
 Claude     Claude       fal      fal+ffmpeg     Claude        Claude       cục bộ
                                                                  │
                    └──────── vòng sửa, tối đa 2 ─────────────────┘
```

Kết quả đổ vào `assets/inbox/` với **khai nguồn "sinh bằng AI"** (ghi rõ model), rồi
đi tiếp đúng quy trình 8 bước như mọi file khác. **Không agent nào tự đăng** — bàn giao
xong là dừng, khách bấm *Tự đăng* rồi *Đã đăng → ghi sổ*.

| File | Việc |
|---|---|
| `core/lib/sangtao.mjs` | lớp năng lực: gọi Claude · sinh ảnh · sinh video · ffmpeg ghép |
| `core/lib/agents.mjs` | định nghĩa 7 agent + bộ chạy có trạng thái, chạy lại từng mắt xích |
| `core/bin/sangtao.mjs` | bộ chạy dòng lệnh, cho cron / launchd / GitHub Actions |
| tab **Sáng tạo** | dây chuyền sống + preview kết quả từng giai đoạn (keyframe, clip, caption, điểm kiểm duyệt) |
| tab **Nhân sự** | 7 agent như 7 người — sửa được vai từng agent, lưu ở `khong-gian/<page>/11-vai-agent.md` |
| `core/lib/youtube.mjs` | đăng video lên YouTube: OAuth (loopback + PKCE), upload nối lại được, tự gắn `.srt` + nhãn AI. Khối **C** trong tab Quy trình, tool MCP `yt_check` / `yt_publish_video`. Test: `node core/test-youtube.mjs` |
| `core/launchd/*.plist.example` | lịch mỗi ngày 6:00 trên máy Mac |
| `.github/workflows/agent-sangtao.yml` | lịch mỗi ngày, **máy tắt vẫn chạy** |

Chi tiết từng agent, vòng sửa, hồ sơ và chi phí: `khong-gian/hoat-hinh/QUY-TRINH.md`.
Key cần điền: `ANTHROPIC_API_KEY` + `FAL_KEY` trong `core/.env` (xem `core/env.example`).

## Chạy
```bash
bash core/dashboard/start.sh          # http://127.0.0.1:8787
node core/bin/sangtao.mjs gia          # bảng giá + trạng thái dây chuyền agent
node core/test-lint.mjs               # kiểm bộ luật sau khi sửa 00-RULES.md
```

## Xoá page
Giao diện không còn nút xoá; dùng tool MCP `xoa_khong_gian` (gọi không có `confirm` để xem cảnh báo). Trước khi xoá, hệ thống hiện
đúng những gì sẽ mất: số bài trong kho lưu trữ, số media, số bản nháp, số file luật,
tổng dung lượng, và có token hay không. Phải **gõ đúng slug** mới xoá.

Ba chốt an toàn:
- Không xoá được page **đang mở** — phải chuyển sang page khác trước
- Không xoá được page **cuối cùng còn lại**
- Xoá là **chuyển vào `khong-gian/_da-xoa/`**, không rm thật

Thùng rác **giữ 30 ngày** rồi tự xoá hẳn. Trong 30 ngày đó dùng tool MCP `thung_rac` để xem và phục hồi.
Việc dọn rác quá hạn chạy tự động mỗi lần liệt kê không gian.

## Đổi / thêm page
- **Trong giao diện**: ô "Đăng vào" ở thanh trên để đổi nơi đăng; trang **Kết nối** để thêm nơi đăng mới
- **Từ chat**: `khong_gian` (liệt kê) · `chon_khong_gian` · `tao_khong_gian` ·
  `xoa_khong_gian` (gọi không có `confirm` để xem cảnh báo trước) · `thung_rac` (xem / phục hồi)
- Tạo mới có thể **sao chép bộ luật + persona** từ page có sẵn làm điểm khởi đầu

Đổi không gian là đổi toàn bộ: luật, nháp, kho lưu trữ, số liệu, token. Cả giao diện và
Claude đều theo cùng một con trỏ trong `khong-gian/_current.json`.

**`_current.json` tự sinh và không vào git.** Nó chỉ chứa `{"current": "..."}` — là trạng
thái của máy này, không phải cấu hình dùng chung. Thiếu file, hoặc trỏ vào thư mục không
còn, thì hệ thống tự chọn không gian đầu tiên rồi ghi lại. Nhờ vậy clone về máy mới là
chạy được ngay. Danh tính page nằm ở `page.json` trong từng không gian, nên copy thư mục
đi đâu vẫn giữ đúng tên.

## Không gắn cứng vào page nào
| Thứ | Đọc từ đâu |
|---|---|
| Page ID, token, chế độ thử | `khong-gian/<page>/.env` — **một nguồn duy nhất** |
| Tên + mô tả page | `khong-gian/<page>/page.json` |
| Bộ luật, checklist trước khi đăng | `khong-gian/<page>/00-RULES.md` |
| Trụ nội dung + chỉ tiêu | `khong-gian/<page>/06-content-pillars.md` |
| Mẫu caption | `khong-gian/<page>/08-post-templates.md` |
| Kho lưu trữ | `khong-gian/<page>/posts/luu/` |

Thêm page thứ ba, thứ tư chỉ là thêm một thư mục trong `khong-gian/`.
