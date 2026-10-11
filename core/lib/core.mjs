// Lõi dùng chung của Studio: nơi đăng (không gian), .env, token Facebook, Graph API, ghi file an toàn.
// Studio chỉ đăng nội dung ClipNest gửi sang và quản lý bài đã đăng, nên không có luật caption hay persona ở đây.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { AsyncLocalStorage } from "node:async_hooks";

// FB_GRAPH_BASE chỉ để thử nghiệm với máy chủ giả; mặc định là Graph API thật.
const API = process.env.FB_GRAPH_BASE || "https://graph.facebook.com/v21.0";

// ---- NƠI ĐĂNG (mỗi page Facebook / kênh YouTube là một không gian khong-gian/<slug>/) ----
const CORE_DIR = path.dirname(path.dirname(fileURLToPath(import.meta.url)));  // .../core
const PROJECT_DIR = path.dirname(CORE_DIR);                                    // .../social-content-studio
const KG_DIR = path.join(PROJECT_DIR, "khong-gian");
const REG = path.join(KG_DIR, "_current.json");

// _current.json CHỈ giữ con trỏ máy cá nhân, và TỰ SINH khi thiếu; không đưa vào git.
// Danh tính nơi đăng (tên, cờ nhận từ ClipNest) nằm ở khong-gian/<slug>/page.json.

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

// Một yêu cầu từ bên ngoài (ClipNest gửi file) phải vào ĐÚNG nơi đăng mà không đổi con trỏ _current.json —
// con trỏ là chuyện của người đang mở bảng điều khiển. AsyncLocalStorage giữ slug trong suốt chuỗi await
// của yêu cầu đó, nên hai yêu cầu song song không đạp nhau.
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
  if (!d.current) throw new Error(`Chưa có nơi đăng nào. Thêm ở trang Kết nối, hoặc sửa ${REG}.`);
  const p = path.join(KG_DIR, d.current);
  if (!fs.existsSync(p)) throw new Error(`Không gian "${d.current}" không tồn tại: ${p}`);
  return p;
}

/** Nơi đăng này có nhận video từ ClipNest không (page.json: "che_do": "reup"). */
const laKhongGianReup = (slug) => docPage(slug || path.basename(rootDir())).che_do === "reup";

function dsKhongGian() {
  const d = docDangKy();
  return {
    dang_chon: d.current,
    danh_sach: quetThuMuc().map((slug) => {
      const m = docPage(slug);
      const env = docEnvFile(path.join(KG_DIR, slug, ".env"));
      return {
        slug, ten: m.ten || slug, mo_ta: m.mo_ta || null, che_do: m.che_do || null,
        page_id: env.FB_PAGE_ID || null,   // chỉ một nguồn: .env
        co_token: !!env.FB_PAGE_ACCESS_TOKEN,
        co_facebook: !!(env.FB_PAGE_ID && env.FB_PAGE_ACCESS_TOKEN),
        co_youtube: !!(env.YT_CLIENT_ID && env.YT_CLIENT_SECRET && env.YT_REFRESH_TOKEN),
        dry_run: String(env.FB_DRY_RUN ?? "true").toLowerCase() !== "false",
        dang_chon: slug === d.current,
      };
    }),
  };
}

function chonKhongGian(slug) {
  if (!SLUG_OK.test(String(slug)) || !fs.existsSync(path.join(KG_DIR, slug))) throw new Error(`Không có không gian: ${slug}`);
  ghiDangKy({ current: slug });
  PAGE_TOKEN = null; _cache = { key: "", mtime: 0, env: {} };  // đổi nơi đăng -> bỏ token cũ
  return dsKhongGian();
}

function taoKhongGian(slug, { ten, page_id, mo_ta, che_do } = {}) {
  if (!SLUG_OK.test(String(slug))) throw new Error("slug chỉ gồm chữ thường, số và dấu gạch ngang (2–40 ký tự)");
  if (che_do && che_do !== "reup") throw new Error(`che_do không hợp lệ: ${che_do} (chỉ có "reup")`);
  const dich = path.join(KG_DIR, slug);
  if (fs.existsSync(dich)) throw new Error(`Nơi đăng "${slug}" đã có`);
  for (const t of ["assets/inbox", "assets/bank", "assets/used", "posts/luu"]) fs.mkdirSync(path.join(dich, t), { recursive: true });
  fs.writeFileSync(path.join(dich, ".env"), `FB_PAGE_ID=${page_id || ""}\nFB_PAGE_ACCESS_TOKEN=\nFB_DRY_RUN=true\n`, { mode: 0o600 });
  ghiPage(slug, { ten: ten || slug, mo_ta: mo_ta || null, che_do: che_do || null });
  return { da_tao: slug, thu_muc: dich };
}

// ---- .env ----
function docEnvFile(file) {
  const o = {};
  try {
    for (const line of fs.readFileSync(file, "utf8").split("\n")) {
      const g = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
      if (g) o[g[1]] = g[2].replace(/^["']|["']$/g, "").trim();
    }
  } catch { /* chưa có file */ }
  return o;
}

/** Cấu hình hiệu lực: core/.env (của cả máy) < .env của nơi đăng < biến môi trường. */
function env() {
  let kg = {};
  try { kg = docEnvFile(path.join(rootDir(), ".env")); } catch { /* chưa có nơi đăng nào */ }
  return { ...docEnvFile(path.join(CORE_DIR, ".env")), ...kg, ...process.env };
}

/** Ghi biến vào .env của nơi đăng đang chọn, giữ nguyên comment và các key khác. */
function ghiEnv(cap) {
  const f = path.join(rootDir(), ".env");
  let s = fs.existsSync(f) ? fs.readFileSync(f, "utf8") : "";
  for (const [k, v] of Object.entries(cap)) {
    if (!/^[A-Z0-9_]+$/.test(k)) throw new Error(`tên biến không hợp lệ: ${k}`);
    const val = String(v ?? "").replace(/[\r\n]/g, "").trim();
    // [ \t] chứ không phải \s — \s với cờ m sẽ ăn luôn dòng trắng phía trên.
    const re = new RegExp(`^[ \\t]*${k}[ \\t]*=.*$`, "m");
    s = re.test(s) ? s.replace(re, `${k}=${val}`) : s.trimEnd() + `\n${k}=${val}\n`;
  }
  if (!s.endsWith("\n")) s += "\n";
  ghiFile(f, s, { mode: 0o600 });
  _cache = { key: "", mtime: 0, env: {} }; PAGE_TOKEN = null;
  return { da_ghi: Object.keys(cap), file: f };
}

// Đọc lại .env khi file thay đổi -> đổi token không cần khởi động lại server.
let _cache = { key: "", mtime: 0, env: {} };
function envMoi() {
  try {
    const ENV_PATH = path.join(rootDir(), ".env");
    const m = fs.statSync(ENV_PATH).mtimeMs;
    if (m !== _cache.mtime || ENV_PATH !== _cache.key) {
      _cache = { key: ENV_PATH, mtime: m, env: docEnvFile(ENV_PATH) };
      PAGE_TOKEN = null; // token đổi -> bỏ page token đã đổi trước đó
    }
  } catch { /* không có .env -> dùng process.env */ }
  return _cache.env;
}
const layToken = () => envMoi().FB_PAGE_ACCESS_TOKEN || process.env.FB_PAGE_ACCESS_TOKEN || "";
const layPageId = () => envMoi().FB_PAGE_ID || process.env.FB_PAGE_ID || "";

function need() {
  const kg = (() => { try { return path.basename(rootDir()); } catch { return "?"; } })();
  if (!layToken()) throw new Error(`Nơi đăng "${kg}" chưa có token — điền ở trang Kết nối hoặc FB_PAGE_ACCESS_TOKEN vào khong-gian/${kg}/.env`);
  if (!layPageId()) throw new Error(`Nơi đăng "${kg}" chưa có page id — điền ở trang Kết nối hoặc FB_PAGE_ID vào khong-gian/${kg}/.env`);
}

// ---- Graph API ----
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

function uploadForm(filePath, extra = {}) {
  const abs = path.resolve(filePath);
  if (!fs.existsSync(abs)) throw new Error(`Không thấy file: ${abs}`);
  const fd = new FormData();
  fd.append("source", new Blob([fs.readFileSync(abs)]), path.basename(abs));
  for (const [k, v] of Object.entries(extra)) if (v !== undefined && v !== null) fd.append(k, String(v));
  return fd;
}

// Ghi file NGUYÊN TỬ: ghi ra file tạm cùng thư mục rồi rename. rename() là thao tác nguyên tử của hệ điều hành
// -> sập điện giữa chừng không bao giờ để lại file hỏng.
function ghiFile(file, data, opts = {}) {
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

export {
  API, layToken, layPageId, need, pageToken, graph, uploadForm,
  rootDir, chayTrongKhongGian, laKhongGianReup, dsKhongGian, chonKhongGian, taoKhongGian, docDangKy, docPage, ghiPage,
  env, docEnvFile, ghiEnv, ghiFile,
  CORE_DIR, PROJECT_DIR, KG_DIR,
};
