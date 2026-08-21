#!/usr/bin/env node
// Máy chủ cục bộ cho giao diện quản lý page Tracy Nguyễn.
// Chỉ nghe trên 127.0.0.1 -> không ai ngoài máy này truy cập được.
// Mọi hành động gọi qua mcp/lib/actions.mjs -> dùng CHUNG luật với MCP server.

import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { lintCaption, dsKhongGian, chonKhongGian, taoKhongGian, thongKeKhongGian, xoaKhongGian, ghiEnv, trangThaiToken, luuCauHinh, doiTokenVinhVien, thungRac, donThungRac, phucHoiKhongGian } from "../lib/core.mjs";
import * as A from "../lib/actions.mjs";
import * as P from "../lib/pipeline.mjs";
import * as D from "../lib/drafts.mjs";
import * as SL from "../lib/solieu.mjs";
import * as AR from "../lib/archive.mjs";

const DIR = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT || 8787);

const ROUTES = {
  "GET /api/khong_gian": async () => dsKhongGian(),
  "POST /api/chon_khong_gian": async (b) => chonKhongGian(b.slug),
  "GET /api/token": async () => trangThaiToken(),
  "POST /api/luu_cau_hinh": async (b) => luuCauHinh(b),
  "POST /api/doi_token": async (b) => doiTokenVinhVien(b),
  "POST /api/luu_env": async (b) => ghiEnv(b),
  "GET /api/thong_ke_kg": async (_b, q) => thongKeKhongGian(q.get("slug")),
  "GET /api/thung_rac": async () => ({ thung_rac: thungRac(), don: donThungRac({ thu: true }) }),
  "POST /api/phuc_hoi": async (b) => phucHoiKhongGian(b.ten),
  "POST /api/don_rac": async () => donThungRac(),
  "POST /api/xoa_khong_gian": async (b) => xoaKhongGian(b.slug, b),
  "POST /api/tao_khong_gian": async (b) => taoKhongGian(b.slug, b),
  "GET /api/state": async () => ({ fb: await A.check().catch((e) => ({ loi: e.message })), local: A.localState(), checklist: A.checklist() }),
  "GET /api/posts": async (_b, q) => A.listPosts(Number(q.get("limit") || 10)),
  "GET /api/comments": async (_b, q) => A.listComments({ post_id: q.get("post_id") || undefined }),
  "GET /api/luu_tru": async () => ({ bai: AR.docTatCa() }),
  "POST /api/sinh_lai": async () => AR.sinhTatCa(),
  "POST /api/luu_bai": async (b) => AR.luuBai(b),
  "GET /api/mau": async () => D.mauCaption(),
  "GET /api/nhap": async () => ({ nhap: D.danhSachNhap(), local: A.localState() }),
  "POST /api/nhap": async (b) => D.luuNhap(b),
  "POST /api/nhap_xoa": async (b) => D.xoaNhap(b.id),
  "POST /api/da_dang_tay": async (b) => D.daDangTay(b),
  "POST /api/mo_finder": async (b) => D.moFinder(b.path),
  "GET /api/insights": async () => A.insights(),
  "GET /api/so_sanh": async (_b, q) => A.soSanh(Number(q.get("limit") || 25)),
  "GET /api/so_lieu_chuoi": async () => SL.chuoi(),
  "GET /api/post_insights": async (_b, q) => A.postInsights(q.get("post_id")),
  "GET /api/reel_status": async (_b, q) => A.reelStatus(q.get("video_id")),
  "POST /api/lint": async (b) => {
    const v = lintCaption(b.message || "");
    const words = (b.message || "").trim().split(/\s+/).filter(Boolean).length;
    return { vi_pham: v, so_tu: words, hop_le: v.length === 0 };
  },
  "POST /api/dryrun": async (b) => ({ DRY_RUN: A.setDryRun(!!b.on) }),
  "GET /api/cau_hinh": async () => A.cauHinh(),
  "POST /api/cau_hinh": async (b) => A.luuCauHinh({ page_id: b.page_id, token: b.token }),
  "GET /api/token_trangthai": async () => A.trangThaiToken(),
  "POST /api/doi_token": async (b) => A.doiTokenDaiHan(b),
  "GET /api/pipeline": async () => ({ files: P.listPipeline(), DRY_RUN: A.isDryRun() }),
  "POST /api/analyze": async (b) => P.analyze(b.path),
  "POST /api/khai_53": async (b) => P.khai53(b.path, b.tang),
  "POST /api/da_tu_dang": async (b) => P.ghiDaTuDang({ ...b, absPath: b.path }),
  "POST /api/ghi_chu": async (b) => P.luuGhiChu(b.path, b.text),
  "POST /api/sua_caption": async (b) => A.editCaption(b),
  "POST /api/cat_frame": async (b) => P.catFrame(b.path, { moi_giay: b.moi_giay || 2 }),
  "POST /api/caption": async (b) => P.saveCaption(b.path, b.text),
  "POST /api/ownership": async (b) => P.confirmOwnership(b.path, b.note),
  "POST /api/publish": async (b) => {
    let r;
    switch (b.type) {
      case "text": r = await A.publishText(b); break;
      case "photos": r = await A.publishPhotos(b); break;
      case "reel": r = await A.publishReel(b); break;
      case "video": r = await A.publishVideo(b); break;
      default: throw new Error(`type không hợp lệ: ${b.type}`);
    }
    // Đăng thật xong -> tự ghi sổ (luật D24) và chuyển file sang used/
    if (r?.da_dang && b.ghi_so) {
      const media = b.video_path || b.image_paths?.[0];
      const link = r.ket_qua_pha_3?.post_id
        ? `https://www.facebook.com/reel/${r.video_id}/`
        : r.post_id ? `https://www.facebook.com/${r.post_id}` : null;
      if (media) r.ghi_so = P.afterPublish({ absPath: media, link, loai: r.loai, ...b.ghi_so });
    }
    return r;
  },
  "POST /api/reply": async (b) => A.replyComment(b),
  "POST /api/hide": async (b) => A.hideComment(b),
  "POST /api/delete": async (b) => A.deletePost(b),
};

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host}`);
  const key = `${req.method} ${url.pathname}`;
  const send = (code, obj) => {
    res.writeHead(code, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
    res.end(JSON.stringify(obj));
  };

  if (url.pathname === "/" || url.pathname === "/index.html") {
    const html = fs.readFileSync(path.join(DIR, "index.html"));
    res.writeHead(200, { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" });
    return res.end(html);
  }

  // Upload: body là byte thô của file, tên và lời khai nằm ở query -> không cần parse multipart
  if (req.method === "POST" && url.pathname === "/api/upload") {
    try {
      const gioi_han = 300 * 1048576;
      const chunks = []; let n = 0;
      for await (const c of req) {
        n += c.length;
        if (n > gioi_han) { req.destroy(); return send(413, { loi: "File vượt 300MB" }); }
        chunks.push(c);
      }
      const q = url.searchParams;
      return send(200, P.nhanUpload({
        ten_goc: q.get("name") || "khong-ten",
        bytes: Buffer.concat(chunks),
        boi_canh: q.get("boi_canh") || "",
        nguon: q.get("nguon") || "",
        thoi_diem: q.get("thoi_diem") || "",
        dich: q.get("dich") || "inbox",
        trong_khung: q.get("trong_khung") || "",
      }));
    } catch (e) { return send(400, { loi: e.message }); }
  }

  if (url.pathname === "/media") {
    const want = path.resolve(url.searchParams.get("path") || "");
    const assets = path.resolve(path.join(DIR, "..", "assets"));
    if (!want.startsWith(assets + path.sep) || !fs.existsSync(want)) return send(403, { loi: "chỉ phục vụ file trong assets/" });
    const ext = path.extname(want).toLowerCase();
    const mime = { ".mp4": "video/mp4", ".mov": "video/quicktime", ".m4v": "video/x-m4v",
      ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".png": "image/png", ".webp": "image/webp", ".gif": "image/gif" }[ext] || "application/octet-stream";
    res.writeHead(200, { "Content-Type": mime, "Content-Length": fs.statSync(want).size, "Cache-Control": "no-store" });
    return fs.createReadStream(want).pipe(res);
  }

  const handler = ROUTES[key];
  if (!handler) return send(404, { loi: `Không có route: ${key}` });

  try {
    let body = {};
    if (req.method === "POST") {
      const chunks = [];
      for await (const c of req) chunks.push(c);
      const raw = Buffer.concat(chunks).toString("utf8");
      if (raw) body = JSON.parse(raw);
    }
    send(200, await handler(body, url.searchParams));
  } catch (e) {
    send(500, { loi: e.message });
  }
});

server.listen(PORT, "127.0.0.1", () => {
  console.log(`\n  Giao diện quản lý Tracy Nguyễn`);
  console.log(`  → http://127.0.0.1:${PORT}`);
  console.log(`  Chế độ: ${A.isDryRun() ? "THỬ (không đăng thật)" : "⚠️  ĐĂNG THẬT"}`);
  console.log(`  Ctrl+C để dừng\n`);
});
