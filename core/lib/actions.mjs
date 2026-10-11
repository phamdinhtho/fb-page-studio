// Hành động với Facebook Page: kết nối, đăng bài, và quản lý bài đã đăng (xem, sửa caption, xoá, bài hẹn giờ).
import fs from "node:fs";
import path from "node:path";
import { API, ghiFile, layToken, layPageId, need, pageToken, graph, uploadForm, rootDir } from "./core.mjs";

const ENV = () => path.join(rootDir(), ".env");

// DRY_RUN đọc lại từ .env mỗi lần -> bật/tắt từ giao diện có hiệu lực ngay
export function isDryRun() {
  try {
    const m = fs.readFileSync(ENV(), "utf8").match(/^\s*FB_DRY_RUN\s*=\s*(.*)$/m);
    return String(m?.[1] ?? "true").trim().replace(/["']/g, "").toLowerCase() !== "false";
  } catch { return true; }
}
export function setDryRun(on) {
  let s = fs.readFileSync(ENV(), "utf8");
  // [ \t] chứ không phải \s — \s với cờ m sẽ ăn luôn dòng trắng phía trên.
  s = /^[ \t]*FB_DRY_RUN[ \t]*=/m.test(s)
    ? s.replace(/^[ \t]*FB_DRY_RUN[ \t]*=.*$/m, `FB_DRY_RUN=${on ? "true" : "false"}`)
    : s.trimEnd() + `\nFB_DRY_RUN=${on ? "true" : "false"}\n`;
  ghiFile(ENV(), s);
  return isDryRun();
}

// --- Cấu hình FB_PAGE_ID / FB_PAGE_ACCESS_TOKEN (sửa được từ giao diện) ---
// Ghi thẳng vào mcp/.env, giữ nguyên comment và các key khác.
// core.mjs tự đọc lại .env khi mtime đổi -> không cần khởi động lại server.
function docEnv() {
  const o = {};
  try {
    for (const line of fs.readFileSync(ENV(), "utf8").split("\n")) {
      const g = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
      if (g) o[g[1]] = g[2].replace(/^["']|["']$/g, "").trim();
    }
  } catch { /* chưa có .env */ }
  return o;
}

function ghiEnv(patch) {
  let s = "";
  try { s = fs.readFileSync(ENV(), "utf8"); } catch { /* tạo mới */ }
  for (const [k, v] of Object.entries(patch)) {
    // [ \t] chứ không phải \s — \s với cờ m sẽ ăn luôn dòng trắng phía trên.
    const re = new RegExp(`^[ \\t]*${k}[ \\t]*=.*$`, "m");
    s = re.test(s) ? s.replace(re, `${k}=${v}`) : s.trimEnd() + `\n${k}=${v}\n`;
  }
  if (!s.endsWith("\n")) s += "\n";
  ghiFile(ENV(), s, { mode: 0o600 });
}

// Chỉ trả về phần che của token — token thật không bao giờ ra khỏi máy chủ.
function cheToken(t) {
  if (!t) return "";
  return t.length <= 8 ? "•".repeat(t.length) : `${t.slice(0, 4)}…${"•".repeat(6)}${t.slice(-4)}`;
}

export function cauHinh() {
  const e = docEnv();
  const t = e.FB_PAGE_ACCESS_TOKEN || "";
  return {
    FB_PAGE_ID: e.FB_PAGE_ID || "",
    co_token: !!t,
    token_che: cheToken(t),
    do_dai_token: t.length,
    DRY_RUN: isDryRun(),
    duong_dan_env: ENV(),
  };
}

// page_id: chỉ số. token: bỏ trống = giữ token đang có.
export async function luuCauHinh({ page_id, token } = {}) {
  const patch = {};

  if (page_id !== undefined && page_id !== null && String(page_id).trim() !== "") {
    const id = String(page_id).trim();
    if (!/^\d{5,25}$/.test(id)) throw new Error("FB_PAGE_ID phải là dãy số (5-25 chữ số). Lấy ở Facebook > Page > About > Page ID.");
    patch.FB_PAGE_ID = id;
  }

  if (token !== undefined && token !== null && String(token).trim() !== "") {
    const tk = String(token).trim();
    if (/\s/.test(tk)) throw new Error("Token không được chứa khoảng trắng hay dấu xuống dòng — dán lại cho đủ và liền mạch.");
    if (tk.length < 40) throw new Error(`Token quá ngắn (${tk.length} ký tự) — token Facebook thường dài trên 100 ký tự. Xem mcp/HUONG-DAN-MCP.md hoặc chạy bash mcp/lay-token.sh.`);
    if (!/^[A-Za-z0-9_.\-]+$/.test(tk)) throw new Error("Token có ký tự lạ — chỉ gồm chữ, số, _ . và -. Dán lại đừng kèm dấu ngoặc hay chữ 'Bearer'.");
    patch.FB_PAGE_ACCESS_TOKEN = tk;
    // token dán tay thì không biết hạn -> xoá metadata cũ, đừng để giao diện báo sai
    patch.FB_TOKEN_HAN = "";
    patch.FB_TOKEN_NGAY = "";
  }

  if (!Object.keys(patch).length) throw new Error("Không có gì để lưu — điền FB_PAGE_ID hoặc token.");

  const truoc = docEnv();
  ghiEnv(patch);

  // Thử gọi Graph API ngay. Sai thì trả .env về như cũ để giao diện không rơi vào trạng thái hỏng.
  try {
    const p = await graph(layPageId(), { params: { fields: "id,name,category,fan_count" } });
    return { da_luu: true, page: p, cau_hinh: cauHinh() };
  } catch (e) {
    ghiEnv({
      FB_PAGE_ID: truoc.FB_PAGE_ID || "",
      FB_PAGE_ACCESS_TOKEN: truoc.FB_PAGE_ACCESS_TOKEN || "",
    });
    throw new Error(`Cấu hình mới không gọi được Facebook nên đã hoàn tác về giá trị cũ. Lỗi: ${e.message}`);
  }
}

// --- Đổi token ngắn hạn -> page token vĩnh viễn (Facebook không có refresh token) ---
// Chuỗi bắt buộc: token ngắn hạn -> user token dài hạn (60 ngày) -> page token KHÔNG hết hạn.
// APP_SECRET chỉ đi qua bộ nhớ, KHÔNG bao giờ được ghi vào file nào.
async function fbGet(endpoint, params) {
  const url = new URL(`${API}/${endpoint}`);
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, String(v));
  const res = await fetch(url);
  const j = await res.json().catch(() => ({}));
  if (j?.error) throw new Error(j.error.message || `Graph API ${res.status}`);
  if (!res.ok) throw new Error(`Graph API ${res.status}`);
  return j;
}

// Token đang lưu còn sống không. Không cần app secret -> gọi thử /me là biết.
export async function trangThaiToken() {
  const c = cauHinh(), e = docEnv();
  const meta = {
    han: e.FB_TOKEN_HAN || "",           // "0" = vĩnh viễn, số khác = mốc unix, "" = không rõ
    ngay_lay: e.FB_TOKEN_NGAY || "",
  };
  if (!c.co_token) return { ...c, ...meta, song: false, ly_do: "chưa có token trong .env" };
  try {
    const me = await fbGet("me", { fields: "id,name", access_token: layToken() });
    return { ...c, ...meta, song: true, chu_the: me.name || me.id, la_page: me.id === c.FB_PAGE_ID };
  } catch (err) {
    return { ...c, ...meta, song: false, ly_do: err.message };
  }
}

export async function doiTokenDaiHan({ app_id, app_secret, token_ngan_han, page_id } = {}) {
  const id = String(app_id || "").trim();
  const secret = String(app_secret || "").trim();
  const ngan = String(token_ngan_han || "").trim();
  const pid = String(page_id || "").trim() || docEnv().FB_PAGE_ID || "";

  if (!/^\d{10,25}$/.test(id)) throw new Error("APP_ID phải là dãy số. Lấy ở developers.facebook.com/apps → app của bạn → Settings → Basic.");
  if (!/^[A-Za-z0-9]{20,64}$/.test(secret)) throw new Error("APP_SECRET không đúng dạng (chuỗi chữ+số, thường 32 ký tự). Bấm Show ở ô App Secret để copy.");
  if (ngan.length < 40 || /\s/.test(ngan)) throw new Error("Token ngắn hạn không hợp lệ — copy User Token ở developers.facebook.com/tools/explorer, dán liền mạch.");
  if (!/^\d{5,25}$/.test(pid)) throw new Error("Chưa có FB_PAGE_ID để biết lấy token của page nào. Điền ở phần trên rồi lưu trước.");

  // Không để app secret lọt ra thông báo lỗi trả về trình duyệt.
  const sach = (m) => String(m).split(secret).join("***").split(ngan).join("***");

  let dai, dsPage, pageToken2, han = "", quyen = null;

  try {
    const r1 = await fbGet("oauth/access_token", {
      grant_type: "fb_exchange_token", client_id: id, client_secret: secret, fb_exchange_token: ngan,
    });
    dai = r1.access_token;
    if (!dai) throw new Error("Facebook không trả về user token dài hạn.");
  } catch (e) { throw new Error(`Bước 1 (đổi sang user token dài hạn) lỗi: ${sach(e.message)}`); }

  try {
    dsPage = await fbGet("me/accounts", { fields: "id,name,access_token", access_token: dai });
  } catch (e) { throw new Error(`Bước 2 (đọc danh sách page) lỗi: ${sach(e.message)}`); }

  const hit = (dsPage.data || []).find((p) => p.id === pid);
  if (!hit?.access_token) {
    const ds = (dsPage.data || []).map((p) => `${p.name} (${p.id})`).join(", ") || "không có page nào";
    throw new Error(`Token này không quản page ${pid}. Các page nó quản: ${ds}. Sửa FB_PAGE_ID cho khớp, hoặc cấp quyền pages_show_list khi lấy token.`);
  }
  pageToken2 = hit.access_token;

  // debug_token: xác nhận page token thật sự không có ngày hết hạn
  try {
    const d = (await fbGet("debug_token", { input_token: pageToken2, access_token: `${id}|${secret}` })).data || {};
    han = String(d.expires_at ?? "");
    quyen = d.scopes || null;
  } catch { /* không đọc được hạn thì thôi, không chặn */ }

  // Sao lưu .env rồi ghi token mới
  try { if (fs.existsSync(ENV())) fs.copyFileSync(ENV(), `${ENV()}.bak.${new Date().toISOString().replace(/[:.]/g, "-")}`); } catch { /* bỏ qua */ }
  ghiEnv({
    FB_PAGE_ID: pid,
    FB_PAGE_ACCESS_TOKEN: pageToken2,
    FB_TOKEN_HAN: han,
    FB_TOKEN_NGAY: new Date().toISOString().slice(0, 10),
  });

  let page = null;
  try { page = await fbGet(pid, { fields: "id,name,category,fan_count", access_token: pageToken2 }); }
  catch (e) { throw new Error(`Đã ghi token mới nhưng gọi thử page vẫn lỗi: ${sach(e.message)}`); }

  return {
    da_luu: true,
    page,
    vinh_vien: han === "0" || han === "",
    han_dung: han === "0" || han === "" ? "không hết hạn" : new Date(Number(han) * 1000).toLocaleString("vi-VN"),
    quyen,
    cau_hinh: cauHinh(),
  };
}

function dry(action, detail) {
  return { DRY_RUN: true, ghi_chu: "Chưa đăng gì thật. Tắt chế độ thử để đăng thật.", hanh_dong_se_lam: action, du_lieu: detail };
}
function guard(_message, _force) {
  // Studio chỉ đăng nội dung do ClipNest gửi sang, không áp luật caption của persona (A9, rượu bia, giọng văn...):
  // chặn nhầm một clip nấu ăn vì chữ "uống" là sai chỗ. Giới hạn của từng nền tảng được kiểm ở lúc đăng.
  return { chan: false, canh_bao: [] };
}

export async function check() {
  need();
  const probe = async (fn) => { try { return { ok: true, data: await fn() }; } catch (e) { return { ok: false, loi: e.message }; } };
  // metadata=1 -> Graph trả về metadata.type ("page" hay "user"): cách duy nhất chắc chắn phân biệt page với trang cá nhân.
  const rPage = await probe(() => graph(layPageId(), { params: {
    metadata: 1, fields: "id,name,category,followers_count,fan_count,link,picture.width(160).height(160)",
  } }));
  const rPosts = await probe(() => graph(`${layPageId()}/published_posts`, { params: { limit: 1, fields: "id,created_time" } }));
  const P = rPage.data || null;
  const loai_node = !P ? null
    : P.metadata?.type ? P.metadata.type
    : (P.category != null || P.fan_count != null) ? "page" : "user";
  return {
    page: P && {
      id: P.id, name: P.name, category: P.category ?? null,
      followers_count: P.followers_count ?? null, fan_count: P.fan_count ?? null,
      link: P.link ?? null, avatar: P.picture?.data?.url || null,
    },
    loai_node,
    la_page: loai_node == null ? null : loai_node === "page",
    kha_nang: { doc_page: rPage.ok, doc_bai: rPosts.ok },
    loi_gap_phai: Object.fromEntries(Object.entries({ doc_page: rPage, doc_bai: rPosts }).filter(([, v]) => !v.ok).map(([k, v]) => [k, v.loi])),
    DRY_RUN: isDryRun(),
  };
}

export async function listPosts(limit = 10) {
  need();
  const DAY_DU = "id,message,created_time,permalink_url,attachments{media_type},likes.summary(true),comments.summary(true),shares";
  let r, day_du = true;
  try { r = await graph(`${layPageId()}/published_posts`, { params: { limit, fields: DAY_DU } }); }
  catch (e) {
    if (!/permission|#10|#283/.test(e.message)) throw e;
    day_du = false;
    r = await graph(`${layPageId()}/published_posts`, { params: { limit, fields: "id,message,created_time" } });
  }
  const bai = (r.data || []).map((p) => ({
    id: p.id, ngay: p.created_time, caption: p.message,
    loai: p.attachments?.data?.[0]?.media_type || (day_du ? "text" : null),
    like: p.likes?.summary?.total_count ?? null,
    comment: p.comments?.summary?.total_count ?? null,
    share: p.shares?.count ?? 0,
    link: p.permalink_url || null,
  }));
  return { bai_viet: bai, day_du };
}

export async function publishText({ message, scheduled_publish_time, force }) {
  const g = guard(message, force); if (g.chan) return g.ket_qua;
  need();
  const params = { message };
  if (scheduled_publish_time) { params.published = "false"; params.scheduled_publish_time = scheduled_publish_time; }
  if (isDryRun()) return dry(`POST ${layPageId()}/feed`, { ...params, canh_bao_lint: g.canh_bao });
  const r = await graph(`${layPageId()}/feed`, { method: "POST", params });
  return { da_dang: true, loai: "CHỮ", post_id: r.id, canh_bao_lint: g.canh_bao };
}

export async function publishPhotos({ message, image_paths = [], scheduled_publish_time, force }) {
  if (image_paths.length < 1 || image_paths.length > 4) throw new Error("Cần 1–4 ảnh (luật 07)");
  const g = guard(message, force); if (g.chan) return g.ket_qua;
  need();
  for (const p of image_paths) if (!fs.existsSync(path.resolve(p))) throw new Error(`Không thấy ảnh: ${p}`);
  if (isDryRun()) return dry(`đăng ${image_paths.length} ảnh`, { message, image_paths, canh_bao_lint: g.canh_bao });
  if (image_paths.length === 1) {
    const extra = { caption: message };
    if (scheduled_publish_time) { extra.published = "false"; extra.scheduled_publish_time = scheduled_publish_time; }
    const r = await graph(`${layPageId()}/photos`, { method: "POST", body: uploadForm(image_paths[0], extra) });
    return { da_dang: true, loai: "ẢNH", photo_id: r.id, post_id: r.post_id, canh_bao_lint: g.canh_bao };
  }
  const ids = [];
  for (const p of image_paths) ids.push((await graph(`${layPageId()}/photos`, { method: "POST", body: uploadForm(p, { published: "false" }) })).id);
  const params = { message };
  ids.forEach((id, i) => { params[`attached_media[${i}]`] = JSON.stringify({ media_fbid: id }); });
  if (scheduled_publish_time) { params.published = "false"; params.scheduled_publish_time = scheduled_publish_time; }
  const r = await graph(`${layPageId()}/feed`, { method: "POST", params });
  return { da_dang: true, loai: "ALBUM", post_id: r.id, so_anh: ids.length, canh_bao_lint: g.canh_bao };
}

export async function publishVideo({ message, video_path, force }) {
  const g = guard(message, force); if (g.chan) return g.ket_qua;
  need();
  if (!fs.existsSync(path.resolve(video_path))) throw new Error(`Không thấy video: ${video_path}`);
  if (isDryRun()) return dry(`POST ${layPageId()}/videos`, { description: message, video_path, canh_bao_lint: g.canh_bao });
  const r = await graph(`${layPageId()}/videos`, { method: "POST", body: uploadForm(video_path, { description: message }) });
  return { da_dang: true, loai: "VIDEO THƯỜNG (feed, không phải Reels)", video_id: r.id, canh_bao_lint: g.canh_bao };
}

export async function publishReel({ message, video_path, video_state = "PUBLISHED", scheduled_publish_time, force }) {
  const g = guard(message, force); if (g.chan) return g.ket_qua;
  if (video_state === "SCHEDULED" && !scheduled_publish_time) throw new Error("SCHEDULED cần scheduled_publish_time (unix giây, ≥10 phút nữa)");
  need();
  const abs = path.resolve(video_path);
  if (!fs.existsSync(abs)) throw new Error(`Không thấy video: ${abs}`);
  const size = fs.statSync(abs).size;
  if (isDryRun()) return dry(`Reels 3 pha -> ${layPageId()}/video_reels (${video_state})`, { description: message, video_path: abs, dung_luong_MB: +(size / 1048576).toFixed(2), canh_bao_lint: g.canh_bao });

  const tk = await pageToken();
  const r1 = await graph(`${layPageId()}/video_reels`, { method: "POST", params: { upload_phase: "start" } });
  if (!r1.video_id) throw new Error(`Pha 1 thất bại: ${JSON.stringify(r1)}`);
  const up = await fetch(`https://rupload.facebook.com/video-upload/v21.0/${r1.video_id}`, {
    method: "POST",
    headers: { Authorization: `OAuth ${tk}`, offset: "0", file_size: String(size) },
    body: fs.readFileSync(abs),
  });
  const upJson = await up.json().catch(() => ({}));
  if (!up.ok || upJson?.success === false) throw new Error(`Pha 2 (upload) thất bại: ${JSON.stringify(upJson)}`);
  const p3 = { upload_phase: "finish", video_id: r1.video_id, video_state, description: message };
  if (video_state === "SCHEDULED") p3.scheduled_publish_time = scheduled_publish_time;
  const r3 = await graph(`${layPageId()}/video_reels`, { method: "POST", params: p3 });
  return {
    da_dang: true, loai: "REELS", video_state, video_id: r1.video_id, ket_qua_pha_3: r3,
    dung_luong_MB: +(size / 1048576).toFixed(2), canh_bao_lint: g.canh_bao,
    ghi_chu: video_state === "DRAFT" ? "Đã lưu NHÁP — chỉ admin thấy."
      : video_state === "SCHEDULED" ? "Đã hẹn giờ." : "ĐÃ LÊN CÔNG KHAI. Reels cần vài phút để xử lý.",
  };
}

export async function reelStatus(video_id) {
  need();
  return graph(video_id, { params: { fields: "status,permalink_url,created_time,length" } });
}

/** Bài đã hẹn giờ (chưa lên) của page: để xem, sửa caption hoặc huỷ trước giờ đăng. */
export async function listScheduled(limit = 25) {
  need();
  const r = await graph(`${layPageId()}/scheduled_posts`, { params: { limit, fields: "id,message,created_time,scheduled_publish_time,permalink_url" } });
  const gio = (v) => (v == null ? null : typeof v === "number" ? new Date(v * 1000).toISOString() : (Number.isNaN(Date.parse(v)) ? null : new Date(v).toISOString()));
  return { bai_hen_gio: (r.data || []).map((p) => ({ id: p.id, caption: p.message || "", hen_luc: gio(p.scheduled_publish_time), tao_luc: p.created_time || null, link: p.permalink_url || null })) };
}

export async function deletePost({ post_id, confirm }) {
  need();
  if (confirm !== true) return { da_xoa: false, ly_do: "Cần confirm — xoá bài không hoàn tác được" };
  if (isDryRun()) return dry(`DELETE ${post_id}`, {});
  return { da_xoa: true, post_id, ket_qua: await graph(post_id, { method: "DELETE" }) };
}


// Sửa caption bài ĐÃ ĐĂNG (Graph API cho phép với bài feed; reel thì thử cả 2 node)
export async function editCaption({ post_id, video_id, message, force }) {
  const g = guard(message, force); if (g.chan) return g.ket_qua;
  need();
  if (isDryRun()) return dry(`sửa caption ${post_id || video_id}`, { message, canh_bao_lint: g.canh_bao });
  const thu = [];
  if (post_id) thu.push([post_id, { message }]);
  if (video_id) thu.push([video_id, { description: message }]);
  let cuoi = null;
  for (const [node, params] of thu) {
    try { cuoi = { node, ket_qua: await graph(node, { method: "POST", params }) }; break; }
    catch (e) { cuoi = { node, loi: e.message }; }
  }
  return { da_sua: !cuoi?.loi, ...cuoi, caption_moi: message, canh_bao_lint: g.canh_bao };
}
