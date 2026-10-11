// Lõi dùng chung cho MCP server và dashboard.
// Sửa luật lint ở ĐÂY, cả hai nơi cùng đổi -> không bao giờ lệch nhau.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { AsyncLocalStorage } from "node:async_hooks";
// Vòng tròn import có chủ ý: luatcaption.mjs cũng import rootDir/ghiFile/boDau từ đây.
// An toàn vì KHÔNG bên nào đụng bên kia ở CẤP MODULE — cả hai chỉ gọi nhau trong thân
// hàm, lúc đó cả hai đã nạp xong. Đổi thành gọi ở cấp module là vỡ ngay.
import * as LR from "./luatcaption.mjs";

const API = "https://graph.facebook.com/v21.0";

// ---- KHÔNG GIAN (mỗi page một ngữ cảnh riêng) ----
const CORE_DIR = path.dirname(path.dirname(fileURLToPath(import.meta.url)));  // .../core
const PROJECT_DIR = path.dirname(CORE_DIR);                                    // .../social-content-studio
const KG_DIR = path.join(PROJECT_DIR, "khong-gian");
const REG = path.join(KG_DIR, "_current.json");

/** Ghi một biến vào .env của không gian đang chọn. Dùng cho giao diện Cấu hình. */
function ghiEnv(cap) {
  const f = path.join(rootDir(), ".env");
  let s = fs.existsSync(f) ? fs.readFileSync(f, "utf8") : "";
  for (const [k, v] of Object.entries(cap)) {
    if (!/^[A-Z0-9_]+$/.test(k)) throw new Error(`tên biến không hợp lệ: ${k}`);
    const val = String(v ?? "").replace(/[\r\n]/g, "").trim();
    s = new RegExp(`^\\s*${k}\\s*=.*$`, "m").test(s)
      ? s.replace(new RegExp(`^\\s*${k}\\s*=.*$`, "m"), `${k}=${val}`)
      : s.trimEnd() + `\n${k}=${val}\n`;
  }
  fs.writeFileSync(f, s, { mode: 0o600 });
  _cache = { key: "", mtime: 0, env: {} }; PAGE_TOKEN = null;
  return { da_ghi: Object.keys(cap), file: f };
}

/** Trạng thái token của không gian đang chọn — token bị che, không trả về nguyên văn. */
function trangThaiToken() {
  const t = layToken(), id = layPageId();
  return {
    khong_gian: path.basename(rootDir()),
    page_id: id || null,
    co_token: !!t,
    token_che: t ? `${t.slice(0, 8)}…${t.slice(-4)} (${t.length} ký tự)` : null,
    env_file: `khong-gian/${path.basename(rootDir())}/.env`,
  };
}

// _current.json CHỈ giữ con trỏ máy cá nhân, và TỰ SINH khi thiếu.
// Không đưa vào git: mỗi lần đổi page sẽ thành một diff rác, và git pull sẽ
// ép đổi không gian đang làm của người khác.
// Danh tính page (tên, mô tả) nằm ở khong-gian/<slug>/page.json — cái đó mới theo dõi.

function quetThuMuc() {
  try {
    return fs.readdirSync(KG_DIR, { withFileTypes: true })
      .filter((e) => e.isDirectory() && !e.name.startsWith("_") && !e.name.startsWith("."))
      .map((e) => e.name).sort();
  } catch { return []; }
}

function docPage(slug) {
  try {
    const d = JSON.parse(fs.readFileSync(path.join(KG_DIR, slug, "page.json"), "utf8"));
    return { ten: d.ten || slug, mo_ta: d.mo_ta || null, che_do: d.che_do || null };
  } catch { return { ten: slug, mo_ta: null, che_do: null }; }
}
function ghiPage(slug, { ten, mo_ta, che_do } = {}) {
  const f = path.join(KG_DIR, slug, "page.json");
  const cu = docPage(slug);
  fs.mkdirSync(path.dirname(f), { recursive: true });
  const che = che_do === undefined ? cu.che_do : che_do;   // không truyền thì giữ nguyên, không làm rơi cờ
  fs.writeFileSync(f, JSON.stringify({ ten: ten ?? cu.ten, mo_ta: mo_ta ?? cu.mo_ta, ...(che ? { che_do: che } : {}) }, null, 2) + "\n");
  return { da_ghi: f };
}

function docDangKy() {
  let cur = null;
  try { cur = JSON.parse(fs.readFileSync(REG, "utf8")).current || null; } catch { /* chưa có file */ }
  const ds = quetThuMuc();
  // con trỏ thiếu hoặc trỏ vào thư mục không còn -> tự chọn cái đầu rồi ghi lại
  if (!cur || !ds.includes(cur)) {
    cur = ds[0] || null;
    if (cur) ghiDangKy({ current: cur });
  }
  return { current: cur };
}
function ghiDangKy(d) {
  fs.mkdirSync(KG_DIR, { recursive: true });
  fs.writeFileSync(REG, JSON.stringify({ current: d.current }, null, 2) + "\n");
}

// Một yêu cầu từ bên ngoài (ClipNest gửi file) phải vào ĐÚNG page mà không đổi con trỏ
// _current.json — con trỏ là chuyện của người đang mở bảng điều khiển. AsyncLocalStorage
// giữ slug trong suốt chuỗi await của yêu cầu đó, nên hai yêu cầu song song không đạp nhau.
const _theoYeuCau = new AsyncLocalStorage();
const SLUG_OK = /^[a-z0-9-]{2,40}$/;

/** Chạy fn với rootDir() trỏ vào không gian `slug`. Không truyền slug thì chạy như thường. */
function chayTrongKhongGian(slug, fn) {
  if (!slug) return fn();
  if (!SLUG_OK.test(slug) || !fs.existsSync(path.join(KG_DIR, slug))) throw new Error(`Không có không gian: ${slug}`);
  return _theoYeuCau.run(slug, fn);
}

/** Thư mục của không gian đang chọn — MỌI đường dẫn dữ liệu đều tính từ đây. */
function rootDir() {
  const rieng = _theoYeuCau.getStore();
  if (rieng) return path.join(KG_DIR, rieng);
  const d = docDangKy();
  if (!d.current) throw new Error(`Chưa chọn không gian nào. Sửa ${REG} hoặc gọi chonKhongGian().`);
  const p = path.join(KG_DIR, d.current);
  if (!fs.existsSync(p)) throw new Error(`Không gian "${d.current}" không tồn tại: ${p}`);
  return p;
}

/** Không gian đang dùng có bật chế độ reup (nhận video từ ClipNest, nguồn là của người khác) không. */
const laKhongGianReup = (slug) => docPage(slug || path.basename(rootDir())).che_do === "reup";

function dsKhongGian() {
  let don = null;
  try { don = donThungRac(); } catch { /* không có thùng rác */ }
  const d = docDangKy();
  const thuMuc = quetThuMuc();
  return {
    dang_chon: d.current,
    thung_rac: (() => { try { return thungRac() } catch { return [] } })(),
    vua_xoa_han: don?.da_xoa_han?.length ? don.da_xoa_han : null,
    danh_sach: thuMuc.map((slug) => {
      const m = docPage(slug);
      let env = {};
      try {
        for (const line of fs.readFileSync(path.join(KG_DIR, slug, ".env"), "utf8").split("\n")) {
          const g = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
          if (g) env[g[1]] = g[2].replace(/^["']|["']$/g, "").trim();
        }
      } catch {}
      return {
        slug, ten: m.ten || slug, mo_ta: m.mo_ta || null, che_do: m.che_do || null,
        page_id: env.FB_PAGE_ID || null,   // chỉ một nguồn: .env
        co_token: !!env.FB_PAGE_ACCESS_TOKEN,
        dry_run: String(env.FB_DRY_RUN ?? "true").toLowerCase() !== "false",
        dang_chon: slug === d.current,
      };
    }),
  };
}

function chonKhongGian(slug) {
  if (!fs.existsSync(path.join(KG_DIR, slug))) throw new Error(`Không có không gian: ${slug}`);
  ghiDangKy({ current: slug });
  PAGE_TOKEN = null; _cache = { key: "", mtime: 0, env: {} };  // đổi page -> bỏ token cũ
  return dsKhongGian();
}

const RAC = () => path.join(KG_DIR, "_da-xoa");
const GIU_NGAY = 30;  // thùng rác giữ 30 ngày rồi tự xoá hẳn

function ngayTuTen(ten) {
  const m = ten.match(/__(\d{4})-(\d{2})-(\d{2})-(\d{2})-(\d{2})-(\d{2})$/);
  if (!m) return null;
  return new Date(Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]));
}

/** Danh sách trong thùng rác, kèm số ngày còn lại trước khi bị xoá hẳn. */
function thungRac() {
  let ds = [];
  try { ds = fs.readdirSync(RAC(), { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => e.name); } catch { return [] }
  return ds.map((ten) => {
    const d = ngayTuTen(ten);
    const troi = d ? (Date.now() - d.getTime()) / 864e5 : 0;
    let bytes = 0, so_file = 0;
    const dem = (dir) => { for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const f = path.join(dir, e.name);
      if (e.isDirectory()) dem(f); else { so_file++; try { bytes += fs.statSync(f).size } catch {} } } };
    try { dem(path.join(RAC(), ten)) } catch {}
    return {
      ten, slug: ten.split("__")[0],
      xoa_luc: d ? d.toISOString() : null,
      da_troi_ngay: +troi.toFixed(1),
      con_lai_ngay: Math.max(0, +(GIU_NGAY - troi).toFixed(1)),
      qua_han: troi >= GIU_NGAY,
      so_file, dung_luong_MB: +(bytes / 1048576).toFixed(1),
    };
  }).sort((a, b) => (a.con_lai_ngay - b.con_lai_ngay));
}

/** Xoá hẳn những thứ đã quá 30 ngày trong thùng rác. Chạy tự động mỗi lần liệt kê không gian. */
function donThungRac({ thu = false } = {}) {
  const da_xoa = [];
  for (const r of thungRac()) {
    if (!r.qua_han) continue;
    if (!thu) fs.rmSync(path.join(RAC(), r.ten), { recursive: true, force: true });
    da_xoa.push({ ten: r.ten, da_troi_ngay: r.da_troi_ngay, dung_luong_MB: r.dung_luong_MB });
  }

  return { giu_ngay: GIU_NGAY, da_xoa_han: da_xoa, con_trong_rac: thungRac().length };
}

/** Lấy lại một không gian từ thùng rác. */
function phucHoiKhongGian(ten) {
  const nguon = path.join(RAC(), ten);
  if (!fs.existsSync(nguon)) throw new Error(`Không có trong thùng rác: ${ten}`);
  const slug = ten.split("__")[0];
  const dich = path.join(KG_DIR, slug);
  if (fs.existsSync(dich)) throw new Error(`Đã có không gian "${slug}" — đổi tên trước khi phục hồi`);
  fs.renameSync(nguon, dich);
  return { da_phuc_hoi: slug, thu_muc: dich };
}

/** Đếm những gì sẽ mất khi xoá một không gian — dùng để hiện cảnh báo TRƯỚC khi xoá. */
function thongKeKhongGian(slug) {
  const dir = path.join(KG_DIR, slug);
  if (!fs.existsSync(dir)) throw new Error(`Không có không gian: ${slug}`);
  let so_file = 0, bytes = 0;
  const dem = (d) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const f = path.join(d, e.name);
      if (e.isDirectory()) dem(f);
      else { so_file++; try { bytes += fs.statSync(f).size; } catch {} }
    }
  };
  dem(dir);
  const soTrong = (rel, loc) => {
    try { return fs.readdirSync(path.join(dir, rel)).filter(loc).length; } catch { return 0 }
  };
  const md = (f) => /\.md$/i.test(f);
  const media = (f) => /\.(mp4|mov|m4v|jpe?g|png|webp|gif|heic)$/i.test(f);
  let bai_luu = 0;
  try {
    for (const nam of fs.readdirSync(path.join(dir, "posts/luu")).filter((d) => /^\d{4}$/.test(d)))
      bai_luu += fs.readdirSync(path.join(dir, "posts/luu", nam)).filter(md).length;
  } catch {}
  let env = {};
  try {
    for (const line of fs.readFileSync(path.join(dir, ".env"), "utf8").split("\n")) {
      const g = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
      if (g) env[g[1]] = g[2].trim();
    }
  } catch {}
  return {
    slug, ten: docPage(slug).ten,
    dang_chon: docDangKy().current === slug,
    la_cuoi_cung: Object.keys(dsKhongGian().danh_sach.reduce((a, k) => (a[k.slug] = 1, a), {})).length <= 1,
    se_mat: {
      bai_da_luu_tru: bai_luu,
      media_da_dung: soTrong("assets/used", media),
      media_cho_dang: soTrong("assets/inbox", media) + soTrong("assets/bank", media),
      ban_nhap: soTrong("posts/drafts", md),
      file_luat_persona: fs.readdirSync(dir).filter((f) => /^(\d\d-|NHAT-KY|HO-SO|QUY-TRINH|README)/.test(f)).length,
      tong_file: so_file,
      dung_luong_MB: +(bytes / 1048576).toFixed(1),
      co_token: !!env.FB_PAGE_ACCESS_TOKEN,
      page_id: env.FB_PAGE_ID || null,
    },
  };
}

/** Xoá = CHUYỂN VÀO THÙNG RÁC khong-gian/_da-xoa/, không rm thật. Bắt buộc confirm đúng slug. */
function xoaKhongGian(slug, { confirm, xoa_han } = {}) {
  const tk = thongKeKhongGian(slug);
  if (confirm !== slug) {
    return {
      da_xoa: false,
      canh_bao: `Chưa xoá. Muốn xoá thì truyền confirm đúng bằng "${slug}".`,
      ...tk,
      ghi_chu: "Xoá sẽ chuyển cả thư mục vào khong-gian/_da-xoa/ — lấy lại được, nhưng bảng điều khiển không còn thấy.",
    };
  }
  if (tk.dang_chon) throw new Error(`"${slug}" đang là không gian được chọn. Chuyển sang không gian khác trước rồi mới xoá.`);
  if (tk.la_cuoi_cung) throw new Error("Đây là không gian duy nhất còn lại — không xoá được.");

  const dir = path.join(KG_DIR, slug);
  if (xoa_han === true) {
    fs.rmSync(dir, { recursive: true, force: true });
    docDangKy();   // con trỏ tự trỏ lại nếu vừa xoá cái đang chọn
    return { da_xoa: true, kieu: "XOÁ HẲN, không lấy lại được", slug, ...tk };
  }
  const rac = path.join(KG_DIR, "_da-xoa");
  fs.mkdirSync(rac, { recursive: true });
  const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, "-");
  const dich = path.join(rac, `${slug}__${stamp}`);
  fs.renameSync(dir, dich);
  docDangKy();   // trạng thái "đã xoá" suy từ tên thư mục rác, không ghi vào registry
  return {
    da_xoa: true, kieu: "chuyển vào thùng rác", slug, thung_rac: dich, ...tk,
    lay_lai: `mv "${dich}" "${dir}"`,
    tu_xoa_han_sau: `${GIU_NGAY} ngày (${new Date(Date.now() + GIU_NGAY * 864e5).toLocaleDateString("vi-VN")})`,
  };
}

function taoKhongGian(slug, { ten, page_id, mo_ta, sao_chep_luat_tu, che_do } = {}) {
  if (!/^[a-z0-9-]{2,40}$/.test(slug)) throw new Error("slug chỉ gồm chữ thường, số và dấu gạch ngang");
  if (che_do && che_do !== "reup") throw new Error(`che_do không hợp lệ: ${che_do} (chỉ có "reup")`);
  const dich = path.join(KG_DIR, slug);
  if (fs.existsSync(dich)) throw new Error(`Không gian "${slug}" đã có`);
  fs.mkdirSync(path.join(dich, "assets/inbox"), { recursive: true });
  for (const t of ["assets/bank", "assets/used", "assets/frames", "posts/drafts", "posts/luu"]) fs.mkdirSync(path.join(dich, t), { recursive: true });
  fs.writeFileSync(path.join(dich, ".env"),
    `FB_PAGE_ID=${page_id || ""}\nFB_PAGE_ACCESS_TOKEN=\nFB_DRY_RUN=true\n`);
  // sao chép bộ luật + persona từ không gian khác làm điểm khởi đầu
  const nguon = sao_chep_luat_tu && fs.existsSync(path.join(KG_DIR, sao_chep_luat_tu)) ? path.join(KG_DIR, sao_chep_luat_tu) : null;
  const da_chep = [];
  if (nguon) for (const f of fs.readdirSync(nguon).filter((f) => /^(\d\d-|QUY-TRINH|README)/.test(f))) {
    fs.copyFileSync(path.join(nguon, f), path.join(dich, f)); da_chep.push(f);
  }
  // Page reup chưa chép luật từ đâu thì cần ít nhất một 00-RULES.md để agent đọc trước khi viết
  const mau = path.join(CORE_DIR, "mau", "reup", "00-RULES.md");
  if (che_do === "reup" && !nguon && fs.existsSync(mau)) { fs.copyFileSync(mau, path.join(dich, "00-RULES.md")); da_chep.push("00-RULES.md"); }
  ghiPage(slug, { ten: ten || slug, mo_ta: mo_ta || null, che_do: che_do || null });
  return { da_tao: slug, thu_muc: dich, da_chep_tu: sao_chep_luat_tu || null, file_da_chep: da_chep };
}

// Đọc lại .env khi file thay đổi -> đổi token không cần khởi động lại server.
let _cache = { key: "", mtime: 0, env: {} };
function envMoi() {
  try {
    const ENV_PATH = path.join(rootDir(), ".env");
    const m = fs.statSync(ENV_PATH).mtimeMs;
    if (m !== _cache.mtime || ENV_PATH !== _cache.key) {
      const o = {};
      for (const line of fs.readFileSync(ENV_PATH, "utf8").split("\n")) {
        const g = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
        if (g) o[g[1]] = g[2].replace(/^["']|["']$/g, "").trim();
      }
      _cache = { key: ENV_PATH, mtime: m, env: o };
      PAGE_TOKEN = null; // token đổi -> bỏ page token đã đổi trước đó
    }
  } catch { /* không có .env -> dùng process.env */ }
  return _cache.env;
}
const layToken = () => envMoi().FB_PAGE_ACCESS_TOKEN || process.env.FB_PAGE_ACCESS_TOKEN || "";
const layPageId = () => envMoi().FB_PAGE_ID || process.env.FB_PAGE_ID || "";
const DRY_RUN = String(process.env.FB_DRY_RUN ?? "true").toLowerCase() !== "false";

function need() {
  const kg = (() => { try { return path.basename(rootDir()) } catch { return "?" } })();
  if (!layToken()) throw new Error(`Không gian "${kg}" chưa có token — điền FB_PAGE_ACCESS_TOKEN vào khong-gian/${kg}/.env`);
  if (!layPageId()) throw new Error(`Không gian "${kg}" chưa có page id — điền FB_PAGE_ID vào khong-gian/${kg}/.env`);
}

// Nếu .env chứa USER token thay vì PAGE token, tự đổi sang page token của PAGE_ID.
let PAGE_TOKEN = null;
async function pageToken() {
  if (PAGE_TOKEN) return PAGE_TOKEN;
  need();
  const url = new URL(`${API}/me/accounts`);
  url.searchParams.set("fields", "id,name,access_token");
  url.searchParams.set("access_token", layToken());
  const res = await fetch(url);
  const j = await res.json().catch(() => ({}));
  if (j?.data?.length) {
    const hit = j.data.find((p) => p.id === layPageId());
    if (hit?.access_token) { PAGE_TOKEN = hit.access_token; return PAGE_TOKEN; }
    const names = j.data.map((p) => `${p.name} (${p.id})`).join(", ");
    throw new Error(`Token này quản các page: ${names} — không khớp FB_PAGE_ID=${layPageId()}. Sửa FB_PAGE_ID trong .env.`);
  }
  PAGE_TOKEN = layToken(); // đã là page token rồi
  return PAGE_TOKEN;
}

async function graph(endpoint, { method = "GET", params = {}, body = null, asUser = false } = {}) {
  const url = new URL(`${API}/${endpoint}`);
  url.searchParams.set("access_token", asUser ? layToken() : await pageToken());
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== null) url.searchParams.set(k, String(v));
  }
  const init = { method };
  if (body instanceof FormData) init.body = body;
  else if (body) {
    init.headers = { "Content-Type": "application/json" };
    init.body = JSON.stringify(body);
  }
  const res = await fetch(url, init);
  const text = await res.text();
  let json;
  try { json = JSON.parse(text); } catch { json = { raw: text }; }
  if (!res.ok) {
    const e = json?.error || {};
    throw new Error(`Graph API ${res.status}: ${e.message || text}${e.code ? ` (code ${e.code})` : ""}`);
  }
  return json;
}

// Kiểm tra caption theo 00-RULES.md trước khi đăng
const AI_SMELLS = [
  "Trong thời đại ngày nay", "Hãy cùng nhau", "không chỉ", "chính vì vậy",
  "Bạn nghĩ sao", "Comment bên dưới", "chốt đơn ngay", "số lượng có hạn",
  "kính chúc", "quý khách",
];
// Luật A9: page KHÔNG bán gì -> chặn mọi giọng bán hàng
const SALES_PATTERNS = [
  [/\binbox\b|\bib\b(?!\w)/i, "Mời inbox — page không bán gì (A9)"],
  [/đặt\s*hàng|chốt\s*đơn|\border\b|\bship\b|freeship/i, "Từ ngữ bán hàng (A9)"],
  [/mã\s*giảm|voucher|khuyến\s*mãi|sale\s*off|giảm\s*\d+\s*%/i, "Khuyến mãi (A9)"],
  [/link\s*(ở|o)\s*bio|affiliate|tiếp\s*thị\s*liên\s*kết/i, "Link affiliate (A9)"],
  // \b quanh "ebook"/"combo": không có nó thì /ebook/ khớp vào giữa chữ "facEBOOK"
  // -> mọi caption nhắc Facebook đều thành vi phạm CỨNG A9, mà cứng thì force không bỏ qua được.
  [/khoá\s*học|khóa\s*học|\bcombo\b|\bebook\b|đăng\s*ký\s*ngay|để\s*lại\s*email/i, "Bán khoá học / thu email (A9)"],
  [/số\s*lượng\s*có\s*hạn|nhanh\s*tay|chỉ\s*còn\s*hôm\s*nay/i, "Giục mua (A9)"],
  [/\bgiá\s*(chỉ|còn|từ)\b|\d+\s*k\/(sp|cái|bộ)/i, "Báo giá (A9)"],
  [/tag\s*\d*\s*người\s*bạn|share\s*để\s*nhận|minigame/i, "Minigame / share để nhận (A9, trụ 5)"],
];

// Nhóm G: giọng "content kiến thức" rẻ tiền & số liệu bịa
const KNOWLEDGE_PATTERNS = [
  [/\b\d+\s*(bước|điều|cách|lý do|bí (mật|kíp))\b/i, "Tiêu đề kiểu listicle — trụ 2 cấm"],
  [/bí\s*mật\s*ít\s*ai|điều\s*(bạn|ai\s*cũng)\s*(phải|nên)\s*biết/i, "Giọng clickbait — trụ 2 cấm"],
  [/nghiên\s*cứu\s*cho\s*thấy|khoa\s*học\s*(đã\s*)?chứng\s*minh|theo\s*các\s*chuyên\s*gia/i, "Dẫn nguồn mơ hồ — luật G37"],
  [/\b\d{2,3}\s*%\s*(người|dân|các)/i, "Con số có vẻ bịa — luật G36"],
  [/chắc\s*chắn\s*(sẽ|được|khỏi)|đảm\s*bảo\s*(sẽ|thành\s*công)|cam\s*kết/i, "Hứa kết quả — luật G42/A4"],
  [/bài\s*học\s*(mình\s*)?rút\s*ra/i, "Kết bài đạo lý — mẫu T6b/T7 cấm"],
];

// Nhóm H: rượu bia & an toàn.
// ⚠️ KHI THÊM PATTERN: mọi pattern còn được đối chiếu ở dạng BỎ DẤU.
// Từ ngắn 2–3 chữ sẽ khớp bừa sau khi bỏ dấu ("ói"->"oi" khớp "ngoài/gọi/rồi",
// "cỏ"->"co" khớp "cũng có"). Chỉ dùng cụm >=4 ký tự hoặc thêm \b...\b. "(H-cứng)" = chặn tuyệt đối, force không bỏ qua được.
const ALCOHOL_PATTERNS = [
  [/tới\s*bến|toi\s*ben|khong\s*say\s*khong\s*ve|không\s*say\s*không\s*về/i, "Cổ vũ uống nhiều — luật H46 (H-cứng)"],
  [/bao\s*nhiêu\s*cũng\s*(hết|het)|uống\s*hết\s*mình|\bnốc\b|nhậu\s*xuyên/i, "Cổ vũ uống nhiều — luật H46 (H-cứng)"],
  [/thi\s*uống|đấu\s*rượu|dau\s*ruou|cưa\s*sập|1\s*2\s*3\s*d[ôo]|chén\s*chú\s*chén\s*anh/i, "Thi uống / hô hào — luật H46 (H-cứng)"],
  [/(uống|uong).{0,25}(tự\s*lái|tu\s*lai|lái\s*về|lai\s*ve|chạy\s*xe\s*về)/i, "Tự lái sau khi uống — luật H48 (H-cứng)"],
  [/(tự\s*lái|lái\s*xe).{0,25}(sau\s*khi\s*uống|uống\s*rồi|uong\s*roi)/i, "Tự lái sau khi uống — luật H48 (H-cứng)"],
  [/học\s*sinh|hoc\s*sinh|cấp\s*3|cap\s*3|dưới\s*18|sinh\s*viên\s*năm\s*(nhất|1)/i, "Có thể nhắm tới người dưới 18 — luật H45 (H-cứng)"],
  [/còn\s*trẻ\s*thì\s*phải\s*thử|con\s*tre\s*thi\s*phai\s*thu|tuổi\s*này\s*không\s*chơi/i, "Rủ rê kiểu nhắm người trẻ — luật H45 (H-cứng)"],
  [/say\s*(quắc|mèm|bét|xỉn)|lảo\s*đảo|gục\s*(trên\s*bàn|xuống)|\bnôn\b/i, "Mô tả người say — luật H47"],
  [/free\s*flow|buy\s*1\s*get\s*1|mua\s*1\s*tặng\s*1|giảm\s*giá\s*(rượu|bia|đồ\s*uống)|happy\s*hour.{0,15}giảm/i, "Quảng cáo khuyến mãi đồ uống — luật H49"],
  [/mặt\s*(như\s*)?đâm\s*lê|phục\s*vụ\s*(dở|tệ|chán|kém)|nhân\s*viên\s*(dở|tệ|mặt\s*)/i, "Chê người thay vì chê việc — luật H52"],
  [/bay\s*lắc|bóng\s*cười|khí\s*cười|thuốc\s*lắc|cần\s*sa|cỏ\s*(mỹ|khô)|hàng\s*(đá|trắng)|\bke\b|\bket[aá]min/i, "Nhắc chất kích thích ngoài rượu/thuốc lá — luật H54 (H-cứng)"],
];

// Người Việt hay viết không dấu -> chuẩn hoá rồi mới đối chiếu,
// nếu không "5 buoc", "cam ket", "inbox minh nha" sẽ lọt qua hết.
const boDau = (t) => String(t).normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/đ/g, "d").replace(/Đ/g, "D");
const khongDau = (re) => new RegExp(boDau(re.source), re.flags);
const ALCOHOL_KD = ALCOHOL_PATTERNS.map(([re, msg]) => [khongDau(re), msg]);
const SALES_KD = SALES_PATTERNS.map(([re, msg]) => [khongDau(re), msg]);
const KNOWLEDGE_KD = KNOWLEDGE_PATTERNS.map(([re, msg]) => [khongDau(re), msg]);

function isHardViolation(warnings) {
  return warnings.some((w) => w.includes("(A9)") || w.includes("G42/A4") || w.includes("(H-cứng)")
    || w.includes(LR.DAU_CHAN));
}

function lintCaption(message) {
  const warn = [];
  const words = (message || "").trim().split(/\s+/).filter(Boolean).length;
  if (words > 300) warn.push(`Dài ${words} từ — luật C18 tối đa 300`);
  else if (words > 250) warn.push(`${words} từ — nếu đây là bài kiến thức thì vượt luật G43 (tối đa 250)`);
  const emoji = (message.match(/\p{Extended_Pictographic}/gu) || []).length;
  if (emoji > 3) warn.push(`${emoji} emoji — luật C19 tối đa 3`);
  const tags = (message.match(/#\S+/g) || []).length;
  if (tags > 3) warn.push(`${tags} hashtag — luật C21 tối đa 3`);
  if (/^\s*[-•*]\s/m.test(message)) warn.push("Có gạch đầu dòng trong caption — luật C17");
  if (/^\s*\p{Extended_Pictographic}/mu.test(message)) warn.push("Emoji ở đầu dòng — luật C17");
  const kd = boDau(message).toLowerCase();
  for (const s of AI_SMELLS) if (kd.includes(boDau(s).toLowerCase())) warn.push(`Cụm bị cấm: "${s}" — luật C17/B14`);
  if (/#(viral|xuhuong|xuhuong2026|fyp|trending|sale|giamgia|order)/i.test(message)) warn.push("Hashtag rác / hashtag bán hàng — luật C21");
  for (const [re, msg] of SALES_KD) if (re.test(kd)) warn.push(msg);
  for (const [re, msg] of KNOWLEDGE_KD) if (re.test(kd)) warn.push(msg);
  for (const [re, msg] of ALCOHOL_KD) if (re.test(kd)) warn.push(msg);
  // Luật riêng của page (13-luat-caption.md) chạy sau luật chung: luật chung đúng cho
  // mọi page nên không page nào tắt được, luật riêng chỉ chồng thêm.
  try { warn.push(...LR.soi(message)); } catch { /* file luật hỏng không được làm chết bộ soi */ }
  return [...new Set(warn)];
}

function uploadForm(filePath, extra = {}) {
  const abs = path.resolve(filePath);
  if (!fs.existsSync(abs)) throw new Error(`Không thấy file: ${abs}`);
  const fd = new FormData();
  fd.append("source", new Blob([fs.readFileSync(abs)]), path.basename(abs));
  for (const [k, v] of Object.entries(extra)) if (v !== undefined && v !== null) fd.append(k, String(v));
  return fd;
}

export {
  API, DRY_RUN, layToken, layPageId,
  rootDir, chayTrongKhongGian, laKhongGianReup, dsKhongGian, chonKhongGian, taoKhongGian, docDangKy,
  thongKeKhongGian, xoaKhongGian, ghiEnv, trangThaiToken, docPage, ghiPage, thungRac, donThungRac, phucHoiKhongGian, GIU_NGAY,
  CORE_DIR, PROJECT_DIR, KG_DIR,
  need, pageToken, graph,
  AI_SMELLS, SALES_PATTERNS, KNOWLEDGE_PATTERNS, ALCOHOL_PATTERNS,
  isHardViolation, lintCaption, uploadForm, boDau,
};
// Ghi file NGUYÊN TỬ: ghi ra file tạm cùng thư mục rồi rename.
// rename() là thao tác nguyên tử của hệ điều hành -> sập điện giữa chừng không bao
// giờ để lại file hỏng, và tiến trình khác (dashboard vs MCP cùng chạy) chỉ đọc
// được bản cũ hoặc bản mới, không bao giờ đọc trúng bản đang viết dở.
export function ghiFile(file, data, opts = {}) {
  const tmp = `${file}.tmp-${process.pid}-${Math.random().toString(36).slice(2, 8)}`;
  // Giữ nguyên quyền của file cũ (vd .env phải là 600) trừ khi gọi bên ngoài chỉ định khác.
  let mode = opts.mode;
  if (mode === undefined) { try { mode = fs.statSync(file).mode & 0o777; } catch { /* file mới */ } }
  try {
    fs.writeFileSync(tmp, data, mode === undefined ? opts : { ...opts, mode });
    if (mode !== undefined) fs.chmodSync(tmp, mode); // umask có thể cắt bớt quyền lúc tạo
    fs.renameSync(tmp, file);
  } catch (e) {
    try { fs.unlinkSync(tmp); } catch { /* dọn được thì dọn */ }
    throw e;
  }
}

// Thêm 1 dòng vào file chỉ-ghi-thêm (JSONL). Một lệnh append nhỏ là nguyên tử sẵn,
// không cần tmp+rename — và quan trọng hơn: không phải đọc-ghi lại cả file.
export function themDong(file, dong) {
  fs.appendFileSync(file, dong.endsWith("\n") ? dong : dong + "\n");
}



/** Lưu cấu hình rồi GỌI THỬ Graph API. Gọi không được -> tự hoàn tác về giá trị cũ. */
export async function luuCauHinh({ page_id, token }) {
  const cu = { FB_PAGE_ID: layPageId(), FB_PAGE_ACCESS_TOKEN: layToken() };
  const moi = {};
  if (page_id != null && String(page_id).trim() !== "") {
    if (!/^\d{5,25}$/.test(String(page_id).trim())) throw new Error("FB_PAGE_ID chỉ gồm chữ số");
    moi.FB_PAGE_ID = String(page_id).trim();
  }
  if (token != null && String(token).trim() !== "") {
    const t = String(token).trim();
    if (t.length < 50) throw new Error("Token trông quá ngắn — kiểm tra lại");
    moi.FB_PAGE_ACCESS_TOKEN = t;
  }
  if (!Object.keys(moi).length) return { da_luu: false, ly_do: "không có gì để đổi", ...trangThaiToken() };

  ghiEnv(moi);
  try {
    // metadata=1 -> metadata.type cho biết id này là "page" hay "user". Bắt ngay lúc
    // dán token là chỗ tốt nhất: dán nhầm id trang cá nhân thì gần như mọi thao tác
    // đăng sau đó đều hỏng, mà lỗi Graph trả về lại không nói gì về nguyên nhân.
    const page = await graph(layPageId(), { params: { metadata: 1, fields: "id,name,category,followers_count" } });
    const la_page = page.metadata?.type ? page.metadata.type === "page" : page.category != null;
    return { da_luu: true, page, la_page, ...trangThaiToken() };
  } catch (e) {
    ghiEnv(cu);   // hoàn tác
    throw new Error(`Không kết nối được nên đã hoàn tác cấu hình cũ. Lỗi: ${e.message}`);
  }
}

/** Đổi token ngắn hạn -> page token vĩnh viễn. App secret CHỈ đi qua bộ nhớ, không ghi file. */
export async function doiTokenVinhVien({ app_id, app_secret, short_token }) {
  for (const [k, v] of Object.entries({ app_id, app_secret, short_token }))
    if (!String(v || "").trim()) throw new Error(`thiếu ${k}`);
  const goi = async (url) => {
    const r = await fetch(url);
    const j = await r.json().catch(() => ({}));
    if (j.error) throw new Error(j.error.message);
    return j;
  };
  const u1 = new URL(`${API}/oauth/access_token`);
  u1.search = new URLSearchParams({ grant_type: "fb_exchange_token", client_id: app_id,
    client_secret: app_secret, fb_exchange_token: short_token }).toString();
  const dai = (await goi(u1)).access_token;
  if (!dai) throw new Error("không lấy được user token dài hạn");

  const u2 = new URL(`${API}/me/accounts`);
  u2.search = new URLSearchParams({ fields: "id,name,access_token", access_token: dai }).toString();
  const acc = await goi(u2);
  const pid = layPageId();
  const hit = (acc.data || []).find((p) => p.id === pid);
  if (!hit) throw new Error(`token này quản các page: ${(acc.data || []).map((p) => `${p.name} (${p.id})`).join(", ") || "không có page nào"} — không khớp FB_PAGE_ID=${pid}`);

  const u3 = new URL(`${API}/debug_token`);
  u3.search = new URLSearchParams({ input_token: hit.access_token, access_token: `${app_id}|${app_secret}` }).toString();
  let han = "không đọc được";
  try { const e = (await goi(u3)).data?.expires_at; han = (e === 0 || e == null) ? "KHÔNG HẾT HẠN" : new Date(e * 1000).toLocaleString("vi-VN"); } catch {}

  const kq = await luuCauHinh({ token: hit.access_token });
  return { da_doi: true, page: hit.name, han_dung: han, ...kq };
}
