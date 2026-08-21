// Lõi dùng chung cho MCP server và dashboard.
// Sửa luật lint ở ĐÂY, cả hai nơi cùng đổi -> không bao giờ lệch nhau.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

// Nạp mcp/.env (không cần package ngoài)
try {
  const envPath = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", ".env");
  if (fs.existsSync(envPath)) {
    for (const line of fs.readFileSync(envPath, "utf8").split("\n")) {
      const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
      if (m && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^["']|["']$/g, "");
    }
  }
} catch { /* bỏ qua */ }

const API = "https://graph.facebook.com/v21.0";
const ENV_PATH = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", ".env");

// Đọc lại .env khi file thay đổi -> đổi token không cần khởi động lại server.
let _cache = { mtime: 0, env: {} };
function envMoi() {
  try {
    const m = fs.statSync(ENV_PATH).mtimeMs;
    if (m !== _cache.mtime) {
      const o = {};
      for (const line of fs.readFileSync(ENV_PATH, "utf8").split("\n")) {
        const g = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
        if (g) o[g[1]] = g[2].replace(/^["']|["']$/g, "").trim();
      }
      _cache = { mtime: m, env: o };
      PAGE_TOKEN = null; // token đổi -> bỏ page token đã đổi trước đó
    }
  } catch { /* không có .env -> dùng process.env */ }
  return _cache.env;
}
const layToken = () => envMoi().FB_PAGE_ACCESS_TOKEN || process.env.FB_PAGE_ACCESS_TOKEN || "";
const layPageId = () => envMoi().FB_PAGE_ID || process.env.FB_PAGE_ID || "";
const DRY_RUN = String(process.env.FB_DRY_RUN ?? "true").toLowerCase() !== "false";

function need() {
  if (!layToken()) throw new Error("Thiếu FB_PAGE_ACCESS_TOKEN — điền vào Tracy Nguyen/mcp/.env");
  if (!layPageId()) throw new Error("Thiếu FB_PAGE_ID — điền vào Tracy Nguyen/mcp/.env");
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
  [/đặt\s*hàng|chốt\s*đơn|order\b|ship\b|freeship/i, "Từ ngữ bán hàng (A9)"],
  [/mã\s*giảm|voucher|khuyến\s*mãi|sale\s*off|giảm\s*\d+\s*%/i, "Khuyến mãi (A9)"],
  [/link\s*(ở|o)\s*bio|affiliate|tiếp\s*thị\s*liên\s*kết/i, "Link affiliate (A9)"],
  [/khoá\s*học|khóa\s*học|combo|ebook|đăng\s*ký\s*ngay|để\s*lại\s*email/i, "Bán khoá học / thu email (A9)"],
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
  return warnings.some((w) => w.includes("(A9)") || w.includes("G42/A4") || w.includes("(H-cứng)"));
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
  need, pageToken, graph,
  AI_SMELLS, SALES_PATTERNS, KNOWLEDGE_PATTERNS, ALCOHOL_PATTERNS,
  isHardViolation, lintCaption, uploadForm, boDau,
};
export const MCP_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
export const ROOT_DIR = path.join(MCP_DIR, "..");
