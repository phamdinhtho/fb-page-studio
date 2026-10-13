// YouTube — Data API v3, OAuth 2.0 (loopback + PKCE): đăng video và quản lý video đã đăng (xem, sửa, xoá).
//
//   cấu hình    YT_CLIENT_ID / YT_CLIENT_SECRET (một dự án Google Cloud, loại "Desktop app")
//               YT_REFRESH_TOKEN  — riêng từng không gian = riêng từng kênh
//   chốt an toàn  dùng CHUNG công tắc thử với Facebook (FB_DRY_RUN): một công tắc, không lệch.
//                 Chế độ thử chặn cả đăng, sửa lẫn xoá; chỉ đọc danh sách là chạy thật.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";
import { Readable } from "node:stream";
import { rootDir, ghiEnv, env } from "./core.mjs";
import { isDryRun } from "./actions.mjs";
import { VIDEO_THU_BASE64 } from "./video-thu.mjs";

const AUTH_URL = "https://accounts.google.com/o/oauth2/v2/auth";
const TOKEN_URL = "https://oauth2.googleapis.com/token";
const REVOKE_URL = "https://oauth2.googleapis.com/revoke";
const TOKENINFO_URL = "https://oauth2.googleapis.com/tokeninfo";
const API = "https://www.googleapis.com/youtube/v3";
const UPLOAD = "https://www.googleapis.com/upload/youtube/v3";

// upload: đăng video. force-ssl: bắt buộc cho captions.insert, channels.list(mine), videos.update và videos.delete.
const SCOPES = [
  "https://www.googleapis.com/auth/youtube.upload",
  "https://www.googleapis.com/auth/youtube.force-ssl",
];

const CHE_DO = ["private", "unlisted", "public"];
const MIME = { ".mp4": "video/mp4", ".mov": "video/quicktime", ".m4v": "video/x-m4v" };
const MIME_ANH = { ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".png": "image/png" };

const che = (t) => (!t ? "" : t.length <= 10 ? "•".repeat(t.length) : `${t.slice(0, 6)}…${"•".repeat(4)}${t.slice(-6)}`);
const chon = (e) => ({ id: e.YT_CLIENT_ID || "", secret: e.YT_CLIENT_SECRET || "", rt: e.YT_REFRESH_TOKEN || "" });
const kgTen = () => { try { return path.basename(rootDir()); } catch { return "?"; } };

export const redirectUri = () => `http://127.0.0.1:${process.env.PORT || 8787}/oauth/youtube`;

export function cauHinh() {
  const e = env(), c = chon(e);
  return {
    khong_gian: kgTen(),
    co_client: !!(c.id && c.secret),
    client_id_che: che(c.id),
    co_refresh_token: !!c.rt,
    ket_noi_san_sang: !!(c.id && c.secret && c.rt),
    DRY_RUN: isDryRun(),
    redirect_uri: redirectUri(),
    mac_dinh: {
      che_do: CHE_DO.includes(e.YT_PRIVACY) ? e.YT_PRIVACY : "private",
      danh_muc: e.YT_CATEGORY_ID || "22",
      ngon_ngu: e.YT_LANG || "vi",
    },
  };
}

function can({ refresh = true } = {}) {
  const c = chon(env());
  const kg = kgTen();
  if (!c.id || !c.secret) throw new Error(`Chưa có YT_CLIENT_ID / YT_CLIENT_SECRET — điền ở trang Kết nối, hoặc vào khong-gian/${kg}/.env`);
  if (refresh && !c.rt) throw new Error(`Không gian "${kg}" chưa kết nối kênh YouTube — bấm "Kết nối YouTube" ở trang Kết nối.`);
  return c;
}

/** Lưu client id/secret vào .env của không gian đang chọn. Chỉ kiểm hình dạng, chưa gọi Google. */
export function luuClient({ client_id, client_secret } = {}) {
  const id = String(client_id ?? "").trim(), sec = String(client_secret ?? "").trim();
  if (!id && !sec) throw new Error("Không có gì để lưu.");
  const patch = {};
  if (id) {
    if (!/^[0-9]+-[a-z0-9]+\.apps\.googleusercontent\.com$/i.test(id))
      throw new Error("Client ID có dạng 123456789-abc….apps.googleusercontent.com — kiểm lại, đừng dán nhầm secret.");
    patch.YT_CLIENT_ID = id;
  }
  if (sec) {
    if (/\s/.test(sec) || sec.length < 10) throw new Error("Client secret không hợp lệ (có khoảng trắng hoặc quá ngắn).");
    patch.YT_CLIENT_SECRET = sec;
  }
  // đổi client thì refresh token cũ không còn dùng được
  if (patch.YT_CLIENT_ID && patch.YT_CLIENT_ID !== chon(env()).id) patch.YT_REFRESH_TOKEN = "";
  ghiEnv(patch);
  AT = { rt: "", token: "", het_han: 0 };
  return cauHinh();
}

// ---- OAuth -----------------------------------------------------------------

const PHIEN = new Map(); // state -> { slug, verifier, het_han }
let AT = { rt: "", token: "", het_han: 0 }; // access token đang cache, gắn với refresh token sinh ra nó

export function taoUrlXacThuc() {
  const c = can({ refresh: false });
  const state = crypto.randomBytes(16).toString("hex");
  const verifier = crypto.randomBytes(32).toString("base64url");
  const challenge = crypto.createHash("sha256").update(verifier).digest("base64url");
  for (const [k, v] of PHIEN) if (v.het_han < Date.now()) PHIEN.delete(k);
  PHIEN.set(state, { slug: kgTen(), verifier, het_han: Date.now() + 10 * 60_000 });
  const u = new URL(AUTH_URL);
  for (const [k, v] of Object.entries({
    client_id: c.id, redirect_uri: redirectUri(), response_type: "code",
    scope: SCOPES.join(" "), access_type: "offline",
    prompt: "consent", // luôn đòi consent: không có thì Google không trả refresh token lần kết nối lại
    state, code_challenge: challenge, code_challenge_method: "S256",
  })) u.searchParams.set(k, v);
  return { url: u.toString(), redirect_uri: redirectUri() };
}

async function tokenPost(form) {
  const res = await fetch(TOKEN_URL, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams(form),
  });
  const j = await res.json().catch(() => ({}));
  if (!res.ok) {
    if (j.error === "invalid_grant" && form.grant_type === "refresh_token")
      throw new Error("Refresh token YouTube đã hết hạn hoặc bị thu hồi — kết nối lại ở trang Kết nối. "
        + "(Nếu màn hình đồng ý OAuth còn ở chế độ Testing thì token chỉ sống 7 ngày: chuyển sang In production.)");
    throw new Error(`Google OAuth: ${j.error_description || j.error || res.status}`);
  }
  return j;
}

/** Google gọi về /oauth/youtube?code=…&state=… — đổi code lấy refresh token, ghi vào .env. */
export async function xuLyCallback({ code, state, error } = {}) {
  if (error) throw new Error(error === "access_denied" ? "Bạn đã từ chối cấp quyền." : `Google trả lỗi: ${error}`);
  const p = PHIEN.get(state);
  PHIEN.delete(state);
  if (!p || p.het_han < Date.now()) throw new Error("Phiên kết nối hết hạn hoặc không hợp lệ — bấm Kết nối YouTube lại.");
  if (p.slug !== kgTen())
    throw new Error(`Bạn đã đổi sang không gian "${kgTen()}" giữa chừng, trong khi phiên này mở cho "${p.slug}". Chọn lại đúng page rồi kết nối lại.`);
  if (!code) throw new Error("Google không trả code.");
  const c = can({ refresh: false });
  const j = await tokenPost({
    grant_type: "authorization_code", code, redirect_uri: redirectUri(),
    code_verifier: p.verifier, client_id: c.id, client_secret: c.secret,
  });
  if (!j.refresh_token)
    throw new Error("Google không trả refresh token. Vào myaccount.google.com/permissions gỡ quyền của ứng dụng này rồi kết nối lại.");
  const thieu = SCOPES.filter((s) => !String(j.scope || "").split(" ").includes(s));
  if (thieu.length) throw new Error(`Chưa cấp đủ quyền (thiếu ${thieu.map((s) => s.split("/").pop()).join(", ")}) — kết nối lại và tick đủ ô.`);
  ghiEnv({ YT_REFRESH_TOKEN: j.refresh_token });
  AT = { rt: j.refresh_token, token: j.access_token, het_han: Date.now() + (j.expires_in || 3000) * 1000 };
  const kenh = await check().then((r) => r.kenh).catch(() => null);
  return { da_luu: true, khong_gian: kgTen(), kenh };
}

export async function ngatKetNoi() {
  const c = chon(env());
  if (c.rt) await fetch(REVOKE_URL, {
    method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ token: c.rt }),
  }).catch(() => {}); // thu hồi phía Google là cố gắng hết sức, xoá cục bộ mới là chính
  ghiEnv({ YT_REFRESH_TOKEN: "" });
  AT = { rt: "", token: "", het_han: 0 };
  return cauHinh();
}

async function accessToken() {
  const c = can();
  if (AT.rt === c.rt && AT.het_han > Date.now() + 60_000) return AT.token;
  const j = await tokenPost({ grant_type: "refresh_token", refresh_token: c.rt, client_id: c.id, client_secret: c.secret });
  AT = { rt: c.rt, token: j.access_token, het_han: Date.now() + (j.expires_in || 3000) * 1000 };
  return AT.token;
}

// ---- gọi API ----------------------------------------------------------------

const LY_DO = {
  quotaExceeded: "Hết hạn mức YouTube API hôm nay (reset 0h giờ Thái Bình Dương, ~14h giờ VN).",
  uploadLimitExceeded: "Kênh đã chạm giới hạn số video được tải lên trong ngày.",
  youtubeSignupRequired: "Tài khoản Google này chưa có kênh YouTube.",
  forbidden: "YouTube từ chối quyền — kiểm lại token và quyền đã cấp.",
  insufficientPermissions: "Token thiếu quyền — bấm Kết nối YouTube lại và tick đủ ô.",
  invalidTitle: "Tiêu đề không hợp lệ (trống, quá dài, hoặc có ký tự < >).",
  invalidDescription: "Mô tả không hợp lệ (quá 5000 byte hoặc có ký tự < >).",
  mediaBodyRequired: "Thiếu nội dung file.",
  forbiddenCaption: "Không thêm được phụ đề cho video này.",
  thumbnailForbidden: "Kênh chưa xác minh số điện thoại nên chưa đặt được ảnh bìa tuỳ chỉnh.",
  accessNotConfigured: "YouTube Data API v3 chưa được bật cho project Google Cloud này (APIs & Services → Library → YouTube Data API v3 → Enable).",
  rateLimitExceeded: "Gọi API quá nhanh, thử lại sau ít phút.",
  channelNotFound: "Không thấy kênh YouTube của tài khoản này.",
};
function loiYT(status, j, text) {
  const e = j?.error;
  const ly = e?.errors?.[0]?.reason || e?.status || "";
  return new Error(`YouTube ${status}${ly ? ` (${ly})` : ""}: ${LY_DO[ly] || e?.message || String(text).slice(0, 200)}`);
}

async function yt(url, opts = {}) {
  const tk = await accessToken();
  const res = await fetch(url, { ...opts, headers: { Authorization: `Bearer ${tk}`, ...(opts.headers || {}) } });
  const text = await res.text();
  let json = null; try { json = JSON.parse(text); } catch { /* không phải JSON */ }
  if (!res.ok) throw loiYT(res.status, json, text);
  return { res, json };
}

/** Kiểm kết nối: trả về kênh mà token đang điều khiển. Tốn 1 đơn vị quota. */
export async function check() {
  const { json } = await yt(`${API}/channels?part=snippet&mine=true`);
  const k = json?.items?.[0];
  if (!k) throw new Error("Tài khoản Google này chưa có kênh YouTube (hoặc là tài khoản thương hiệu chưa chọn kênh khi cấp quyền).");
  return {
    kenh: { id: k.id, ten: k.snippet?.title, custom_url: k.snippet?.customUrl || null },
    cau_hinh: cauHinh(),
  };
}

// ---- soạn nội dung -----------------------------------------------------------

/** .caption.md của dây chuyền podcast: dòng đầu là tiêu đề, phần còn lại là mô tả. */
export function tachCaption(text) {
  const dong = String(text ?? "").replace(/\r/g, "").split("\n");
  const i = dong.findIndex((l) => l.trim());
  if (i < 0) return { tieu_de: "", mo_ta: "" };
  return {
    tieu_de: dong[i].replace(/^#+\s*/, "").trim(),
    mo_ta: dong.slice(i + 1).join("\n").trim(),
  };
}

/** Kiểm trước khi tốn quota. Trả về { loi, canh_bao }. */
export function kiemTra({ tieu_de, mo_ta, che_do, publish_at }, now = Date.now()) {
  const loi = [], canh_bao = [];
  if (!tieu_de) loi.push("Thiếu tiêu đề.");
  if ([...tieu_de || ""].length > 100) loi.push(`Tiêu đề ${[...tieu_de].length} ký tự, YouTube tối đa 100.`);
  if (/[<>]/.test(tieu_de || "")) loi.push("Tiêu đề có ký tự < hoặc > — YouTube không nhận.");
  if (Buffer.byteLength(mo_ta || "", "utf8") > 5000) loi.push(`Mô tả ${Buffer.byteLength(mo_ta, "utf8")} byte, YouTube tối đa 5000.`);
  if (/[<>]/.test(mo_ta || "")) loi.push("Mô tả có ký tự < hoặc > — YouTube không nhận.");
  if (!CHE_DO.includes(che_do)) loi.push(`Chế độ "${che_do}" không hợp lệ (private | unlisted | public).`);
  if (publish_at) {
    const t = Date.parse(publish_at);
    if (!Number.isFinite(t)) loi.push("publish_at phải là giờ ISO 8601, ví dụ 2026-10-12T20:00:00+07:00.");
    else if (t < now + 15 * 60_000) loi.push("publish_at phải cách hiện tại ít nhất 15 phút.");
  }
  if (mo_ta && !/(^|\n)0:00/.test(mo_ta)) canh_bao.push("Mô tả không có mốc 0:00 — YouTube sẽ không tạo chương.");
  return { loi, canh_bao };
}

function dry(action, detail) {
  return { DRY_RUN: true, ghi_chu: "Chưa đăng gì thật. Tắt chế độ thử để đăng thật.", hanh_dong_se_lam: action, du_lieu: detail };
}

// ---- upload ------------------------------------------------------------------

const ngu = (ms) => new Promise((r) => setTimeout(r, ms));

/** Giao thức upload có thể nối lại: mở phiên -> PUT file -> rớt thì hỏi đã nhận tới đâu rồi gửi tiếp. */
async function uploadVideo({ file, meta, mime }) {
  const size = fs.statSync(file).size;
  const tk0 = await accessToken();
  const init = await fetch(`${UPLOAD}/videos?uploadType=resumable&part=snippet,status`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${tk0}`,
      "Content-Type": "application/json; charset=UTF-8",
      "X-Upload-Content-Length": String(size),
      "X-Upload-Content-Type": mime,
    },
    body: JSON.stringify(meta),
  });
  if (!init.ok) { const t = await init.text(); let j = null; try { j = JSON.parse(t); } catch {} throw loiYT(init.status, j, t); }
  const phien = init.headers.get("location");
  if (!phien) throw new Error("YouTube không trả địa chỉ phiên upload.");

  let offset = 0, loi_cuoi = null;
  for (let lan = 0; lan < 5; lan++) {
    try {
      const tk = await accessToken();
      const res = await fetch(phien, {
        method: "PUT",
        headers: {
          Authorization: `Bearer ${tk}`, "Content-Type": mime,
          "Content-Length": String(size - offset),
          ...(offset ? { "Content-Range": `bytes ${offset}-${size - 1}/${size}` } : {}),
        },
        body: Readable.toWeb(fs.createReadStream(file, { start: offset })),
        duplex: "half",
      });
      if (res.ok) return await res.json();
      const t = await res.text(); let j = null; try { j = JSON.parse(t); } catch {}
      if (res.status < 500 && res.status !== 408 && res.status !== 429) throw loiYT(res.status, j, t);
      loi_cuoi = loiYT(res.status, j, t);
    } catch (e) {
      if (/^YouTube 4\d\d/.test(e.message) && !/^YouTube (408|429)/.test(e.message)) throw e; // lỗi cứng: không thử lại
      loi_cuoi = e;
    }
    // rớt giữa chừng: hỏi YouTube đã nhận được bao nhiêu byte
    await ngu(1000 * 2 ** lan);
    try {
      const q = await fetch(phien, {
        method: "PUT",
        headers: { "Content-Length": "0", "Content-Range": `bytes */${size}`, Authorization: `Bearer ${await accessToken()}` },
      });
      if (q.ok) return await q.json();                 // thật ra đã xong
      if (q.status === 308) {
        const r = q.headers.get("range")?.match(/bytes=0-(\d+)/);
        offset = r ? Number(r[1]) + 1 : 0;
      }
    } catch (e) { loi_cuoi = e; }
  }
  throw new Error(`Upload YouTube thất bại sau 5 lần thử: ${loi_cuoi?.message || "không rõ"}`);
}

async function themPhuDe({ video_id, srt, ngon_ngu, ten }) {
  const bien = `yt${crypto.randomBytes(8).toString("hex")}`;
  const dau = Buffer.from(`--${bien}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n`
    + JSON.stringify({ snippet: { videoId: video_id, language: ngon_ngu, name: ten, isDraft: false } })
    + `\r\n--${bien}\r\nContent-Type: application/octet-stream\r\n\r\n`);
  const cuoi = Buffer.from(`\r\n--${bien}--`);
  const { json } = await yt(`${UPLOAD}/captions?uploadType=multipart&part=snippet`, {
    method: "POST",
    headers: { "Content-Type": `multipart/related; boundary=${bien}` },
    body: Buffer.concat([dau, fs.readFileSync(srt), cuoi]),
  });
  return { id: json?.id };
}

/** MIME của ảnh bìa theo đuôi; riêng `.bia` (ảnh ClipNest gửi sang, cố ý không có đuôi ảnh) nhận diện bằng byte đầu. */
function mimeAnh(file) {
  const duoi = path.extname(file).toLowerCase();
  if (duoi !== ".bia") return MIME_ANH[duoi];
  const b = Buffer.alloc(4);
  const fd = fs.openSync(file, "r");
  try { fs.readSync(fd, b, 0, 4, 0); } finally { fs.closeSync(fd); }
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "image/jpeg";
  if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return "image/png";
  return undefined;
}

async function datAnhBia({ video_id, file }) {
  const mime = mimeAnh(file);
  await yt(`${UPLOAD}/thumbnails/set?videoId=${encodeURIComponent(video_id)}&uploadType=media`, {
    method: "POST", headers: { "Content-Type": mime }, body: fs.readFileSync(file),
  });
}

/**
 * Đăng một video lên kênh YouTube của không gian đang chọn.
 *  caption       "tiêu đề\n\nmô tả" (dạng .caption.md) — hoặc truyền tieu_de + mo_ta riêng
 *  che_do        private | unlisted | public   (mặc định theo YT_PRIVACY, rồi "private")
 *  publish_at    ISO 8601, hẹn giờ công khai — tự ép private trước giờ đó
 *  srt_path      mặc định: file .srt nằm cạnh video
 *  nhan_ai       bật nhãn "nội dung tổng hợp" của YouTube (mặc định bật)
 */
export async function publish({
  video_path, caption, tieu_de, mo_ta, che_do, publish_at,
  srt_path, thumbnail_path, nhan_ai = true, tags, force,
} = {}) {
  void force; // vi phạm CỨNG không bỏ qua được; vi phạm mềm của Facebook không áp cho YouTube
  can();   // thiếu client hay chưa kết nối kênh thì báo ngay, kể cả khi đang ở chế độ thử
  const cfg = cauHinh().mac_dinh;
  if (!video_path) throw new Error("Thiếu video_path.");
  const abs = path.resolve(video_path);
  if (!fs.existsSync(abs)) throw new Error(`Không thấy video: ${abs}`);
  const mime = MIME[path.extname(abs).toLowerCase()];
  if (!mime) throw new Error(`Đuôi file không đăng được lên YouTube: ${path.extname(abs)} (nhận mp4, mov, m4v)`);

  if (caption && !tieu_de) ({ tieu_de, mo_ta } = tachCaption(caption));
  tieu_de = String(tieu_de ?? "").trim();
  mo_ta = String(mo_ta ?? "").trim();
  che_do = che_do || cfg.che_do;
  const hen_gio_ep = !!publish_at && che_do !== "private";
  if (publish_at) che_do = "private";   // YouTube chỉ nhận publishAt khi video đang private

  const kt = kiemTra({ tieu_de, mo_ta, che_do, publish_at });
  if (hen_gio_ep) kt.canh_bao.push("Hẹn giờ thì video phải để private trước giờ đó — đã tự đặt private.");
  if (kt.loi.length) return { da_dang: false, ly_do: "Nội dung chưa hợp lệ với YouTube", loi: kt.loi };

  const srt = srt_path ? path.resolve(srt_path) : abs.replace(/\.[^.]+$/, ".srt");
  const co_srt = fs.existsSync(srt);
  if (srt_path && !co_srt) throw new Error(`Không thấy file phụ đề: ${srt}`);
  if (!thumbnail_path) {   // ảnh bìa ClipNest gửi sang nằm cạnh video (.bia), giống .srt
    const bia = abs.replace(/\.[^.]+$/, ".bia");
    if (fs.existsSync(bia)) thumbnail_path = bia;
  }
  if (thumbnail_path) {
    const tn = path.resolve(thumbnail_path);
    if (!fs.existsSync(tn)) throw new Error(`Không thấy ảnh bìa: ${tn}`);
    if (!mimeAnh(tn)) throw new Error("Ảnh bìa chỉ nhận jpg hoặc png.");
    if (fs.statSync(tn).size > 2 * 1048576) throw new Error("Ảnh bìa tối đa 2MB.");
    thumbnail_path = tn;
  }

  const meta = {
    snippet: {
      title: tieu_de, description: mo_ta,
      categoryId: cfg.danh_muc, defaultLanguage: cfg.ngon_ngu, defaultAudioLanguage: cfg.ngon_ngu,
      ...(Array.isArray(tags) && tags.length ? { tags: tags.slice(0, 15).map(String) } : {}),
    },
    status: {
      privacyStatus: che_do,
      selfDeclaredMadeForKids: false,
      containsSyntheticMedia: !!nhan_ai,
      ...(publish_at ? { publishAt: new Date(publish_at).toISOString() } : {}),
    },
  };
  const MB = +(fs.statSync(abs).size / 1048576).toFixed(2);
  if (isDryRun()) {
    return dry(`YouTube: tải ${path.basename(abs)} lên kênh của không gian "${kgTen()}"`, {
      tieu_de, mo_ta_ky_tu: mo_ta.length, che_do, publish_at: publish_at || null, nhan_ai: !!nhan_ai,
      phu_de: co_srt ? path.basename(srt) : null, anh_bia: thumbnail_path ? path.basename(thumbnail_path) : null,
      dung_luong_MB: MB, canh_bao: kt.canh_bao,
    });
  }

  const v = await uploadVideo({ file: abs, meta, mime });
  const canh_bao = [...kt.canh_bao];
  const that = v?.status?.privacyStatus;
  if (that && that !== che_do)
    canh_bao.push(`YouTube đặt video ở chế độ "${that}" dù yêu cầu "${che_do}". Thường do dự án Google Cloud chưa qua kiểm định API — chỉnh lại trong YouTube Studio.`);

  const ra = {
    da_dang: true, loai: "YOUTUBE", video_id: v.id,
    link: `https://youtu.be/${v.id}`, studio: `https://studio.youtube.com/video/${v.id}/edit`,
    che_do_yeu_cau: che_do, che_do_that: that || null,
    hen_gio: publish_at ? new Date(publish_at).toISOString() : null,
    dung_luong_MB: MB, canh_bao,
  };
  // Video đã lên rồi: phụ đề và ảnh bìa lỗi chỉ báo lại, KHÔNG làm hỏng cả lần đăng.
  if (co_srt) {
    try { ra.phu_de = { ok: true, ...(await themPhuDe({ video_id: v.id, srt, ngon_ngu: cfg.ngon_ngu, ten: "Tiếng Việt" })) }; }
    catch (e) { ra.phu_de = { ok: false, loi: e.message }; ra.canh_bao.push(`Phụ đề chưa gắn được: ${e.message}`); }
  }
  if (thumbnail_path) {
    try { await datAnhBia({ video_id: v.id, file: thumbnail_path }); ra.anh_bia = { ok: true }; }
    catch (e) { ra.anh_bia = { ok: false, loi: e.message }; ra.canh_bao.push(`Ảnh bìa chưa đặt được: ${e.message}`); }
  }
  return ra;
}

// ---- quản lý video đã đăng --------------------------------------------------------

/** Video của kênh, mới nhất trước: playlist "uploads" rồi videos.list để có quyền xem và giờ hẹn. */
export async function listVideos({ limit = 25 } = {}) {
  can();
  const n = Math.min(Math.max(Number(limit) || 25, 1), 50);
  const ch = await yt(`${API}/channels?part=contentDetails&mine=true`);
  const uploads = ch.json?.items?.[0]?.contentDetails?.relatedPlaylists?.uploads;
  if (!uploads) throw new Error("Tài khoản Google này chưa có kênh YouTube (hoặc là tài khoản thương hiệu chưa chọn kênh khi cấp quyền).");
  const pl = await yt(`${API}/playlistItems?part=contentDetails&maxResults=${n}&playlistId=${encodeURIComponent(uploads)}`);
  const ids = (pl.json?.items || []).map((i) => i.contentDetails?.videoId).filter(Boolean);
  if (!ids.length) return { video: [] };
  const vs = await yt(`${API}/videos?part=snippet,status,statistics&id=${ids.map(encodeURIComponent).join(",")}`);
  const byId = new Map((vs.json?.items || []).map((v) => [v.id, v]));
  return {
    video: ids.map((id) => byId.get(id)).filter(Boolean).map((v) => ({
      id: v.id, tieu_de: v.snippet?.title || "", mo_ta: v.snippet?.description || "",
      dang_luc: v.snippet?.publishedAt || null, che_do: v.status?.privacyStatus || null, hen_gio: v.status?.publishAt || null,
      link: `https://youtu.be/${v.id}`, studio: `https://studio.youtube.com/video/${v.id}/edit`,
      anh: v.snippet?.thumbnails?.medium?.url || v.snippet?.thumbnails?.default?.url || null,
      luot_xem: v.statistics?.viewCount != null ? Number(v.statistics.viewCount) : null,
    })),
  };
}

/**
 * Sửa tiêu đề, mô tả, quyền xem hoặc giờ hẹn của một video đã đăng.
 * videos.update ghi đè cả snippet nên đọc bản hiện tại rồi chỉ đổi phần được yêu cầu (categoryId là bắt buộc).
 * publish_at = "" gỡ giờ hẹn; có giờ hẹn thì video phải để private tới giờ đó.
 */
export async function capNhatVideo({ video_id, tieu_de, mo_ta, che_do, publish_at } = {}) {
  can();
  if (!video_id) throw new Error("Thiếu video_id.");
  const cur = await yt(`${API}/videos?part=snippet,status&id=${encodeURIComponent(video_id)}`);
  const v = cur.json?.items?.[0];
  if (!v) throw new Error("Không thấy video này trên kênh (có thể đã bị xoá).");

  const tieuMoi = tieu_de !== undefined ? String(tieu_de).trim() : v.snippet.title;
  const moTaMoi = mo_ta !== undefined ? String(mo_ta).trim() : v.snippet.description;
  let cheDoMoi = che_do || v.status.privacyStatus;
  let hen = publish_at === undefined ? (v.status.publishAt || null) : (publish_at || null);
  if (hen) cheDoMoi = "private";

  const kt = kiemTra({ tieu_de: tieuMoi, mo_ta: moTaMoi, che_do: cheDoMoi, publish_at: publish_at ? publish_at : undefined });
  if (kt.loi.length) return { da_sua: false, ly_do: "Nội dung chưa hợp lệ với YouTube", loi: kt.loi };
  if (isDryRun()) {
    return dry(`YouTube: sửa video ${video_id}`, { tieu_de: tieuMoi, mo_ta_ky_tu: moTaMoi.length, che_do: cheDoMoi, publish_at: hen });
  }
  const body = {
    id: video_id,
    snippet: {
      title: tieuMoi, description: moTaMoi, categoryId: v.snippet.categoryId,
      ...(v.snippet.tags ? { tags: v.snippet.tags } : {}),
      ...(v.snippet.defaultLanguage ? { defaultLanguage: v.snippet.defaultLanguage } : {}),
    },
    status: {
      privacyStatus: cheDoMoi,
      selfDeclaredMadeForKids: v.status.selfDeclaredMadeForKids ?? false,
      ...(hen ? { publishAt: new Date(hen).toISOString() } : {}),
    },
  };
  const r = await yt(`${API}/videos?part=snippet,status`, {
    method: "PUT", headers: { "Content-Type": "application/json; charset=UTF-8" }, body: JSON.stringify(body),
  });
  return {
    da_sua: true, video_id, tieu_de: r.json?.snippet?.title ?? tieuMoi, che_do: r.json?.status?.privacyStatus ?? cheDoMoi,
    hen_gio: r.json?.status?.publishAt || null, canh_bao: kt.canh_bao,
  };
}

/** Xoá hẳn một video khỏi kênh. Không hoàn tác được nên bắt buộc confirm === true. */
export async function xoaVideo({ video_id, confirm } = {}) {
  can();
  if (!video_id) throw new Error("Thiếu video_id.");
  if (confirm !== true) return { da_xoa: false, ly_do: "Cần confirm — xoá video không hoàn tác được" };
  if (isDryRun()) return dry(`YouTube: xoá video ${video_id}`, {});
  await yt(`${API}/videos?id=${encodeURIComponent(video_id)}`, { method: "DELETE" });
  return { da_xoa: true, video_id };
}

// ---- kiểm tra sẵn sàng đăng ---------------------------------------------------------

/**
 * Danh sách kiểm TỪNG BƯỚC trước khi đăng, rẻ (khoảng 2 đơn vị quota) và không tạo gì trên kênh:
 * client → đã kết nối → refresh token còn sống → đủ quyền → API đã bật + thấy kênh.
 * Mỗi bước hỏng có hướng dẫn sửa; bước hỏng thì không chạy các bước sau.
 */
export async function kiemTraSanSang() {
  const buoc = [];
  const them = (ma, ten, ok, thong_diep, huong_dan = null) => { buoc.push({ ma, ten, ok, thong_diep, huong_dan }); return ok; };
  const ra = () => ({ san_sang: buoc.length > 0 && buoc.every((b) => b.ok), buoc, kenh: null, ...extra });
  const extra = {};
  const c = chon(env());

  if (!them("client", "Client OAuth", !!(c.id && c.secret), c.id ? "Đã có Client ID và secret" : "Chưa có Client ID / secret",
    "Tạo OAuth client loại Desktop app trong Google Cloud, rồi dán Client ID và secret ở khối YouTube.")) return ra();
  if (!them("ket_noi", "Đã kết nối kênh", !!c.rt, c.rt ? "Đã có refresh token" : "Chưa kết nối kênh",
    "Bấm Kết nối YouTube và cho phép đủ các ô quyền.")) return ra();

  let tk;
  try { tk = await accessToken(); them("token", "Token còn dùng được", true, "Google cấp được access token mới"); }
  catch (e) {
    them("token", "Token còn dùng được", false, e.message,
      "Kết nối lại. Nếu màn hình đồng ý OAuth đang ở trạng thái Testing thì token chỉ sống 7 ngày: chuyển sang In production.");
    return ra();
  }

  try {
    const r = await fetch(`${TOKENINFO_URL}?access_token=${encodeURIComponent(tk)}`);
    const j = await r.json().catch(() => ({}));
    const co = String(j.scope || "").split(" ");
    const thieu = SCOPES.filter((s) => !co.includes(s));
    if (r.ok && j.scope) them("quyen", "Đủ quyền", thieu.length === 0,
      thieu.length ? `Thiếu quyền: ${thieu.map((s) => s.split("/").pop()).join(", ")}` : "Có quyền đăng và quản lý video",
      "Kết nối lại và tick đủ các ô quyền trên màn hình Google.");
  } catch { /* không đọc được tokeninfo thì bỏ bước này, các bước sau vẫn chứng minh được */ }
  if (buoc.some((b) => !b.ok)) return ra();

  try {
    const { json } = await yt(`${API}/channels?part=snippet,status&mine=true`);
    const k = json?.items?.[0];
    if (!k) { them("kenh", "Thấy kênh YouTube", false, "Tài khoản Google này chưa có kênh",
      "Tạo kênh YouTube cho tài khoản, hoặc nếu là tài khoản thương hiệu thì chọn đúng kênh khi cấp quyền."); return ra(); }
    them("kenh", "Thấy kênh YouTube", true, `Kênh: ${k.snippet?.title || k.id}`);
    extra.kenh = { id: k.id, ten: k.snippet?.title || null, custom_url: k.snippet?.customUrl || null };
    const dai = k.status?.longUploadsStatus;
    if (dai && dai !== "allowed" && dai !== "longUploadsUnspecified") {
      them("video_dai", "Video dài hơn 15 phút", false, `Kênh chưa được tải video dài (${dai})`,
        "Xác minh số điện thoại cho kênh tại youtube.com/verify. Video dưới 15 phút không bị ảnh hưởng.");
    }
  } catch (e) {
    them("kenh", "API đã bật và thấy kênh", false, e.message,
      /accessNotConfigured|API.*(not|chưa).*(enabled|bật)/i.test(e.message)
        ? "Bật YouTube Data API v3 cho project Google Cloud của Client ID đang dùng." : "Kiểm lại kết nối ở trên.");
  }
  // video_dai chỉ là cảnh báo, không chặn đăng video ngắn
  return { san_sang: buoc.filter((b) => b.ma !== "video_dai").every((b) => b.ok), buoc, ...extra };
}

/**
 * Phép thử ĐĂNG THẬT: tải lên video thử 1 giây ở chế độ "không công khai", đọc lại quyền xem YouTube thực sự áp dụng,
 * rồi XOÁ ngay. Là cách duy nhất để biết: upload chạy được không, và project có bị YouTube ép video về riêng tư
 * (project chưa audit) hay không. Tốn 1 lượt upload trong hạn mức ngày. Không chạy ở chế độ thử.
 */
export async function thuDangThat() {
  can();
  if (isDryRun()) {
    return { chay: false, ly_do: "Đang ở chế độ thử. Phép thử này tải một video thật lên kênh nên cần bật ĐĂNG THẬT (công tắc ở thanh trên) rồi chạy lại." };
  }
  const cfg = cauHinh().mac_dinh;
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "studio-yt-"));
  const file = path.join(dir, "thu.mp4");
  fs.writeFileSync(file, Buffer.from(VIDEO_THU_BASE64, "base64"));
  const ra = { chay: true, upload_ok: false, che_do_yeu_cau: "unlisted", che_do_that: null, bi_khoa_private: false, da_xoa: false, video_id: null };
  let id = null;
  try {
    const meta = {
      snippet: {
        title: `Studio thử đăng ${new Date().toISOString().slice(0, 16).replace("T", " ")} (tự xoá)`,
        description: "Video thử của Studio để kiểm tra kết nối. Sẽ được xoá ngay.",
        categoryId: cfg.danh_muc, defaultLanguage: cfg.ngon_ngu,
      },
      status: { privacyStatus: "unlisted", selfDeclaredMadeForKids: false },
    };
    const v = await uploadVideo({ file, meta, mime: "video/mp4" });
    id = v.id;
    ra.upload_ok = true;
    ra.video_id = id;
    ra.che_do_that = v.status?.privacyStatus || null;
    ra.bi_khoa_private = ra.che_do_that === "private";
  } catch (e) {
    ra.loi = e.message;
  } finally {
    if (id) {
      try { await yt(`${API}/videos?id=${encodeURIComponent(id)}`, { method: "DELETE" }); ra.da_xoa = true; }
      catch (e) { ra.loi_xoa = e.message; ra.studio = `https://studio.youtube.com/video/${id}/edit`; }
    }
    fs.rmSync(dir, { recursive: true, force: true });
  }
  ra.ket_luan = !ra.upload_ok
    ? `Không đăng được: ${ra.loi}`
    : ra.bi_khoa_private
      ? "Đăng được, nhưng YouTube ép video về RIÊNG TƯ dù yêu cầu 'không công khai': project Google Cloud chưa được audit. "
        + "Video đăng qua Studio sẽ ở chế độ riêng tư tới khi project qua audit (form YouTube API Services Audit and Quota Extension). Bạn vẫn đổi sang công khai thủ công trong YouTube Studio được."
      : `Đăng được và quyền xem được tôn trọng (YouTube áp dụng '${ra.che_do_that}').`;
  if (ra.upload_ok && !ra.da_xoa) ra.ket_luan += ` Chưa xoá được video thử, hãy xoá tay: ${ra.studio}`;
  return ra;
}
