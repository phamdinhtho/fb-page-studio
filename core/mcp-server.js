#!/usr/bin/env node
// MCP server cho Facebook Page "Tracy Nguyễn".
// Mọi hành động nằm ở lib/actions.mjs — dashboard dùng CHUNG module đó,
// nên luật lint và chốt an toàn không bao giờ lệch giữa 2 nơi.

import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { ListToolsRequestSchema, CallToolRequestSchema } from "@modelcontextprotocol/sdk/types.js";
import { lintCaption, dsKhongGian, chonKhongGian, taoKhongGian, thongKeKhongGian, xoaKhongGian, thungRac, donThungRac, phucHoiKhongGian } from "./lib/core.mjs";
import * as A from "./lib/actions.mjs";
import * as AR from "./lib/archive.mjs";
import * as YT from "./lib/youtube.mjs";

function ok(obj) {
  return { content: [{ type: "text", text: typeof obj === "string" ? obj : JSON.stringify(obj, null, 2) }] };
}

const TOOLS = [
  {
    name: "khong_gian",
    description: "Liệt kê các không gian (mỗi page một ngữ cảnh riêng: luật, persona, kho lưu trữ, token). Cho biết đang chọn cái nào.",
    inputSchema: { type: "object", properties: {} },
  },
  {
    name: "chon_khong_gian",
    description: "Đổi sang không gian khác. Sau khi đổi, MỌI tool và cả bảng điều khiển đều làm việc trên page đó.",
    inputSchema: { type: "object", properties: { slug: { type: "string" } }, required: ["slug"] },
  },
  {
    name: "tao_khong_gian",
    description: "Tạo không gian mới cho một page khác. Có thể sao chép bộ luật + persona từ một không gian có sẵn làm điểm khởi đầu.",
    inputSchema: {
      type: "object",
      properties: {
        slug: { type: "string", description: "chữ thường, số, gạch ngang" },
        ten: { type: "string" }, page_id: { type: "string" }, mo_ta: { type: "string" },
        sao_chep_luat_tu: { type: "string", description: "slug không gian nguồn để copy 00-RULES.md, 01-identity.md…" },
      },
      required: ["slug"],
    },
  },
  {
    name: "xoa_khong_gian",
    description: "Xoá một không gian. Gọi KHÔNG có confirm để xem cảnh báo (mất bao nhiêu bài lưu trữ, media, MB). Muốn xoá thật thì truyền confirm đúng bằng slug — mặc định chuyển vào thùng rác _da-xoa/, lấy lại được.",
    inputSchema: {
      type: "object",
      properties: {
        slug: { type: "string" },
        confirm: { type: "string", description: "phải đúng bằng slug mới xoá" },
        xoa_han: { type: "boolean", description: "true = rm thật, KHÔNG lấy lại được. Mặc định false (thùng rác)" },
      },
      required: ["slug"],
    },
  },
  {
    name: "thung_rac",
    description: "Xem thùng rác không gian: còn bao nhiêu ngày trước khi bị xoá hẳn (giữ 30 ngày). Cũng phục hồi được.",
    inputSchema: { type: "object", properties: { phuc_hoi: { type: "string", description: "tên thư mục trong thùng rác để lấy lại" } } },
  },
  {
    name: "fb_check",
    description: "Kiểm tra kết nối: tên page, số follower, quyền của token, trạng thái DRY_RUN. Chạy cái này trước tiên.",
    inputSchema: { type: "object", properties: {} },
  },
  {
    name: "fb_lint_caption",
    description: "Soi caption theo 00-RULES.md (độ dài, emoji, hashtag, dấu vết AI) mà KHÔNG đăng. Luôn chạy trước khi đăng.",
    inputSchema: {
      type: "object",
      properties: { message: { type: "string", description: "Caption cần kiểm tra" } },
      required: ["message"],
    },
  },
  {
    name: "fb_publish_text",
    description: "Đăng bài chữ (không ảnh) lên page. Tự lint trước, chặn nếu vi phạm luật.",
    inputSchema: {
      type: "object",
      properties: {
        message: { type: "string", description: "Nội dung caption" },
        scheduled_publish_time: { type: "string", description: "Tuỳ chọn. Unix timestamp (giây) để hẹn giờ, phải cách hiện tại ≥10 phút" },
        force: { type: "boolean", description: "Bỏ qua cảnh báo lint (mặc định false)" },
      },
      required: ["message"],
    },
  },
  {
    name: "fb_publish_photos",
    description: "Đăng 1–4 ảnh kèm caption. Truyền đường dẫn file trong assets/. Tự lint caption trước.",
    inputSchema: {
      type: "object",
      properties: {
        message: { type: "string", description: "Caption" },
        image_paths: { type: "array", items: { type: "string" }, description: "1–4 đường dẫn ảnh local" },
        scheduled_publish_time: { type: "string", description: "Tuỳ chọn, unix timestamp giây" },
        force: { type: "boolean" },
      },
      required: ["message", "image_paths"],
    },
  },
  {
    name: "fb_publish_video",
    description: "Đăng VIDEO THƯỜNG vào feed page (không phải Reels). Video nằm ở tab Video, tỉ lệ nào cũng được. Dùng cho clip ngang hoặc clip dài.",
    inputSchema: {
      type: "object",
      properties: {
        message: { type: "string" },
        video_path: { type: "string" },
        force: { type: "boolean" },
      },
      required: ["message", "video_path"],
    },
  },
  {
    name: "fb_publish_reel",
    description: "Đăng REELS (video dọc 9:16) — endpoint riêng, upload 3 pha. Đây là định dạng chính của page. Hỗ trợ video_state=DRAFT để test mà KHÔNG lên công khai.",
    inputSchema: {
      type: "object",
      properties: {
        message: { type: "string", description: "Caption của reel" },
        video_path: { type: "string", description: "Đường dẫn file mp4/mov dọc 9:16" },
        video_state: {
          type: "string",
          enum: ["PUBLISHED", "DRAFT", "SCHEDULED"],
          description: "PUBLISHED = lên công khai ngay. DRAFT = lưu nháp, chỉ admin thấy (dùng để TEST). SCHEDULED = hẹn giờ, cần scheduled_publish_time",
        },
        scheduled_publish_time: { type: "string", description: "Unix timestamp giây, chỉ dùng với SCHEDULED, phải cách hiện tại ≥10 phút" },
        force: { type: "boolean" },
      },
      required: ["message", "video_path"],
    },
  },
  {
    name: "fb_edit_caption",
    description: "Sửa caption của bài ĐÃ ĐĂNG. Với reel thì truyền cả post_id và video_id, tool tự thử node nào được. Vẫn bị lint chặn như khi đăng mới.",
    inputSchema: {
      type: "object",
      properties: {
        post_id: { type: "string" }, video_id: { type: "string" },
        message: { type: "string" }, force: { type: "boolean" },
      },
      required: ["message"],
    },
  },
  {
    name: "fb_delete_post",
    description: "XOÁ một bài trên page. Không hoàn tác được. Bắt buộc truyền confirm:true. Dùng để dọn bài test.",
    inputSchema: {
      type: "object",
      properties: {
        post_id: { type: "string" },
        confirm: { type: "boolean", description: "Phải là true, nếu không sẽ từ chối" },
      },
      required: ["post_id", "confirm"],
    },
  },
  {
    name: "fb_list_posts",
    description: "Lấy các bài đã đăng gần đây (nội dung, thời gian, lượt tương tác) — dùng để cập nhật posts/_index.md và tránh trùng.",
    inputSchema: {
      type: "object",
      properties: { limit: { type: "number", description: "Số bài, mặc định 10" } },
    },
  },
  {
    name: "fb_list_comments",
    description: "Lấy comment của một bài (hoặc tất cả comment mới trên page nếu không truyền post_id).",
    inputSchema: {
      type: "object",
      properties: {
        post_id: { type: "string", description: "ID bài. Bỏ trống = lấy comment của 5 bài gần nhất" },
        limit: { type: "number" },
      },
    },
  },
  {
    name: "fb_reply_comment",
    description: "Trả lời một comment theo 09-comment-replies.md.",
    inputSchema: {
      type: "object",
      properties: {
        comment_id: { type: "string" },
        message: { type: "string" },
      },
      required: ["comment_id", "message"],
    },
  },
  {
    name: "fb_hide_comment",
    description: "Ẩn (hoặc bỏ ẩn) một comment — dùng cho comment công kích/spam. Có thể hoàn tác.",
    inputSchema: {
      type: "object",
      properties: {
        comment_id: { type: "string" },
        hide: { type: "boolean", description: "true = ẩn, false = bỏ ẩn. Mặc định true" },
      },
      required: ["comment_id"],
    },
  },
  {
    name: "fb_post_insights",
    description: "Số liệu CHI TIẾT của MỘT bài: reach, lượt xem, thời gian xem, người tương tác, tuổi bài. Dùng để so sánh hiệu quả giữa các bài.",
    inputSchema: { type: "object", properties: { post_id: { type: "string" } }, required: ["post_id"] },
  },
  {
    name: "fb_reel_insights",
    description: "Số liệu riêng của một REEL (theo video_id): số lần phát, thời gian xem trung bình.",
    inputSchema: { type: "object", properties: { video_id: { type: "string" } }, required: ["video_id"] },
  },
  {
    name: "luu_bai",
    description: "Lưu một bài vào kho lưu trữ câu chuyện (posts/luu/) rồi tự sinh lại NHAT-KY.md, hồ sơ nhân vật, hồ sơ quán, sổ bài. Bài trước 19/08/2026 sẽ bị bỏ qua.",
    inputSchema: {
      type: "object",
      properties: {
        ngay: { type: "string" }, tieu_de: { type: "string" }, tru: { type: "string" },
        loai: { type: "string" }, cach_dang: { type: "string" }, link: { type: "string" },
        post_id: { type: "string" }, video_id: { type: "string" }, media: { type: "string" },
        quan: { type: "string" },
        nhan_vat: { type: "array", items: { type: "string" } },
        canon: { type: "array", items: { type: "string" }, description: "Chi tiết đời sống bài này tạo ra" },
        so_lieu: { type: "object" },
        caption: { type: "string" }, boi_canh: { type: "string" }, ghi_chu_luat: { type: "string" },
      },
      required: ["caption"],
    },
  },
  {
    name: "doc_luu_tru",
    description: "Đọc toàn bộ kho lưu trữ — dùng TRƯỚC KHI viết bài mới để không nói ngược chuyện đã kể.",
    inputSchema: { type: "object", properties: {} },
  },
  {
    name: "sinh_lai_bang",
    description: "Sinh lại NHAT-KY.md, HO-SO-NHAN-VAT.md, HO-SO-QUAN.md, posts/_index.md, archive.jsonl từ posts/luu/.",
    inputSchema: { type: "object", properties: {} },
  },
  {
    name: "fb_so_sanh",
    description: "Bảng so sánh TẤT CẢ bài: reach, tương tác, tỉ lệ tương tác, tuổi bài — để xem bài đăng qua API có kém hơn bài đăng tay không.",
    inputSchema: { type: "object", properties: { limit: { type: "number" } } },
  },
  {
    name: "yt_check",
    description: "Kiểm kết nối YouTube của không gian đang chọn: tên kênh, đã có client/refresh token chưa, DRY_RUN. Tốn 1 đơn vị quota. Chưa kết nối thì bảo người dùng bấm \"Kết nối YouTube\" ở tab Cấu hình.",
    inputSchema: { type: "object", properties: {} },
  },
  {
    name: "yt_publish_video",
    description: "Đăng video lên kênh YouTube của không gian đang chọn (resumable upload) + tự gắn file .srt nằm cạnh video + bật nhãn nội dung tổng hợp. Mặc định ở chế độ private; chỉ vi phạm luật CỨNG mới bị chặn. Tôn trọng DRY_RUN chung (FB_DRY_RUN). Truyền caption dạng \"tiêu đề\\n\\nmô tả\" hoặc tieu_de + mo_ta riêng.",
    inputSchema: {
      type: "object",
      properties: {
        video_path: { type: "string", description: "mp4 / mov / m4v" },
        caption: { type: "string", description: "Dòng đầu là tiêu đề (≤100 ký tự), phần còn lại là mô tả (≤5000 byte). Không chứa < hoặc >" },
        tieu_de: { type: "string" }, mo_ta: { type: "string" },
        che_do: { type: "string", enum: ["private", "unlisted", "public"], description: "Mặc định private (hoặc YT_PRIVACY trong .env)" },
        publish_at: { type: "string", description: "ISO 8601, ví dụ 2026-10-12T20:00:00+07:00. Hẹn giờ công khai; cách hiện tại ≥15 phút; tự ép private trước giờ đó" },
        srt_path: { type: "string", description: "Mặc định: file .srt cùng tên nằm cạnh video" },
        thumbnail_path: { type: "string", description: "jpg/png ≤2MB. Cần kênh đã xác minh số điện thoại" },
        nhan_ai: { type: "boolean", description: "Bật nhãn nội dung tổng hợp. Mặc định true" },
        tags: { type: "array", items: { type: "string" } },
      },
      required: ["video_path"],
    },
  },
  {
    name: "fb_insights",
    description: "Số liệu page: lượt tiếp cận, tương tác, follower. Tự bỏ qua các metric Meta đã khai tử.",
    inputSchema: {
      type: "object",
      properties: { period: { type: "string", description: "day | week | days_28 (mặc định days_28)" } },
    },
  },
];

const server = new Server({ name: "tracy-fb", version: "1.1.0" }, { capabilities: { tools: {} } });

server.setRequestHandler(ListToolsRequestSchema, async () => ({ tools: TOOLS }));

const HANDLERS = {
  khong_gian: () => dsKhongGian(),
  chon_khong_gian: (a) => chonKhongGian(a.slug),
  tao_khong_gian: (a) => taoKhongGian(a.slug, a),
  xoa_khong_gian: (a) => xoaKhongGian(a.slug, a),
  thung_rac: (a) => a.phuc_hoi ? phucHoiKhongGian(a.phuc_hoi) : ({ giu_ngay: 30, thung_rac: thungRac() }),
  fb_check: () => A.check(),
  fb_lint_caption: (a) => {
    const w = lintCaption(a.message);
    return w.length ? { hop_le: false, vi_pham: w }
                    : { hop_le: true, ghi_chu: "Không thấy vi phạm máy kiểm được. Vẫn phải tự soi checklist 00-RULES.md." };
  },
  fb_publish_text: (a) => A.publishText(a),
  fb_publish_photos: (a) => A.publishPhotos(a),
  fb_publish_video: (a) => A.publishVideo(a),
  fb_publish_reel: (a) => A.publishReel(a),
  fb_list_posts: (a) => A.listPosts(a.limit || 10),
  fb_list_comments: (a) => A.listComments(a),
  fb_reply_comment: (a) => A.replyComment(a),
  fb_hide_comment: (a) => A.hideComment(a),
  fb_delete_post: (a) => A.deletePost(a),
  fb_edit_caption: (a) => A.editCaption(a),
  luu_bai: (a) => AR.luuBai(a),
  doc_luu_tru: () => ({ bai: AR.docTatCa() }),
  sinh_lai_bang: () => AR.sinhTatCa(),
  yt_check: () => YT.check(),
  yt_publish_video: (a) => YT.publish(a),
  fb_insights: (a) => A.insights(a.period),
  fb_post_insights: (a) => A.postInsights(a.post_id),
  fb_reel_insights: (a) => A.reelInsights(a.video_id),
  fb_so_sanh: (a) => A.soSanh(a.limit || 25),
};

server.setRequestHandler(CallToolRequestSchema, async (req) => {
  const { name, arguments: a = {} } = req.params;
  try {
    const h = HANDLERS[name];
    if (!h) throw new Error(`Tool không tồn tại: ${name}`);
    return ok(await h(a));
  } catch (e) {
    return { content: [{ type: "text", text: `LỖI: ${e.message}` }], isError: true };
  }
});

await server.connect(new StdioServerTransport());
