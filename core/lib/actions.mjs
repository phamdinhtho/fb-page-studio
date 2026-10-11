// Toàn bộ hành động với Facebook Page. MCP server và dashboard đều gọi ở đây
// -> luật lint và chốt an toàn giống nhau tuyệt đối.
import fs from "node:fs";
import * as SL from "./solieu.mjs";
import { docTru } from "./archive.mjs";
import path from "node:path";
import { API, ghiFile, layToken, layPageId, need, pageToken, graph, isHardViolation, lintCaption, uploadForm, rootDir, laKhongGianReup } from "./core.mjs";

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
function guard(message, force) {
  // Luật caption (A9, rượu bia, giọng persona...) viết cho page tự quay. Page reup đăng caption do ClipNest
  // gửi sang nên không áp luật đó: chặn nhầm một clip nấu ăn vì chữ "uống" là sai chỗ.
  if (laKhongGianReup()) return { chan: false, canh_bao: [] };
  const w = lintCaption(message);
  if (isHardViolation(w)) return { chan: true, ket_qua: { da_dang: false, ly_do: "Vi phạm LUẬT CỨNG A9/A4 — force không bỏ qua được", vi_pham: w } };
  if (w.length && !force) return { chan: true, ket_qua: { da_dang: false, ly_do: "Vi phạm luật caption", vi_pham: w, goi_y: "Sửa lại, hoặc bật force nếu cố ý" } };
  return { chan: false, canh_bao: w };
}

export async function check() {
  need();
  const probe = async (fn) => { try { return { ok: true, data: await fn() }; } catch (e) { return { ok: false, loi: e.message }; } };
  // metadata=1 -> Graph trả về metadata.type ("page" hay "user"). Đây là cách DUY NHẤT
  // chắc chắn phân biệt page với trang cá nhân: chỉ nhìn field thì không đủ, vì user
  // cũng có thể có "link", còn page mới thì "category" có lúc rỗng.
  // picture.width/height -> lấy luôn avatar, khỏi gọi thêm một lượt /picture.
  const rPage = await probe(() => graph(layPageId(), { params: {
    metadata: 1,
    fields: "id,name,category,followers_count,fan_count,link,picture.width(160).height(160)",
  } }));
  const rPosts = await probe(() => graph(`${layPageId()}/published_posts`, { params: { limit: 1, fields: "id,created_time" } }));
  const firstPost = rPosts.data?.data?.[0]?.id;
  const rComments = firstPost
    ? await probe(() => graph(`${firstPost}/comments`, { params: { limit: 1, fields: "id,message" } }))
    : { ok: false, loi: "chưa có bài nào để thử" };
  const rInsights = await probe(() => graph(`${layPageId()}/insights`, { params: { metric: "page_post_engagements", period: "days_28" } }));
  let perms = null;
  try { perms = (await graph("me/permissions", { asUser: true })).data?.filter((p) => p.status === "granted").map((p) => p.permission); } catch { /* page token */ }
  const P = rPage.data || null;
  // Suy ra loại node. metadata.type là nguồn chuẩn; nếu Graph không trả (bản API cũ,
  // hoặc token thiếu quyền) thì đoán bằng dấu hiệu chỉ page mới có.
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
    loai_token: perms ? "USER token (tự đổi sang page token)" : "PAGE token",
    quyen_user_token: perms,
    kha_nang: {
      doc_page: rPage.ok, doc_bai: rPosts.ok, doc_comment: rComments.ok, so_lieu: rInsights.ok,
      dang_bai: "đã xác nhận 19/08/2026 (reel 2242179036342656)",
    },
    loi_gap_phai: Object.fromEntries(Object.entries({ doc_page: rPage, doc_bai: rPosts, doc_comment: rComments, so_lieu: rInsights }).filter(([, v]) => !v.ok).map(([k, v]) => [k, v.loi])),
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

export async function listComments({ post_id, limit = 20 } = {}) {
  need();
  const fields = "id,message,created_time,from{name},like_count,is_hidden,comment_count";
  try {
    if (post_id) return { nhom: [{ post_id, comments: (await graph(`${post_id}/comments`, { params: { limit, fields, order: "reverse_chronological", filter: "toplevel" } })).data || [] }] };
    const posts = await graph(`${layPageId()}/published_posts`, { params: { limit: 5, fields: "id,message" } });
    const nhom = [];
    for (const p of posts.data || []) {
      const c = await graph(`${p.id}/comments`, { params: { limit, fields, order: "reverse_chronological", filter: "toplevel" } });
      if (c.data?.length) nhom.push({ post_id: p.id, caption: (p.message || "").slice(0, 70), comments: c.data });
    }
    return { nhom };
  } catch (e) {
    if (/pages_read_user_content|#10|#283/.test(e.message)) return { doc_duoc: false, loi: e.message };
    throw e;
  }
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

export async function replyComment({ comment_id, message }) {
  need();
  if (isDryRun()) return dry(`POST ${comment_id}/comments`, { message });
  const r = await graph(`${comment_id}/comments`, { method: "POST", params: { message } });
  return { da_tra_loi: true, reply_id: r.id };
}

export async function hideComment({ comment_id, hide = true }) {
  need();
  if (isDryRun()) return dry(`POST ${comment_id} (is_hidden=${hide})`, {});
  await graph(comment_id, { method: "POST", params: { is_hidden: hide } });
  return { da_an: hide, comment_id };
}

export async function deletePost({ post_id, confirm }) {
  need();
  if (confirm !== true) return { da_xoa: false, ly_do: "Cần confirm — xoá bài không hoàn tác được" };
  if (isDryRun()) return dry(`DELETE ${post_id}`, {});
  return { da_xoa: true, post_id, ket_qua: await graph(post_id, { method: "DELETE" }) };
}

export async function insights(period = "days_28") {
  need();
  const UNGVIEN = ["page_impressions", "page_impressions_unique", "page_post_engagements", "page_fans", "page_fan_adds", "page_fan_removes", "page_views_total", "page_daily_follows_unique", "page_follows"];
  const song = [], chet = [];
  for (const m of UNGVIEN) {
    try {
      const d = (await graph(`${layPageId()}/insights`, { params: { metric: m, period } })).data?.[0];
      if (d) song.push({ chi_so: d.name, gia_tri: d.values?.at(-1)?.value, mo_ta: d.title });
      else chet.push({ metric: m, ly_do: "không có dữ liệu" });
    } catch (e) { chet.push({ metric: m, ly_do: /valid insights metric/.test(e.message) ? "Meta đã bỏ metric này" : e.message }); }
  }
  return { so_lieu: song, metric_khong_dung_duoc: chet };
}

// ---- Đọc dữ liệu cục bộ trong folder hồ sơ ----
export function localState() {
  const read = (rel) => { try { return fs.readFileSync(path.join(rootDir(), rel), "utf8"); } catch { return ""; } };
  const idx = read("posts/_index.md");
  let tru = [...idx.matchAll(/^- (Trụ \d[^:]*): (\d+)\/(\d+)$/gm)].map((m) => ({ ten: m[1], da: +m[2], can: +m[3] }));
  if (!tru.length) tru = Object.entries(docTru()).map(([ten, can]) => ({ ten, da: 0, can }));  // không gian mới chưa có sổ
  const listDir = (rel) => {
    const dir = path.join(rootDir(), rel);
    try {
      return fs.readdirSync(dir).filter((f) => !f.startsWith(".") && !/\.txt$/i.test(f)).map((f) => {
        const st = fs.statSync(path.join(dir, f));
        const note = path.join(dir, f.replace(/\.[^.]+$/, ".txt"));
        return {
          ten: f, duong_dan: path.join(dir, f), MB: +(st.size / 1048576).toFixed(2),
          thoi_diem: st.mtime.toISOString(),
          ghi_chu: fs.existsSync(note) ? fs.readFileSync(note, "utf8") : null,
          la_video: /\.(mp4|mov)$/i.test(f),
        };
      });
    } catch { return []; }
  };
  const quan = [...read("05-story-timeline.md").matchAll(/^\| ([^|]+) \| ([^|]+) \| (\d{2}\/\d{2}\/\d{4}) \| ([^|]*) \|$/gm)]
    .map((m) => ({ quan: m[1].trim(), khu: m[2].trim(), ngay: m[3], dang: m[4].trim() }))
    .filter((q) => !q.quan.startsWith("*("));
  const CAN_CO = laKhongGianReup() ? [] : ["00-RULES.md", "01-identity.md", "06-content-pillars.md", "08-post-templates.md"];
  const thieu_file = CAN_CO.filter((f) => { try { return !fs.existsSync(path.join(rootDir(), f)) } catch { return true } });
  return {
    tru, quan, thieu_file,
    inbox: listDir("assets/inbox"), bank: listDir("assets/bank"), used: listDir("assets/used"),
    so_bai_da_ghi: [...idx.matchAll(/^\| \d{2}\/\d{2}\/\d{4} \|/gm)].length,
  };
}

export function checklist() {
  const p = path.join(rootDir(), "00-RULES.md");
  try {
    const s = fs.readFileSync(p, "utf8");
    const block = s.slice(s.indexOf("## CHECKLIST TRƯỚC KHI ĐĂNG"));
    return [...block.matchAll(/^- \[ \] (.+)$/gm)].map((m) => m[1].replace(/\*\*/g, ""));
  } catch { return []; }
}

// ---- Số liệu TỪNG BÀI (để so sánh bài đăng qua API vs đăng tay) ----
const METRIC_BAI = [
  "post_impressions", "post_impressions_unique", "post_impressions_organic",
  "post_impressions_organic_unique", "post_impressions_paid",
  "post_engaged_users", "post_clicks", "post_reactions_by_type_total",
  "post_video_views", "post_video_views_organic", "post_video_views_unique",
  "post_video_avg_time_watched", "post_video_view_time", "post_video_complete_views_organic",
];
const METRIC_REEL = [
  "blue_reels_play_count", "post_video_views", "post_video_view_time",
  "post_video_avg_time_watched", "post_video_likes_by_reaction_type",
  "post_impressions_unique", "post_video_social_actions",
];

async function probeMetrics(node, ds, metrics) {
  const song = [], chet = [];
  for (const m of metrics) {
    try {
      const r = await graph(`${node}/${ds}`, { params: { metric: m } });
      const d = r.data?.[0];
      const v = d?.values?.at(-1)?.value;
      if (d && v !== undefined && v !== null && !(typeof v === "object" && !Object.keys(v).length)) song.push({ chi_so: d.name, gia_tri: v });
      else chet.push({ metric: m, ly_do: "không có dữ liệu" });
    } catch (e) { chet.push({ metric: m, ly_do: /valid insights metric|nonexisting/.test(e.message) ? "Meta đã bỏ" : e.message.slice(0, 90) }); }
  }
  return { song, chet };
}

export async function postInsights(post_id) {
  need();
  const co_ban = await graph(post_id, {
    params: { fields: "id,message,created_time,permalink_url,attachments{media_type,target},likes.summary(true),comments.summary(true),shares,is_published" },
  });
  const r = await probeMetrics(post_id, "insights", METRIC_BAI);
  const gio = (Date.now() - new Date(co_ban.created_time).getTime()) / 36e5;
  return {
    post_id, ngay: co_ban.created_time,
    tuoi_gio: +gio.toFixed(1),
    caption: co_ban.message,
    loai: co_ban.attachments?.data?.[0]?.media_type,
    like: co_ban.likes?.summary?.total_count ?? 0,
    comment: co_ban.comments?.summary?.total_count ?? 0,
    share: co_ban.shares?.count ?? 0,
    link: co_ban.permalink_url,
    so_lieu: r.song,
    metric_khong_co: r.chet.length,
  };
}

export async function reelInsights(video_id) {
  need();
  const co_ban = await graph(video_id, { params: { fields: "id,description,created_time,length,permalink_url,status" } }).catch((e) => ({ loi: e.message }));
  const a = await probeMetrics(video_id, "video_insights", METRIC_REEL);
  return { video_id, co_ban, so_lieu: a.song, metric_khong_co: a.chet };
}

// So sánh toàn bộ bài: chuẩn hoá theo tuổi bài để không so lệch
export async function soSanh(limit = 25) {
  need();
  const r = await graph(`${layPageId()}/published_posts`, {
    params: { limit, fields: "id,message,created_time,permalink_url,attachments{media_type},likes.summary(true),comments.summary(true),shares" },
  });
  const bai = [];
  for (const p of r.data || []) {
    const gio = (Date.now() - new Date(p.created_time).getTime()) / 36e5;
    const like = p.likes?.summary?.total_count ?? 0;
    const cmt = p.comments?.summary?.total_count ?? 0;
    const sh = p.shares?.count ?? 0;
    const ins = await probeMetrics(p.id, "insights", ["post_impressions_unique", "post_impressions", "post_engaged_users",
      "post_video_views", "post_video_avg_time_watched", "post_video_complete_views_organic", "post_video_view_time"]);
    const lay = (n) => ins.song.find((x) => x.chi_so === n)?.gia_tri ?? null;
    const reach = lay("post_impressions_unique") ?? lay("post_impressions");
    bai.push({
      id: p.id, ngay: p.created_time, tuoi_gio: +gio.toFixed(1),
      loai: p.attachments?.data?.[0]?.media_type || "text",
      caption: (p.message || "").slice(0, 50),
      like, comment: cmt, share: sh, tuong_tac: like + cmt + sh,
      reach, luot_xem: lay("post_video_views"), nguoi_tuong_tac: lay("post_engaged_users"),
      xem_tb: lay("post_video_avg_time_watched"), xem_het: lay("post_video_complete_views_organic"),
      tong_thoi_gian_xem: lay("post_video_view_time"),
      ty_le_tuong_tac: reach ? +((like + cmt + sh) / reach * 100).toFixed(2) : null,
      link: p.permalink_url,
    });
  }
  // Mỗi lần xem số liệu là một lần đo -> ghi thêm vào chuỗi thời gian.
  // Không chặn luồng chính nếu ghi lỗi: số liệu vẫn phải trả về được.
  let da_ghi = null;
  try { da_ghi = SL.ghiDo(bai); } catch (e) { da_ghi = { loi: e.message }; }
  return {
    bai,
    chuoi_thoi_gian: da_ghi,
    ghi_chu: "Bài mới luôn có số thấp hơn vì chưa đủ thời gian tích luỹ. Chỉ so bài cùng độ tuổi (±24h) và cùng loại.",
  };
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
