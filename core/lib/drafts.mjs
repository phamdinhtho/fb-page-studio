// Soạn nội dung để ĐĂNG TAY: quản lý bản nháp, đọc mẫu caption,
// và ghi sổ sau khi chủ page đã tự đăng trên app (luật D24 vẫn được giữ).
import fs from "node:fs";
import path from "node:path";
import { execFile } from "node:child_process";
import { lintCaption, rootDir, ghiFile } from "./core.mjs";
import { afterPublish } from "./pipeline.mjs";

const DRAFTS = () => path.join(rootDir(), "posts/drafts");
const DA_DANG = () => path.join(DRAFTS(), "da-dang");
const MAU = () => path.join(rootDir(), "08-post-templates.md");

const slug = (s) => String(s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/đ/gi, "d")
  .toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40) || "khong-ten";

// Đọc 08-post-templates.md -> danh sách mẫu, mỗi mẫu có khung và ví dụ
export function mauCaption() {
  let s = "";
  try { s = fs.readFileSync(MAU(), "utf8"); } catch { return [] }
  const out = [];
  const khoi = s.split(/\n## /).slice(1);
  for (const k of khoi) {
    const ten = k.split("\n")[0].replace(/\*\*/g, "").trim();
    const ma = ten.match(/^(T[\w]+)\./)?.[1];
    if (!ma) continue;
    const khung = k.match(/```\n([\s\S]*?)```/)?.[1]?.trim() || "";
    const vd = [...k.matchAll(/^> (.*)$/gm)].map((m) => m[1]).join("\n");
    out.push({ ma, ten, khung, vi_du: vd });
  }
  return out;
}

function docNhap(file) {
  const s = fs.readFileSync(file, "utf8");
  const m = s.match(/^---\n([\s\S]*?)\n---\n([\s\S]*)$/);
  const meta = {};
  if (m) for (const line of m[1].split("\n")) {
    const g = line.match(/^(\w+):\s*(.*)$/);
    if (g) meta[g[1]] = g[2].trim();
  }
  const caption = (m ? m[2] : s).trim();
  const st = fs.statSync(file);
  const vp = caption ? lintCaption(caption) : [];
  return {
    id: path.basename(file, ".md"), file,
    ...meta,
    caption,
    so_tu: caption ? caption.split(/\s+/).filter(Boolean).length : 0,
    vi_pham: vp,
    sua_luc: st.mtime.toISOString(),
  };
}

export function danhSachNhap() {
  fs.mkdirSync(DRAFTS(), { recursive: true });
  return fs.readdirSync(DRAFTS()).filter((f) => f.endsWith(".md"))
    .map((f) => docNhap(path.join(DRAFTS(), f)))
    .sort((a, b) => b.sua_luc.localeCompare(a.sua_luc));
}

export function luuNhap({ id, tru, mau, quan, media, chi_tiet_moi, khung_gio, caption }) {
  fs.mkdirSync(DRAFTS(), { recursive: true });
  const d = new Date();
  const stamp = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  const _id = id || `${stamp}-${slug(quan || tru || "nhap")}`;
  const file = path.join(DRAFTS(), `${_id}.md`);
  const meta = [
    `tru: ${tru || ""}`, `mau: ${mau || ""}`, `quan: ${quan || ""}`,
    `media: ${media || ""}`, `khung_gio: ${khung_gio || ""}`,
    `chi_tiet_moi: ${chi_tiet_moi || ""}`,
  ].join("\n");
  ghiFile(file, `---\n${meta}\n---\n${String(caption || "").trim()}\n`);
  return docNhap(file);
}

export function xoaNhap(id) {
  const f = path.join(DRAFTS(), `${path.basename(id)}.md`);
  if (!fs.existsSync(f)) throw new Error(`Không thấy bản nháp: ${id}`);
  fs.unlinkSync(f);
  return { da_xoa: true, id };
}

// Chủ page đã tự đăng trên app -> ghi sổ y như đăng qua API
export function daDangTay({ id, link }) {
  const f = path.join(DRAFTS(), `${path.basename(id)}.md`);
  if (!fs.existsSync(f)) throw new Error(`Không thấy bản nháp: ${id}`);
  const n = docNhap(f);
  let ghi_so = { ghi_chu: "không có file media gắn với bản nháp — chỉ ghi dòng vào sổ" };
  if (n.media && fs.existsSync(n.media)) {
    // ghi caption vào sidecar để afterPublish lấy câu mở bài
    ghiFile(n.media.replace(/\.[^.]+$/, ".caption.md"), n.caption + "\n");
    ghi_so = afterPublish({ absPath: n.media, tru: n.tru, link, loai: "reel",
      cach_dang: "đăng tay trên app", chi_tiet_moi: n.chi_tiet_moi, quan: n.quan });
  }
  fs.mkdirSync(DA_DANG(), { recursive: true });
  const dich = path.join(DA_DANG(), path.basename(f));
  ghiFile(f, fs.readFileSync(f, "utf8").replace(/^---\n/, `---\nda_dang_tay: ${new Date().toISOString()}\nlink: ${link || ""}\n`));
  fs.renameSync(f, dich);
  return { da_ghi_so: true, id, link: link || null, nhap_chuyen_vao: dich, ghi_so };
}

// Mở Finder tại file để kéo-thả vào app Facebook
export function moFinder(p) {
  const abs = path.resolve(p);
  if (!abs.startsWith(path.join(rootDir(), "assets"))) throw new Error("chỉ mở được file trong assets/");
  if (!fs.existsSync(abs)) throw new Error("không thấy file");
  execFile("open", ["-R", abs], () => {});
  return { da_mo: true, duong_dan: abs };
}
