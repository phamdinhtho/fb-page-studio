# MEMORY.md — social-content-studio

Memory của project này lưu ở file này (không dùng `~/.claude/projects/.../memory`). Ghi thêm mục mới vào cuối, giữ ngắn.

Lưu ý khi đọc: mục dưới đây được chuyển nguyên từ memory cũ (ghi 2026-08-19 đến 21), trước khi repo đổi cấu trúc thư mục và đường dẫn. Tên `Tracy Nguyen/...`, `mcp/server.js`, `/Users/mac/Desktop/chat AI` có thể nay là `khong-gian/tracy-nguyen/...`, `core/...`, `/Users/mac/Desktop/workspaces/reup-auto-video-workspace/social-content-studio`; kiểm tra lại trên repo trước khi dựa vào.

## Folder Tracy Nguyen = Facebook page

Folder `Tracy Nguyen` chính là hoá thân (persona/đại diện) của Facebook page https://www.facebook.com/profile.php?id=61576307245881 — mọi nội dung, giọng điệu, dữ liệu trong folder này thuộc về page đó.

- **Why:** tên folder chỉ là tên người, không tự nói lên nó gắn với page Facebook nào; user đã nêu rõ liên kết này.
- **How to apply:** khi làm việc với file trong folder này, coi ngữ cảnh là page Facebook nói trên (nội dung, chatbot, chăm sóc khách hàng, v.v.) chứ không phải một người dùng cá nhân chung chung.

**Cập nhật 2026-08-19:** folder này đã được dựng thành persona kit (`00-RULES.md` là luật bắt buộc đọc trước khi viết bài; `05-story-timeline.md` là canon chống bất nhất; `posts/_index.md` phải cập nhật sau mỗi bài). Ảnh/video mới do user thả vào `Tracy Nguyen/assets/inbox/`. MCP `tracy-fb` (`Tracy Nguyen/mcp/server.js`, khai báo ở `.mcp.json`) dùng Meta Graph API để đăng bài & trả comment, mặc định `FB_DRY_RUN=true`.

**Định hướng page (user chốt 2026-08-19):** page là **blog cá nhân + chia sẻ kiến thức**, **KHÔNG bán hàng gì cả** — đây là luật cứng A9 trong `00-RULES.md` (không sản phẩm, không affiliate, không khoá học, không booking, không thu email, không minigame). MCP tự chặn mọi caption có giọng bán hàng, và `force:true` không bỏ qua được vi phạm A9/A4. 5 trụ nội dung: đời thường 40% / kiến thức 30% / sai-&-sửa 15% / quan điểm 10% / hỏi thật 5%. Nhóm luật G trong `00-RULES.md` lo độ chính xác kiến thức (phân biệt trải nghiệm–sự thật–ý kiến, không bịa số, sai thì sửa công khai).

**Còn treo:** ô 2b ở `01-identity.md` — *kiến thức về lĩnh vực gì* (tạm định: kỹ năng tự học & làm việc + đời sống tự lập ở SG) và ô 8 nghề nghiệp. Cần chốt trước khi viết trụ 2 và 3.

**Page ID thật (test 2026-08-19):** `662001610325359`. ID `61576307245881` trong URL `profile.php?id=` **không dùng được với Graph API** — đừng dùng lại. Facebook đang gán page category là "Blog cá nhân". `server.js` tự đổi user token → page token qua `/me/accounts`, nên `.env` nhận cả hai loại token.

**Nội dung THỰC TẾ page đang đăng (đọc qua API 2026-08-19, 13 follower, 5 bài):** review **quán bar / nightlife Sài Gòn** — "Mámi Bar Thảo Điền (Quận 2) – Quán Bar Cực Chill", "Khám Phá Pure Bar Quận 1 – Speakeasy Ẩn Mình Giữa Sài Gòn", "Quán bar độc đáo 🥰". → Mâu thuẫn với bản nháp persona trong `01-identity.md` (đang ghi Tracy "không biết uống bia"). Cần user chốt: giữ hướng bar/nightlife hay đổi hướng.

**Quyền API — đã giải quyết:** cần **6** quyền (`pages_show_list`, `pages_read_engagement`, `pages_read_user_content`, `pages_manage_posts`, `pages_manage_engagement`, `read_insights`). `pages_read_user_content` KHÔNG bị Meta bỏ — nó chỉ báo "Invalid Scopes" trong Graph API Explorer khi chưa được thêm vào **Use case** của app (App Dashboard > Use cases > Customize > Permissions). Thêm vào là cấp được ngay. Bài học: chỉ 1 scope invalid là hỏng cả lần generate token. Nhiều metric insights cũ (`page_impressions`, `page_fans`, `page_fan_adds/removes`) đã bị Meta khai tử — `fb_insights` tự thử từng metric nên không lỗi cả cụm.

**Hướng page ĐÃ CHỐT (user, 2026-08-19):** review **quán bar / đời sống đêm Sài Gòn**, reel-first. Nhóm luật **H** (12 luật rượu bia & an toàn) trong `00-RULES.md`, ưu tiên ngay sau nhóm A. Persona: Tracy **uống được ít** (1–2 ly, không uống bia) — điểm khác biệt của page. Đã đăng thật reel đầu tiên qua MCP: `facebook.com/reel/2242179036342656` (copyright check của Facebook: matches_found=false).

**Kiến trúc code (đừng phá):** `mcp/lib/core.mjs` (luật lint + Graph API) và `mcp/lib/actions.mjs` (mọi hành động) là **dùng chung** cho cả `mcp/server.js` và `dashboard/server.mjs` — sửa luật một chỗ, hai nơi cùng đổi. Bảng điều khiển local: `bash dashboard/start.sh` → http://127.0.0.1:8787.

**Bài học lint (quan trọng khi thêm pattern):** pattern còn được đối chiếu ở dạng **bỏ dấu**, nên từ ngắn 2–3 chữ khớp bừa — "ói"→"oi" khớp ngoài/gọi/rồi, "cỏ"→"co" khớp "cũng có". Chỉ dùng cụm ≥4 ký tự hoặc thêm `\b...\b`. Luôn chạy `node mcp/test-lint.mjs` (24 test) sau khi sửa, và **khởi động lại dashboard** vì Node cache module.

**Claude KHÔNG xem được file video, chỉ xem được ảnh — và không nghe được tiếng.** Đã cài `ffmpeg` (20/08/2026) để cắt frame: `catFrame()` trong `mcp/lib/pipeline.mjs`, 1 frame/2s vào `assets/frames/<tên>/`. Không có ffmpeg thì lùi về `qlmanage` (chỉ 1 frame). **Bắt buộc cắt frame và xem trước khi viết caption** — ngày 19/08 đã đăng một reel với caption sai hoàn toàn nội dung vì viết theo tên file. Sau khi xem thì ghi `<tên>.notes.md` (những gì thấy + điểm vướng luật) rồi mới viết `<tên>.caption.md`.

**Luật 53 đã chốt (21/08/2026) — user chọn CẢ 3 TẦNG:** 53a không có mặt người (mặc định, luôn được) · 53b mặt của **một người cố định** đóng Tracy, đã đồng ý làm hiện thân công khai (không đổi người; ngoại hình trong `01-identity.md` phải sửa cho khớp người thật đó) · 53c bạn bè đã đồng ý (không cận mặt một mình, caption làm rõ là người đi cùng). Khách lạ và nhân viên quán thì CẤM, không ngoại lệ. Chưa khai = coi như khách lạ = chặn. Khai lúc upload (ô "Người trong khung"), ghi vào file `.txt`, kiểm ở bước 4 của quy trình. **Còn treo:** ô 13 trong `01-identity.md` — có người thật đóng Tracy hay không (quyết định có phải sửa phần ngoại hình hư cấu hay không). Ngoài ra clip nhập về hay có **chữ cháy sẵn trong hình** — chữ đó ghi đè caption, nên caption phải khớp ý của chữ đó.

**Hai lối đăng:** tab *Quy trình* (qua API, không gắn nhạc được) và tab *Soạn tay* (soạn + copy + ghi sổ, user tự đăng trên app để gắn nhạc). Nghiêng về đăng tay cho reel. `fb_edit_caption` sửa được caption bài đã đăng.

**Lưu trữ câu chuyện (dựng 20/08/2026):** nguồn sự thật là **mỗi bài một file** `posts/luu/<năm>/<ngày>-<slug>.md` (frontmatter + Caption + Bối cảnh thật + Ghi chú luật; trường `canon` giữ chi tiết đời sống bài đó tạo ra). Năm file **TỰ SINH, không sửa tay**: `NHAT-KY.md`, `HO-SO-NHAN-VAT.md`, `HO-SO-QUAN.md`, `posts/_index.md`, `posts/archive.jsonl` — sinh bởi `mcp/lib/archive.mjs`, gọi tự động sau mỗi lần đăng (cả API và đăng tay). **Mốc 19/08/2026:** user chốt không lưu trữ bài trước ngày đó; `luuBai()` tự chặn. **Trước khi viết bài mới phải đọc `NHAT-KY.md`** để không nói ngược chuyện đã kể.

Bài học: bảng Markdown làm sổ thì **mất dòng im lặng** khi đổi số cột hoặc sửa bằng regex — đã mất dòng bài 19/08 đúng kiểu đó. Và ID Facebook phải giữ dạng **chuỗi** (dài hơn MAX_SAFE_INTEGER), `archive.mjs` không parse số cho khoá kết thúc bằng `_id`.

## Nhận video reup từ ClipNest (10/2026)

Studio có chế độ page `"che_do": "reup"` trong `khong-gian/<page>/page.json` để làm đích đăng cho thành phẩm của ClipNest (Facebook Reels và YouTube). Page này **không dùng luật 53 và A2/H50** của page tự quay; nguồn là của người khác nên cần chủ page duyệt từng video. Page tự quay (`tracy-nguyen`, `hoat-hinh`) giữ nguyên hành vi.

- **Why:** luật 53 chặn gần như mọi clip reup (có khách lạ), còn A2/H50 coi file là của chủ page. Sửa chung hai luật đó sẽ làm yếu page Tracy, nên tách theo chế độ của page.
- **How to apply:** ClipNest gọi `POST /api/clipnest/nhan` (byte thô + query `khong_gian`, `ma`, `nguon_url`, `dich=facebook,youtube`...), hỏi tiến độ bằng `GET /api/clipnest/trang_thai`. Sổ ở `posts/clipnest.json`. File chờ đủ các nền tảng trong `dich` mới chuyển sang `used/`. Một video đăng hai nền tảng lưu thành hai bài (id có hậu tố nền tảng). Kiểm bằng `node core/test-clipnest.mjs`. Chưa làm: khung giờ đăng.

**Định hướng (người dùng chốt 11/10/2026): Studio chỉ làm một bước là đăng nội dung ClipNest gửi sang.** Caption do ClipNest gửi (`POST /api/clipnest/caption`: tiêu đề + mô tả đã dịch, ghi `.caption.md`, không ghi đè bản đã sửa), nên page reup không còn bước Claude xem frame và không áp luật caption persona. Giao diện đã dựng lại (11/10/2026) thành 3 trang `core/dashboard/public/` (Đăng bài, Đã đăng, Kết nối) với CSS và JS tách riêng; mỗi nền tảng một khối riêng vì Facebook là một caption còn YouTube là tiêu đề ≤ 100 ký tự + mô tả. Trả lời/ẩn comment, số liệu, soạn tay, dây chuyền agent **không còn trên giao diện** nhưng code ở `core/lib/` và MCP server còn (người dùng đã bảo giữ tính năng phụ ở đó, chưa xoá). Workflow GitHub `agent-sangtao.yml` đã gỡ. Persona/luật caption/luật 53 không còn áp cho bất kỳ nơi đăng nào: `guard()` trong `actions.mjs` luôn cho qua. Dữ liệu `hoat-hinh`/`tracy-nguyen` chờ người dùng chốt thiết kế, chưa đụng tới (media bị `.gitignore` nên git không giữ, xoá là mất).
