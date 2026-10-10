# AGENTS.md

Xưởng nội dung mạng xã hội, hiện dùng cho Facebook Page (repo GitHub: `fb-page-studio`): mỗi page là một không gian riêng trong `khong-gian/<page>/` (bộ luật, persona, kho lưu trữ, token riêng), code dùng chung ở `core/`. Cấu trúc chi tiết xem [README.md](README.md).

## Ràng buộc

- Mỗi page có bộ luật riêng (`khong-gian/<page>/00-RULES.md`): đọc trước khi viết hay đăng bất cứ gì cho page đó.
- Code ở `core/` dùng chung cho mọi page, không chứa dữ liệu của page nào.
- Không đọc, in hay commit token và file `.env` của page.
- Ngôn ngữ nội dung, thông báo và commit: tiếng Việt.
- Memory của project (các quyết định đã chốt với người dùng, bài học) ở bên dưới.

@MEMORY.md
