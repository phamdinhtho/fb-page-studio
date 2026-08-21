// Lưu trữ bài đăng như một câu chuyện đời.
// NGUỒN SỰ THẬT: mỗi bài một file posts/luu/<năm>/<ngày>-<slug>.md
// Các bảng tổng (NHAT-KY, _index, hồ sơ nhân vật/quán, jsonl) đều TỰ SINH từ đó.
// Không bao giờ sửa các file tự sinh bằng tay — sửa file bài rồi sinh lại.
import fs from "node:fs";
import path from "node:path";
import { rootDir, ghiFile, themDong } from "./core.mjs";
import * as SL from "./solieu.mjs";

const LUU = () => path.join(rootDir(), "posts/luu");
const MOC_LUAT = "2026-08-19"; // từ ngày có bộ luật; bài trước đó không lưu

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
  if (/^[[{]/.test(t)) { try { return JSON.parse(t) } catch { return t } }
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
  const phan = (ten) => (than.match(new RegExp(`## ${ten}\\n([\\s\\S]*?)(?=\\n## |$)`))?.[1] || "").trim();
  return {
    file, id: path.basename(file, ".md"), ...meta,
    caption: phan("Caption"), boi_canh: phan("Bối cảnh thật"), ghi_chu_luat: phan("Ghi chú luật"),
  };
}

export function docTatCa() {
  if (!fs.existsSync(LUU())) return [];
  const out = [];
  for (const nam of fs.readdirSync(LUU()).filter((d) => /^\d{4}$/.test(d))) {
    for (const f of fs.readdirSync(path.join(LUU(), nam)).filter((f) => f.endsWith(".md"))) {
      try { out.push(parse(path.join(LUU(), nam, f))) } catch { /* bỏ file lỗi */ }
    }
  }
  return out.sort((a, b) => String(b.ngay).localeCompare(String(a.ngay)));
}

export function luuBai(b) {
  const ngay = b.ngay || new Date().toISOString();
  if (ngay.slice(0, 10) < MOC_LUAT) return { bo_qua: true, ly_do: `bài trước ${MOC_LUAT} — không lưu trữ (chủ page đã chốt)` };
  const nam = ngay.slice(0, 4);
  const dir = path.join(LUU(), nam);
  fs.mkdirSync(dir, { recursive: true });
  const id = b.id || `${ngay.slice(0, 10)}-${slug(b.tieu_de || b.quan || (b.caption || "").split(/\s+/).slice(0, 5).join("-"))}`;
  const file = path.join(dir, `${id}.md`);

  const meta = {
    ngay, tru: b.tru ?? null, loai: b.loai ?? null, cach_dang: b.cach_dang ?? null,
    link: b.link ?? null, post_id: b.post_id ?? null, video_id: b.video_id ?? null,
    media: b.media ? path.relative(rootDir(), b.media) : null,
    quan: b.quan ?? null, nhan_vat: b.nhan_vat ?? [], canon: b.canon ?? [],
    so_lieu: b.so_lieu ?? null, cap_nhat: new Date().toISOString(),
  };
  const noi_dung = `---\n${Object.entries(meta).map(([k, v]) => `${k}: ${ghi(v)}`).join("\n")}\n---\n\n` +
    `## Caption\n${(b.caption || "").trim()}\n\n` +
    `## Bối cảnh thật\n${(b.boi_canh || "").trim() || "(chưa ghi)"}\n\n` +
    `## Ghi chú luật\n${(b.ghi_chu_luat || "").trim() || "(không có)"}\n`;
  ghiFile(file, noi_dung);
  return { da_luu: true, id, file, ...sinhTatCa() };
}

// ---------- CÁC BẢNG TỰ SINH ----------
/** Đọc trụ nội dung + chỉ tiêu từ 06-content-pillars.md của KHÔNG GIAN đang chọn.
 *  Không gắn cứng, vì mỗi page có bộ trụ khác nhau. */
export function docTru() {
  try {
    const s = fs.readFileSync(path.join(rootDir(), "06-content-pillars.md"), "utf8");
    const ra = {};
    for (const m of s.matchAll(/^\|\s*(\d+)\s*\|\s*\*\*(.+?)\*\*\s*\|[^|]*\|\s*(\d+)\s*\|/gm)) {
      ra[`Trụ ${m[1]} ${m[2].trim()}`] = +m[3];
    }
    return ra;
  } catch { return {}; }
}

const CANH_BAO = "<!-- FILE TỰ SINH từ posts/luu/ — đừng sửa tay, sửa file bài rồi sinh lại -->";
const dm = (iso) => { const d = new Date(iso); return d.toLocaleDateString("vi-VN", { day: "2-digit", month: "2-digit", year: "numeric" }); };
const gio = (iso) => { const d = new Date(iso); return d.toLocaleTimeString("vi-VN", { hour: "2-digit", minute: "2-digit" }); };

function sinhNhatKy(bai) {
  const theoThang = {};
  for (const b of [...bai].reverse()) {
    const k = String(b.ngay).slice(0, 7);
    (theoThang[k] ||= []).push(b);
  }
  const thang = (k) => { const [y, m] = k.split("-"); return `Tháng ${+m}/${y}` };
  let s = `# Nhật ký Tracy Nguyễn\n\n${CANH_BAO}\n\n` +
    `Đọc từ trên xuống là câu chuyện theo thời gian. Bài trước ${MOC_LUAT} không có ở đây.\n` +
    `**Trước khi viết bài mới, đọc file này** — để không nói ngược với chuyện đã kể.\n\n---\n`;
  for (const k of Object.keys(theoThang).sort()) {
    s += `\n## ${thang(k)}\n`;
    for (const b of theoThang[k]) {
      s += `\n### ${dm(b.ngay)} · ${gio(b.ngay)}${b.quan ? ` · ${b.quan}` : ""}\n`;
      s += `${b.caption || "(không có caption)"}\n\n`;
      if (b.boi_canh && b.boi_canh !== "(chưa ghi)") s += `> ${b.boi_canh.replace(/\n/g, "\n> ")}\n\n`;
      const ct = [];
      if (b.tru) ct.push(b.tru);
      if (b.loai) ct.push(b.loai);
      if (b.cach_dang) ct.push(b.cach_dang);
      if (b.so_lieu?.xem != null) ct.push(`${b.so_lieu.xem} lượt xem`);
      if (b.link) ct.push(`[bài](${b.link})`);
      if (ct.length) s += `*${ct.join(" · ")}*\n`;
      if (b.canon?.length) s += `\n**Chi tiết đời sống bài này tạo ra:**\n${b.canon.map((c) => `- ${c}`).join("\n")}\n`;
    }
  }
  return s;
}

function sinhHoSoNhanVat(bai) {
  const map = {};
  for (const b of bai) for (const n of (b.nhan_vat || [])) (map[n] ||= []).push(b);
  let s = `# Hồ sơ nhân vật — ai đã xuất hiện, ở bài nào\n\n${CANH_BAO}\n\n` +
    `Danh sách nhân vật gốc ở \`04-relationships.md\`. File này chỉ thống kê lần xuất hiện thật.\n`;
  if (!Object.keys(map).length) return s + `\n*Chưa có bài nào nhắc nhân vật nào.*\n`;
  for (const [ten, ds] of Object.entries(map).sort((a, b) => b[1].length - a[1].length)) {
    s += `\n## ${ten} — ${ds.length} lần\n`;
    for (const b of ds) s += `- **${dm(b.ngay)}**: ${(b.caption || "").slice(0, 110)}${b.link ? ` · [bài](${b.link})` : ""}\n`;
  }
  return s;
}

function sinhHoSoQuan(bai) {
  const map = {};
  for (const b of bai) if (b.quan) (map[b.quan] ||= []).push(b);
  let s = `# Hồ sơ quán đã review\n\n${CANH_BAO}\n\n` +
    `Luật H50: chỉ review quán đã tới thật. Luật D25: không review lại trong 12 tháng.\n`;
  if (!Object.keys(map).length) return s + `\n*Chưa review quán nào kể từ ${MOC_LUAT}.*\n`;
  s += `\n| Quán | Số bài | Lần gần nhất | Được review lại từ |\n|---|---|---|---|\n`;
  for (const [q, ds] of Object.entries(map)) {
    const moi = ds.map((x) => x.ngay).sort().at(-1);
    const lai = new Date(new Date(moi).getTime() + 365 * 864e5);
    s += `| ${q} | ${ds.length} | ${dm(moi)} | ${dm(lai.toISOString())} |\n`;
  }
  for (const [q, ds] of Object.entries(map)) {
    s += `\n## ${q}\n`;
    for (const b of ds) s += `- **${dm(b.ngay)}** — ${(b.caption || "").slice(0, 140)}\n`;
  }
  return s;
}

function sinhIndex(bai) {
  let s = `# Sổ bài đã đăng\n\n${CANH_BAO}\n\nMới nhất ở trên. Nguồn: \`posts/luu/\`.\n\n`;
  s += `| Ngày | Giờ | Trụ | Loại | Cách đăng | Quán | Câu mở bài | Xem | Link |\n|---|---|---|---|---|---|---|---|---|\n`;
  for (const b of bai) {
    const mo = (b.caption || "").split(/\s+/).slice(0, 5).join(" ");
    s += `| ${dm(b.ngay)} | ${gio(b.ngay)} | ${b.tru || "—"} | ${b.loai || "—"} | ${b.cach_dang || "—"} | ${b.quan || "—"} | "${mo}…" | ${b.so_lieu?.xem ?? "—"} | ${b.link ? `[mở](${b.link})` : "—"} |\n`;
  }
  // đếm trụ
  const dem = {};
  for (const b of bai) if (b.tru) dem[b.tru] = (dem[b.tru] || 0) + 1;
  const CAN = docTru();
  s += `\n## Đếm trụ nội dung (chu kỳ 20 bài)\n`;
  for (const [t, c] of Object.entries(CAN)) s += `- ${t}: ${dem[t] || 0}/${c}\n`;
  // media đã dùng
  s += `\n## Media đã dùng (không dùng lại trong 90 ngày)\n| File | Ngày dùng | Dùng lại từ |\n|---|---|---|\n`;
  for (const b of bai) if (b.media) {
    const lai = new Date(new Date(b.ngay).getTime() + 90 * 864e5);
    s += `| \`${path.basename(b.media)}\` | ${dm(b.ngay)} | ${dm(lai.toISOString())} |\n`;
  }
  return s;
}

export function sinhTatCa() {
  const bai = docTatCa();
  const ra = {
    "NHAT-KY.md": sinhNhatKy(bai),
    "HO-SO-NHAN-VAT.md": sinhHoSoNhanVat(bai),
    "HO-SO-QUAN.md": sinhHoSoQuan(bai),
    "posts/_index.md": sinhIndex(bai),
  };
  for (const [f, noi_dung] of Object.entries(ra)) ghiFile(path.join(rootDir(), f), noi_dung);
  ghiFile(path.join(rootDir(), "posts/archive.jsonl"),
    bai.map((b) => JSON.stringify({ ...b, file: path.relative(rootDir(), b.file) })).join("\n") + (bai.length ? "\n" : ""));
  return { so_bai: bai.length, da_sinh: [...Object.keys(ra), "posts/archive.jsonl"] };
}

export function capNhatSoLieu(id, so_lieu) {
  const bai = docTatCa().find((b) => b.id === id);
  if (!bai) throw new Error(`không thấy bài: ${id}`);
  let s = fs.readFileSync(bai.file, "utf8");
  s = s.replace(/^so_lieu:.*$/m, `so_lieu: ${JSON.stringify(so_lieu)}`);
  ghiFile(bai.file, s);
  // frontmatter chỉ giữ số mới nhất -> ghi thêm 1 dòng vào chuỗi để không mất lịch sử
  try { if (bai.post_id) SL.ghiDo([{ ...so_lieu, post_id: bai.post_id, ngay_dang: bai.ngay, loai: bai.loai }]); } catch { /* không chặn */ }
  return { da_cap_nhat: id, so_lieu, ...sinhTatCa() };
}
