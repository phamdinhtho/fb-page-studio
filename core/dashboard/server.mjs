#!/usr/bin/env node
// Máy chủ cục bộ cho bảng điều khiển đăng bài của Studio.
// Studio chỉ làm một việc: đăng nội dung ClipNest gửi sang lên Facebook / YouTube.
// Chỉ nghe trên 127.0.0.1 -> không ai ngoài máy này truy cập được.
// Mọi hành động gọi qua lib/actions.mjs, lib/youtube.mjs, lib/pipeline.mjs (dùng chung với MCP server).

import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { rootDir, chayTrongKhongGian, dsKhongGian, chonKhongGian, taoKhongGian } from "../lib/core.mjs";
import * as A from "../lib/actions.mjs";
import * as P from "../lib/pipeline.mjs";
import * as AR from "../lib/archive.mjs";
import * as YT from "../lib/youtube.mjs";

const DIR = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC = path.join(DIR, "public");   // các trang html, css, js: không có bước build
const PORT = Number(process.env.PORT || 8787);

const ROUTES = {
  // ---- Nơi đăng (mỗi page Facebook / kênh YouTube là một không gian) ----
  "GET /api/khong_gian": async () => dsKhongGian(),
  "POST /api/chon_khong_gian": async (b) => chonKhongGian(b.slug),
  "POST /api/tao_khong_gian": async (b) => taoKhongGian(b.slug, b),

  // ---- Kết nối Facebook ----
  "GET /api/cau_hinh": async () => A.cauHinh(),
  "POST /api/cau_hinh": async (b) => A.luuCauHinh({ page_id: b.page_id, token: b.token }),
  "GET /api/token_trangthai": async () => A.trangThaiToken(),
  "POST /api/doi_token": async (b) => A.doiTokenDaiHan(b),
  "POST /api/dryrun": async (b) => ({ DRY_RUN: A.setDryRun(!!b.on) }),

  // ---- Kết nối YouTube. Chỉ đọc cấu hình cục bộ, không gọi Google nên mở trang không tốn quota ----
  "GET /api/youtube": async () => YT.cauHinh(),
  "POST /api/youtube_cau_hinh": async (b) => YT.luuClient(b),
  "GET /api/youtube_auth_url": async () => YT.taoUrlXacThuc(),
  "POST /api/youtube_check": async () => YT.check(),
  "POST /api/youtube_ngat": async () => YT.ngatKetNoi(),
  "GET /api/youtube_san_sang": async () => YT.kiemTraSanSang(),     // rẻ, không tạo gì trên kênh
  "POST /api/youtube_thu_dang": async () => YT.thuDangThat(),       // đăng video thử 1 giây rồi xoá ngay

  // ---- Hàng chờ và đăng ----
  "GET /api/pipeline": async () => ({ files: P.listPipeline(), DRY_RUN: A.isDryRun() }),
  "POST /api/caption": async (b) => P.saveCaption(b.path, b.text),
  "POST /api/ownership": async (b) => P.confirmOwnership(b.path, b.note),
  "POST /api/publish": async (b) => {
    let r;
    switch (b.type) {
      case "photos": r = await A.publishPhotos(b); break;
      case "reel": r = await A.publishReel(b); break;
      case "video": r = await A.publishVideo(b); break;
      default: throw new Error(`type không hợp lệ: ${b.type}`);
    }
    // Đăng thật xong -> ghi sổ, và chuyển file sang used/ khi đã đăng hết các nơi
    if (r?.da_dang) {
      const media = b.video_path || b.image_paths?.[0];
      const link = r.ket_qua_pha_3?.post_id
        ? `https://www.facebook.com/reel/${r.video_id}/`
        : r.post_id ? `https://www.facebook.com/${r.post_id}` : null;
      if (media) r.ghi_so = P.afterPublish({ absPath: media, link, loai: r.loai, ...(b.ghi_so || {}) });
      r.link = link;
    }
    return r;
  },
  "POST /api/youtube_publish": async (b) => {
    // File phải nằm trong assets/ của không gian đang chọn — không đăng file tuỳ ý trên máy.
    const goc = path.join(path.resolve(rootDir()), "assets") + path.sep;
    const abs = path.resolve(b.video_path || "");
    if (!abs.startsWith(goc)) throw new Error("Chỉ đăng được file nằm trong assets/ của không gian đang chọn");
    const r = await YT.publish({ ...b, video_path: abs });
    if (r?.da_dang) {
      r.ghi_so = P.afterPublish({
        absPath: abs, link: r.link, loai: r.loai, video_id: r.video_id,
        cach_dang: "qua API YouTube", ...(b.ghi_so || {}),
      });
    }
    return r;
  },

  // ---- Quản lý bài đã đăng: xem, sửa, xoá (Facebook và YouTube) ----
  "GET /api/fb_bai": async (_b, q) => A.listPosts(Math.min(Number(q.get("limit") || 20), 50)),
  "GET /api/fb_hen_gio": async (_b, q) => A.listScheduled(Math.min(Number(q.get("limit") || 25), 50)),
  "POST /api/fb_sua": async (b) => {
    const r = await A.editCaption({ post_id: b.post_id, video_id: b.video_id, message: b.message });
    if (r.da_sua) AR.capNhatTheoId(b.post_id || b.video_id, { caption: b.message });
    return r;
  },
  "POST /api/fb_xoa": async (b) => {
    const r = await A.deletePost({ post_id: b.post_id, confirm: b.confirm === true });
    if (r.da_xoa) AR.xoaTheoId(b.post_id);
    return r;
  },
  "GET /api/yt_video": async (_b, q) => YT.listVideos({ limit: Number(q.get("limit") || 25) }),
  "POST /api/yt_sua": async (b) => {
    const r = await YT.capNhatVideo({ video_id: b.video_id, tieu_de: b.tieu_de, mo_ta: b.mo_ta, che_do: b.che_do, publish_at: b.publish_at });
    if (r.da_sua && b.tieu_de !== undefined) AR.capNhatTheoId(b.video_id, { caption: `${b.tieu_de}${b.mo_ta ? "\n\n" + b.mo_ta : ""}` });
    return r;
  },
  "POST /api/yt_xoa": async (b) => {
    const r = await YT.xoaVideo({ video_id: b.video_id, confirm: b.confirm === true });
    if (r.da_xoa) AR.xoaTheoId(b.video_id);
    return r;
  },

  // ---- ClipNest hỏi video đã nhận tới đâu. khong_gian chọn page mà không đổi con trỏ của bảng điều khiển ----
  "POST /api/clipnest/caption": async (b, q) => {
    if (!q.get("khong_gian")) throw new Error("Thiếu khong_gian (slug của page nhận video)");
    return chayTrongKhongGian(q.get("khong_gian"), () => P.nhanCaptionClipNest({ ma: b.ma, tieu_de: b.tieu_de, mo_ta: b.mo_ta }));
  },
  "GET /api/clipnest/trang_thai": async (_b, q) =>
    chayTrongKhongGian(q.get("khong_gian"), () => P.trangThaiClipNest(q.get("ma") || undefined)),
};

// ---- Phục vụ trang tĩnh: chỉ trong public/, chỉ đuôi html/css/js/svg/ico ----
const TINH = {
  ".html": "text/html; charset=utf-8", ".css": "text/css; charset=utf-8", ".js": "text/javascript; charset=utf-8",
  ".svg": "image/svg+xml", ".ico": "image/x-icon",
};
function phucVuTinh(url, res) {
  let rel;
  try { rel = decodeURIComponent(url.pathname); } catch { return false; }
  if (rel === "/") rel = "/index.html";
  const abs = path.resolve(PUBLIC, "." + rel);
  const mime = TINH[path.extname(abs).toLowerCase()];
  if (!mime || !abs.startsWith(PUBLIC + path.sep)) return false;
  let st;
  try { st = fs.statSync(abs); } catch { return false; }
  if (!st.isFile()) return false;
  res.writeHead(200, { "Content-Type": mime, "Content-Length": st.size, "Cache-Control": "no-store" });
  fs.createReadStream(abs).pipe(res);
  return true;
}

/** Đọc cả thân yêu cầu (byte thô) với giới hạn dung lượng; quá thì trả null để bên gọi báo 413. */
async function docThan(req, gioi_han) {
  const chunks = []; let n = 0;
  for await (const c of req) {
    n += c.length;
    if (n > gioi_han) { req.destroy(); return null; }
    chunks.push(c);
  }
  return Buffer.concat(chunks);
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host}`);
  const key = `${req.method} ${url.pathname}`;
  const send = (code, obj) => {
    res.writeHead(code, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
    res.end(JSON.stringify(obj));
  };

  if (req.method === "GET" && !url.pathname.startsWith("/api/") && url.pathname !== "/media" && !url.pathname.startsWith("/oauth/")) {
    if (phucVuTinh(url, res)) return;
    return send(404, { loi: "Không có trang này" });
  }

  // Google chuyển hướng về đây sau khi bạn bấm Cho phép. Trả HTML cho người đọc, không phải JSON.
  if (req.method === "GET" && url.pathname === "/oauth/youtube") {
    const trang = (tieu, thong_diep, ok) => {
      res.writeHead(ok ? 200 : 400, { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" });
      const e = (t) => String(t).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
      res.end(`<!doctype html><meta charset="utf-8"><title>${e(tieu)}</title>`
        + `<body style="font:16px system-ui;max-width:520px;margin:12vh auto;padding:0 20px">`
        + `<h2>${ok ? "✓ " : "✕ "}${e(tieu)}</h2><p>${e(thong_diep)}</p>`
        + `<p style="color:#666">Đóng tab này và quay lại bảng điều khiển.</p>`);
    };
    try {
      const r = await YT.xuLyCallback({
        code: url.searchParams.get("code"), state: url.searchParams.get("state"), error: url.searchParams.get("error"),
      });
      return trang("Đã kết nối YouTube", r.kenh ? `Kênh: ${r.kenh.ten} — dùng cho không gian "${r.khong_gian}".` : `Đã lưu cho không gian "${r.khong_gian}".`, true);
    } catch (e) { return trang("Chưa kết nối được", e.message, false); }
  }

  // Thêm video thủ công: body là byte thô của file, tên và lời khai nằm ở query -> không cần parse multipart
  if (req.method === "POST" && url.pathname === "/api/upload") {
    try {
      const body = await docThan(req, 300 * 1048576);
      if (!body) return send(413, { loi: "File vượt 300MB" });
      const q = url.searchParams;
      return send(200, P.nhanUpload({
        ten_goc: q.get("name") || "khong-ten", bytes: body,
        boi_canh: q.get("boi_canh") || "", nguon: "", thoi_diem: q.get("thoi_diem") || "", dich: "inbox",
      }));
    } catch (e) { return send(400, { loi: e.message }); }
  }

  // ClipNest gửi thành phẩm và phụ đề sang. Thân là byte thô; mọi lời khai nằm ở query.
  // khong_gian bắt buộc: gửi nhầm page còn tệ hơn là báo lỗi.
  if (req.method === "POST" && ["/api/clipnest/nhan", "/api/clipnest/phu_de", "/api/clipnest/anh_bia"].includes(url.pathname)) {
    try {
      const loai = url.pathname.split("/").pop();          // nhan | phu_de | anh_bia
      const nho = loai !== "nhan";                          // phụ đề và ảnh bìa tối đa 2MB, video 300MB
      const body = await docThan(req, (nho ? 2 : 300) * 1048576);
      if (!body) return send(413, { loi: `Thân yêu cầu vượt ${nho ? 2 : 300}MB` });
      const q = url.searchParams;
      const kg = q.get("khong_gian");
      if (!kg) return send(400, { loi: "Thiếu khong_gian (slug của page nhận video)" });
      const r = chayTrongKhongGian(kg, () => loai === "phu_de"
        ? P.nhanPhuDeClipNest({ ma: q.get("ma"), srt: body.toString("utf8") })
        : loai === "anh_bia"
        ? P.nhanAnhBiaClipNest({ ma: q.get("ma"), bytes: body })
        : P.nhanTuClipNest({
            ten_goc: q.get("name") || "khong-ten", bytes: body, ma: q.get("ma"),
            nguon_url: q.get("nguon_url"), nguon_nen_tang: q.get("nguon_nen_tang"), nguon_kenh: q.get("nguon_kenh"),
            tieu_de: q.get("tieu_de"), mo_ta: q.get("mo_ta"), quy_trinh: q.get("quy_trinh"), dich: q.get("dich"),
          }));
      return send(200, r);
    } catch (e) { return send(400, { loi: e.message }); }
  }

  // Phục vụ media để xem trước. Chỉ trong KHÔNG GIAN đang chọn và chỉ đuôi ảnh/video; có Range để tua được.
  if (url.pathname === "/media") {
    const want = path.resolve(url.searchParams.get("path") || "");
    let goc;
    try { goc = path.resolve(rootDir()); } catch { return send(403, { loi: "chưa chọn không gian" }); }
    if (!want.startsWith(goc + path.sep)) return send(403, { loi: "chỉ phục vụ file trong không gian đang chọn" });
    const mime = { ".mp4": "video/mp4", ".mov": "video/quicktime", ".m4v": "video/x-m4v",
      ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".png": "image/png", ".webp": "image/webp", ".gif": "image/gif" }[path.extname(want).toLowerCase()];
    if (!mime) return send(403, { loi: "chỉ phục vụ ảnh và video" });
    if (!fs.existsSync(want)) return send(404, { loi: "không thấy file" });
    const size = fs.statSync(want).size;
    const m = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range || "");
    if (m && (m[1] || m[2])) {
      const start = m[1] ? Number(m[1]) : Math.max(0, size - Number(m[2]));
      const end = m[1] && m[2] ? Math.min(Number(m[2]), size - 1) : size - 1;
      if (start > end || start >= size) { res.writeHead(416, { "Content-Range": `bytes */${size}` }); return res.end(); }
      res.writeHead(206, { "Content-Type": mime, "Accept-Ranges": "bytes", "Content-Range": `bytes ${start}-${end}/${size}`,
        "Content-Length": end - start + 1, "Cache-Control": "no-store" });
      return fs.createReadStream(want, { start, end }).pipe(res);
    }
    res.writeHead(200, { "Content-Type": mime, "Content-Length": size, "Accept-Ranges": "bytes", "Cache-Control": "no-store" });
    return fs.createReadStream(want).pipe(res);
  }

  const handler = ROUTES[key];
  if (!handler) return send(404, { loi: `Không có route: ${key}` });

  try {
    let body = {};
    if (req.method === "POST") {
      const raw = (await docThan(req, 8 * 1048576))?.toString("utf8");
      if (raw) body = JSON.parse(raw);
    }
    send(200, await handler(body, url.searchParams));
  } catch (e) {
    send(500, { loi: e.message });
  }
});

server.listen(PORT, "127.0.0.1", () => {
  console.log(`\n  Studio — đăng bài lên Facebook / YouTube`);
  console.log(`  → http://127.0.0.1:${PORT}`);
  console.log(`  Chế độ: ${A.isDryRun() ? "THỬ (không đăng thật)" : "⚠️  ĐĂNG THẬT"}`);
  console.log(`  Ctrl+C để dừng\n`);
});
