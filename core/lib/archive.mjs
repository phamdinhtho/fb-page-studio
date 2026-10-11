// Sổ bài đã đăng của một nơi đăng: mỗi bài một file posts/luu/<năm>/<ngày>-<slug>.md (frontmatter + caption).
// Dùng để hiện lại bài, link, và chống đăng trùng. Nguồn sự thật về nội dung hiện tại vẫn là nền tảng (Facebook / YouTube).
import fs from "node:fs";
import path from "node:path";
import { rootDir, ghiFile } from "./core.mjs";

const LUU = () => path.join(rootDir(), "posts/luu");

const slug = (s) => String(s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/đ/gi, "d")
  .toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 45) || "khong-ten";

// ID của Facebook dài hơn Number.MAX_SAFE_INTEGER -> phải giữ nguyên dạng chuỗi
const LA_ID = (k) => /(^|_)id$/.test(k);
const doc = (v, k = "") => {
  const t = String(v ?? "").trim();
  if (t === "" || t === "null") return null;
  if (LA_ID(k)) return t;
  if (t === "true") return true;
  if (t === "false") return false;
  if (/^-?\d+(\.\d+)?$/.test(t)) return +t;
  if (/^[[{]/.test(t)) { try { return JSON.parse(t); } catch { return t; } }
  return t;
};
const ghi = (v) => (v === null || v === undefined) ? "null"
  : (typeof v === "object") ? JSON.stringify(v) : String(v);

function parse(file) {
  const s = fs.readFileSync(file, "utf8");
  const m = s.match(/^---\n([\s\S]*?)\n---\n([\s\S]*)$/);
  const meta = {};
  if (m) for (const line of m[1].split("\n")) {
    const g = line.match(/^([a-z_]+):\s*(.*)$/);
    if (g) meta[g[1]] = doc(g[2], g[1]);
  }
  const than = m ? m[2] : s;
  const caption = (than.match(/## Caption\n([\s\S]*?)(?=\n## |$)/)?.[1] || "").trim();
  return { file, id: path.basename(file, ".md"), ...meta, caption };
}

function viet(file, meta, caption) {
  const dau = Object.entries(meta).map(([k, v]) => `${k}: ${ghi(v)}`).join("\n");
  ghiFile(file, `---\n${dau}\n---\n\n## Caption\n${(caption || "").trim()}\n`);
}

/** Ghi một bài vừa đăng. `id` có thể truyền vào để một video đăng hai nơi thành hai bài không ghi đè nhau. */
export function luuBai(b) {
  const ngay = b.ngay || new Date().toISOString();
  const dir = path.join(LUU(), ngay.slice(0, 4));
  fs.mkdirSync(dir, { recursive: true });
  const id = b.id || `${ngay.slice(0, 10)}-${slug(b.tieu_de || (b.caption || "").split(/\s+/).slice(0, 5).join("-"))}`;
  const meta = {
    ngay, loai: b.loai ?? null, cach_dang: b.cach_dang ?? null, link: b.link ?? null,
    post_id: b.post_id ?? null, video_id: b.video_id ?? null,
    media: b.media ? path.relative(rootDir(), b.media) : null,
    cap_nhat: new Date().toISOString(),
  };
  const file = path.join(dir, `${id}.md`);
  viet(file, meta, b.caption);
  return { da_luu: true, id, file };
}

export function docTatCa() {
  if (!fs.existsSync(LUU())) return [];
  const out = [];
  for (const nam of fs.readdirSync(LUU()).filter((d) => /^\d{4}$/.test(d))) {
    for (const f of fs.readdirSync(path.join(LUU(), nam)).filter((f) => f.endsWith(".md"))) {
      try { out.push(parse(path.join(LUU(), nam, f))); } catch { /* bỏ file lỗi */ }
    }
  }
  return out.sort((a, b) => String(b.ngay).localeCompare(String(a.ngay)));
}

const khop = (b, idNenTang) => [b.post_id, b.video_id].some((x) => x != null && String(x) === String(idNenTang));

/** Sau khi sửa caption / tiêu đề trên nền tảng: cập nhật bản ghi cục bộ của bài đó (nếu bài do Studio đăng). */
export function capNhatTheoId(idNenTang, { caption }) {
  let n = 0;
  for (const b of docTatCa()) {
    if (!khop(b, idNenTang)) continue;
    const { file, id, caption: cu, ...meta } = b;
    viet(file, { ...meta, cap_nhat: new Date().toISOString() }, caption ?? cu);
    n++;
  }
  return n;
}

/** Sau khi xoá bài trên nền tảng: bỏ bản ghi cục bộ. */
export function xoaTheoId(idNenTang) {
  let n = 0;
  for (const b of docTatCa()) {
    if (!khop(b, idNenTang)) continue;
    try { fs.unlinkSync(b.file); n++; } catch { /* đã mất thì thôi */ }
  }
  return n;
}

/** Tên file media đã nằm trong sổ: để kiểm trùng theo tên. */
export function tenMediaDaDang() {
  return new Set(docTatCa().map((b) => (b.media ? path.basename(String(b.media)) : null)).filter(Boolean));
}
