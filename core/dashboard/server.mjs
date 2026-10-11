#!/usr/bin/env node
// Máy chủ cục bộ cho giao diện quản lý page Tracy Nguyễn.
// Chỉ nghe trên 127.0.0.1 -> không ai ngoài máy này truy cập được.
// Mọi hành động gọi qua mcp/lib/actions.mjs -> dùng CHUNG luật với MCP server.

import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { rootDir, chayTrongKhongGian, laKhongGianReup, lintCaption, dsKhongGian, chonKhongGian, taoKhongGian, thongKeKhongGian, xoaKhongGian, ghiEnv, trangThaiToken, luuCauHinh, doiTokenVinhVien, thungRac, donThungRac, phucHoiKhongGian } from "../lib/core.mjs";
import * as A from "../lib/actions.mjs";
import * as P from "../lib/pipeline.mjs";
import * as ST from "../lib/sangtao.mjs";
import * as AG from "../lib/agents.mjs";
import * as D from "../lib/drafts.mjs";
import * as SL from "../lib/solieu.mjs";
import * as AR from "../lib/archive.mjs";
import * as DH from "../lib/dinhhuong.mjs";
import * as LR from "../lib/luatcaption.mjs";
import * as YT from "../lib/youtube.mjs";

const DIR = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT || 8787);

const ROUTES = {
  "GET /api/khong_gian": async () => dsKhongGian(),
  // Hồ sơ page: định hướng chủ đề. Đọc/ghi tự do; bản "tự soạn" chỉ TRẢ VỀ NHÁP,
  // không tự lưu — chủ page phải xem rồi bấm lưu, vì đây là hàng rào chặn bài.
  "GET /api/dinh_huong": async () => DH.choGiaoDien(),
  "POST /api/dinh_huong": async (b) => DH.ghi(b.dinh_huong || b),
  "POST /api/dinh_huong_tu_soan": async () => AG.soanDinhHuong(),
  // Luật caption riêng của page. Trả cả nội dung thô để sửa tay lẫn bản đã đọc
  // được, để người dùng thấy ngay luật nào cú pháp sai mà bị bỏ qua.
  "GET /api/luat_rieng": async () => LR.choGiaoDien(),
  "POST /api/luat_rieng": async (b) => LR.ghi(b.text),
  "GET /api/luat_rieng_mau": async () => ({ text: LR.MAU }),
  "POST /api/luat_rieng_thu": async (b) => {
    const { luat, loi } = LR.docLuat(b.text ?? undefined);
    return { vi_pham: LR.apDung(b.caption || "", luat), so_luat: luat.length, loi };
  },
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
  // ClipNest hỏi video đã nhận tới đâu. khong_gian chọn page mà không đổi con trỏ của bảng điều khiển.
  "POST /api/clipnest/caption": async (b, q) => {
    if (!q.get("khong_gian")) throw new Error("Thiếu khong_gian (slug của page nhận video)");
    return chayTrongKhongGian(q.get("khong_gian"), () => P.nhanCaptionClipNest({ ma: b.ma, tieu_de: b.tieu_de, mo_ta: b.mo_ta }));
  },
  "GET /api/clipnest/trang_thai": async (_b, q) =>
    chayTrongKhongGian(q.get("khong_gian"), () => P.trangThaiClipNest(q.get("ma") || undefined)),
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
    const v = laKhongGianReup() ? [] : lintCaption(b.message || "");   // luật persona không áp cho page reup
    const words = (b.message || "").trim().split(/\s+/).filter(Boolean).length;
    return { vi_pham: v, so_tu: words, hop_le: v.length === 0 };
  },
  "POST /api/dryrun": async (b) => ({ DRY_RUN: A.setDryRun(!!b.on) }),
  "GET /api/cau_hinh": async () => A.cauHinh(),
  "POST /api/cau_hinh": async (b) => A.luuCauHinh({ page_id: b.page_id, token: b.token }),
  "GET /api/token_trangthai": async () => A.trangThaiToken(),
  "POST /api/doi_token": async (b) => A.doiTokenDaiHan(b),
  "GET /api/pipeline": async () => ({ files: P.listPipeline(), DRY_RUN: A.isDryRun(), che_do: laKhongGianReup() ? "reup" : null }),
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
  // ---- YouTube ----
  // Chỉ đọc cấu hình cục bộ (không gọi Google) -> mở tab Cấu hình không tốn quota.
  "GET /api/youtube": async () => YT.cauHinh(),
  "POST /api/youtube_cau_hinh": async (b) => YT.luuClient(b),
  "GET /api/youtube_auth_url": async () => YT.taoUrlXacThuc(),
  "POST /api/youtube_check": async () => YT.check(),
  "POST /api/youtube_ngat": async () => YT.ngatKetNoi(),
  "POST /api/youtube_publish": async (b) => {
    // File phải nằm trong assets/ của không gian đang chọn — không đăng file tuỳ ý trên máy.
    const goc = path.join(path.resolve(rootDir()), "assets") + path.sep;
    const abs = path.resolve(b.video_path || "");
    if (!abs.startsWith(goc)) throw new Error("Chỉ đăng được file nằm trong assets/ của không gian đang chọn");
    const r = await YT.publish({ ...b, video_path: abs });
    // Đăng thật xong -> ghi sổ (luật D24), chuyển mp4 + .srt + caption sang used/
    if (r?.da_dang && b.ghi_so) {
      r.ghi_so = P.afterPublish({
        absPath: abs, link: r.link, loai: r.loai, video_id: r.video_id,
        cach_dang: "qua API YouTube", ...b.ghi_so,
      });
    }
    return r;
  },
  "GET /api/sangtao": async () => ({
    cau_hinh: ST.cauHinh(),
    gia: {
      post: ST.uocGia({ loai: "post", so_shot: 2 }),
      reel: ST.uocGia({ loai: "reel", so_shot: 4, giay_moi_shot: 5 }),
    },
    giong_co_san: ST.giongCoSan(),
    day_chuyen: AG.AGENTS.map((a) => ({
      ma: a.ma, ten: a.ten, mo_ta: a.mo_ta, claude: !!a.claude, chi_loai: a.chi_loai || null,
      vai: a.vai || null, doc: a.doc || [], ra: a.ra || null, dat_tien: !!a.dat_tien,
    })),
    ho_so: AG.dsHoSo().slice(0, 20).map((h) => ({
      id: h.id, loai: h.loai, tieu_de: h.dl?.bien_kich?.tieu_de || h.chu_de || "(chưa có tên)",
      tao_luc: h.tao_luc, vong: h.vong, chi_phi: h.chi_phi,
      xong: h.buoc?.ban_giao?.trang_thai === "xong",
      diem: h.dl?.kiem_duyet?.diem ?? null,
      buoc: Object.fromEntries(Object.entries(h.buoc || {}).map(([k, v]) => [k, v.trang_thai])),
    })),
  }),
  "POST /api/sangtao_gia": async (b) => ST.uocGia(b),
  "POST /api/sangtao": async (b) => AG.chayWorkflow(b),
  "POST /api/sangtao_lai": async (b) => AG.chayLaiBuoc(b.id, b.ma, { ghi_chu: b.ghi_chu }),
  "GET /api/sangtao_hoso": async (_b, q) => AG.docHoSo(q.get("id")),
  "POST /api/sangtao_xoa": async (b) => AG.xoaHoSo(b.id),
  "POST /api/sangtao_nhanvat": async (b) => ST.taoNhanVat(b),
  "GET /api/nhan_su": async () => ({ nhan_su: AG.dsNhanSu(), cau_hinh: ST.cauHinh() }),
  // Sổ cảnh báo tính tiền — giao diện hỏi route này ở mọi tab, không riêng tab Sáng tạo,
  // vì đây là chuyện tiền: phải thấy dù đang mở tab nào.
  "GET /api/tinh_tien": async () => {
    const ds = ST.docCanhBao();
    const doi_kenh = ds.filter((d) => d.loai === "doi_sang_credit");
    const chan = ds.filter((d) => d.loai === "het_han_muc" || d.loai === "org_chan" || d.loai === "loi_thanh_toan");
    return {
      kenh: ST.cauHinh().kenh, tinh_tien: ST.cauHinh().tinh_tien,
      da_doi_sang_credit: doi_kenh.length > 0,
      lan_dau_doi: doi_kenh[0] || null,
      moi_nhat: ds[ds.length - 1] || null,
      so_lan: { doi_sang_credit: doi_kenh.length, bi_chan: chan.length, tong: ds.length },
      gan_day: ds.slice(-8),
      // model thật của 4 agent + tổng chi phí SDK đã báo lại, gom từ mọi hồ sơ
      agent: AG.AGENTS.filter((a) => a.claude).map((a) => ({ ma: a.ma, ten: a.ten, model: ST.modelCua(a.ma) })),
      da_tieu: (() => {
        let usd = 0, luot = 0;
        for (const h of AG.dsHoSo()) for (const b of Object.values(h.buoc || {}))
          if (b.chi_phi_that != null) { usd += b.chi_phi_that; luot++; }
        return { usd: +usd.toFixed(4), luot };
      })(),
    };
  },
  "POST /api/nhan_su_vai": async (b) => AG.ghiVai(b.ma, b.vai),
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

  // ClipNest gửi thành phẩm sang. Thân là byte thô như /api/upload; mọi lời khai nằm ở query.
  // khong_gian bắt buộc: gửi nhầm page còn tệ hơn là báo lỗi.
  if (req.method === "POST" && (url.pathname === "/api/clipnest/nhan" || url.pathname === "/api/clipnest/phu_de")) {
    try {
      const gioi_han = (url.pathname.endsWith("phu_de") ? 2 : 300) * 1048576;
      const chunks = []; let n = 0;
      for await (const c of req) {
        n += c.length;
        if (n > gioi_han) { req.destroy(); return send(413, { loi: `Thân yêu cầu vượt ${gioi_han / 1048576}MB` }); }
        chunks.push(c);
      }
      const q = url.searchParams;
      const kg = q.get("khong_gian");
      if (!kg) return send(400, { loi: "Thiếu khong_gian (slug của page nhận video)" });
      const body = Buffer.concat(chunks);
      const r = chayTrongKhongGian(kg, () => url.pathname.endsWith("phu_de")
        ? P.nhanPhuDeClipNest({ ma: q.get("ma"), srt: body.toString("utf8") })
        : P.nhanTuClipNest({
            ten_goc: q.get("name") || "khong-ten", bytes: body, ma: q.get("ma"),
            nguon_url: q.get("nguon_url"), nguon_nen_tang: q.get("nguon_nen_tang"), nguon_kenh: q.get("nguon_kenh"),
            tieu_de: q.get("tieu_de"), mo_ta: q.get("mo_ta"), quy_trinh: q.get("quy_trinh"), dich: q.get("dich"),
          }));
      return send(200, r);
    } catch (e) { return send(400, { loi: e.message }); }
  }

  // Phục vụ media để xem trước. Chỉ trong KHÔNG GIAN đang chọn (assets/ và
  // posts/drafts/ — nơi dây chuyền agent để keyframe với clip), và chỉ đuôi media.
  if (url.pathname === "/media") {
    const want = path.resolve(url.searchParams.get("path") || "");
    let goc;
    try { goc = path.resolve(rootDir()); } catch { return send(403, { loi: "chưa chọn không gian" }); }
    if (!want.startsWith(goc + path.sep)) return send(403, { loi: "chỉ phục vụ file trong không gian đang chọn" });
    const ext = path.extname(want).toLowerCase();
    const mime = { ".mp4": "video/mp4", ".mov": "video/quicktime", ".m4v": "video/x-m4v",
      ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".png": "image/png", ".webp": "image/webp", ".gif": "image/gif" }[ext];
    if (!mime) return send(403, { loi: "chỉ phục vụ ảnh và video" });
    if (!fs.existsSync(want)) return send(404, { loi: "không thấy file" });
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
