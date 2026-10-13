#!/usr/bin/env node
// Chạy: node core/test-youtube.mjs
// Kiểm module YouTube mà KHÔNG chạm Google và KHÔNG chạm khong-gian thật:
//   · chép core/lib sang thư mục tạm, dựng một không gian giả bên cạnh -> mọi file .env ghi vào đó
//   · máy chủ giả đóng vai Google; fetch được bẻ hướng nên undici THẬT vẫn chạy
//     (stream body, Content-Length, header Location, 308 Range)
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import http from "node:http";
import crypto from "node:crypto";
import { fileURLToPath, pathToFileURL } from "node:url";

const CORE = path.dirname(fileURLToPath(import.meta.url));
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), "yt-test-"));
fs.cpSync(path.join(CORE, "lib"), path.join(TMP, "core", "lib"), { recursive: true });
const KG = path.join(TMP, "khong-gian", "kg-thu");
fs.mkdirSync(path.join(KG, "assets", "inbox"), { recursive: true });
fs.writeFileSync(path.join(TMP, "khong-gian", "_current.json"), JSON.stringify({ current: "kg-thu" }));
const ENVF = path.join(KG, ".env");
const datEnv = (dry) => fs.writeFileSync(ENVF, `FB_DRY_RUN=${dry}\n`, { mode: 0o600 }); // như .env thật: chỉ chủ máy đọc
const docEnv = () => fs.readFileSync(ENVF, "utf8");
datEnv("true");

// ---- Google giả ----
const log = [];                 // mọi request đã tới
let kichban = {};               // mỗi test đặt lại
const video = Buffer.alloc(300_000, 7);
const doc = (req) => new Promise((ok) => { const c = []; req.on("data", (d) => c.push(d)); req.on("end", () => ok(Buffer.concat(c))); });
const tra = (res, code, obj, h = {}) => { res.writeHead(code, { "Content-Type": "application/json", ...h }); res.end(obj == null ? "" : JSON.stringify(obj)); };

const may = http.createServer(async (req, res) => {
  const u = new URL(req.url, "http://x");
  const body = await doc(req);
  log.push({ m: req.method, p: u.pathname, q: Object.fromEntries(u.searchParams), h: req.headers, body });
  const bearer = /^Bearer (.+)$/.exec(req.headers.authorization || "")?.[1];

  if (u.pathname === "/token") {
    const f = new URLSearchParams(body.toString());
    if (f.get("grant_type") === "authorization_code") {
      if (f.get("code") !== "MA-DUNG") return tra(res, 400, { error: "invalid_grant" });
      const thieu = kichban.thieu_quyen;
      return tra(res, 200, {
        access_token: "AT-1", refresh_token: kichban.khong_refresh ? undefined : "RT-1", expires_in: 3600,
        scope: thieu ? "https://www.googleapis.com/auth/youtube.upload"
          : "https://www.googleapis.com/auth/youtube.upload https://www.googleapis.com/auth/youtube.force-ssl",
      });
    }
    if (f.get("grant_type") === "refresh_token")
      return f.get("refresh_token") === "RT-1" ? tra(res, 200, { access_token: "AT-2", expires_in: 3600 })
        : tra(res, 400, { error: "invalid_grant", error_description: "Token has been expired or revoked." });
  }
  if (u.pathname === "/revoke") return tra(res, 200, {});
  if (u.pathname === "/tokeninfo")
    return tra(res, 200, { scope: kichban.thieu_quyen_info ? "https://www.googleapis.com/auth/youtube.upload"
      : "https://www.googleapis.com/auth/youtube.upload https://www.googleapis.com/auth/youtube.force-ssl" });
  if (!bearer && !u.pathname.startsWith("/upload/session")) return tra(res, 401, { error: { message: "no token" } });

  if (u.pathname === "/youtube/v3/channels") {
    if (kichban.api_tat) return tra(res, 403, { error: { message: "YouTube Data API v3 has not been used in project 1 before or it is disabled.", errors: [{ reason: "accessNotConfigured" }] } });
    return tra(res, 200, { items: [{ id: "UC1", snippet: { title: "Kênh Thử", customUrl: "@kenhthu" }, status: { longUploadsStatus: kichban.kenh_chua_xac_minh ? "eligible" : "allowed" }, contentDetails: { relatedPlaylists: { uploads: "UU1" } } }] });
  }
  if (u.pathname === "/youtube/v3/playlistItems")
    return tra(res, 200, { items: [{ contentDetails: { videoId: "V1" } }, { contentDetails: { videoId: "V2" } }] });
  if (u.pathname === "/youtube/v3/videos" && req.method === "GET") {
    const ids = (u.searchParams.get("id") || "").split(",");
    const co = { V1: { id: "V1", snippet: { title: "Video một", description: "mô tả một", publishedAt: "2026-10-01T00:00:00Z", categoryId: "22", tags: ["a"], thumbnails: { medium: { url: "https://i.ytimg.com/1.jpg" } } },
                       status: { privacyStatus: "public", selfDeclaredMadeForKids: false }, statistics: { viewCount: "42" } },
                 V2: { id: "V2", snippet: { title: "Video hai", description: "", publishedAt: "2026-10-02T00:00:00Z", categoryId: "24" },
                       status: { privacyStatus: "private", publishAt: "2026-12-01T10:00:00Z", selfDeclaredMadeForKids: false } } };
    return tra(res, 200, { items: ids.map((i) => co[i]).filter(Boolean) });
  }
  if (u.pathname === "/youtube/v3/videos" && req.method === "PUT") {
    kichban.cap_nhat = JSON.parse(body.toString());
    return tra(res, 200, { id: kichban.cap_nhat.id, snippet: kichban.cap_nhat.snippet, status: kichban.cap_nhat.status });
  }
  if (u.pathname === "/youtube/v3/videos" && req.method === "DELETE") {
    if (kichban.xoa_loi) return tra(res, 403, { error: { message: "forbidden", errors: [{ reason: "forbidden" }] } });
    kichban.da_xoa = u.searchParams.get("id"); return tra(res, 204, null);
  }

  if (u.pathname === "/upload/youtube/v3/videos" && req.method === "POST") {
    if (kichban.quota) return tra(res, 403, { error: { message: "quota", errors: [{ reason: "quotaExceeded" }] } });
    kichban.meta = JSON.parse(body.toString());
    return tra(res, 200, null, { Location: "https://www.googleapis.com/upload/session/1" });
  }
  if (u.pathname === "/upload/session/1" && req.method === "PUT") {
    const cr = req.headers["content-range"] || "";
    if (cr.startsWith("bytes */")) {                      // hỏi tiến độ
      kichban.hoi_tien_do = (kichban.hoi_tien_do || 0) + 1;
      return tra(res, 308, null, { Range: `bytes=0-${kichban.da_nhan - 1}` });
    }
    if (kichban.rot_lan_dau && !kichban.da_rot) {         // nhận một nửa rồi báo lỗi 503
      kichban.da_rot = true; kichban.da_nhan = Math.floor(body.length / 2);
      return tra(res, 503, { error: { message: "backend error" } });
    }
    kichban.nhan = (kichban.da_nhan || 0) + body.length;
    kichban.content_range = cr;
    return tra(res, 200, { id: "VID123", status: { uploadStatus: "uploaded", privacyStatus: kichban.ep_private ? "private" : kichban.meta.status.privacyStatus } });
  }
  if (u.pathname === "/upload/youtube/v3/captions") {
    if (kichban.phu_de_loi) return tra(res, 403, { error: { message: "no", errors: [{ reason: "forbidden" }] } });
    kichban.phu_de_body = body.toString();
    return tra(res, 200, { id: "CAP1" });
  }
  if (u.pathname === "/upload/youtube/v3/thumbnails/set") { kichban.bia = body.length; return tra(res, 200, {}); }
  tra(res, 404, { error: { message: `giả: không có ${u.pathname}` } });
});
await new Promise((ok) => may.listen(0, "127.0.0.1", ok));
const CONG = may.address().port;

const thatFetch = globalThis.fetch;
globalThis.fetch = (input, init) => {
  const u = new URL(typeof input === "string" ? input : input.url ?? String(input));
  if (u.hostname === "oauth2.googleapis.com") { u.pathname = u.pathname.replace(/^\/(token|revoke)$/, "/$1"); }
  if (/(^|\.)googleapis\.com$|^accounts\.google\.com$/.test(u.hostname)) { u.protocol = "http:"; u.host = `127.0.0.1:${CONG}`; }
  return thatFetch(u, init);
};

// ---- chạy ----
const YT = await import(pathToFileURL(path.join(TMP, "core", "lib", "youtube.mjs")).href);
let sai = 0, dem = 0;
const ok = (ten, dieu_kien, them = "") => { dem++; if (!dieu_kien) sai++; console.log(`  ${dieu_kien ? "✓" : "✗"} ${ten}${!dieu_kien && them ? `\n      ${them}` : ""}`); };
const nem = async (f) => { try { await f(); return null; } catch (e) { return e.message; } };
const reset = (k = {}) => { log.length = 0; kichban = k; };
const mp4 = path.join(KG, "assets", "inbox", "2026-10-10_1200_thu.mp4");
fs.writeFileSync(mp4, video);
const srt = mp4.replace(/\.mp4$/, ".srt");
const SRT = "1\n00:00:00,000 --> 00:00:02,000\nXin chào\n";
const CAP = "Tập thử: nói về giấc ngủ\n\n0:00 Mở đầu\n0:30 Chuyện chính\n1:00 Kết\n\nNội dung do AI tạo.";

console.log("CẤU HÌNH & VALIDATE");
ok("chưa có client -> co_client=false", YT.cauHinh().co_client === false);
ok("client id sai dạng bị từ chối", /Client ID có dạng/.test(await nem(() => YT.luuClient({ client_id: "abc", client_secret: "x".repeat(20) })) || ""));
YT.luuClient({ client_id: "123-abc.apps.googleusercontent.com", client_secret: "GOCSPX-secret-secret" });
ok("lưu client vào .env của không gian", /YT_CLIENT_ID=123-abc/.test(docEnv()) && YT.cauHinh().co_client);
ok("secret không lộ ra cauHinh()", !JSON.stringify(YT.cauHinh()).includes("GOCSPX"));
ok("chưa kết nối thì publish báo rõ", /chưa kết nối kênh/.test(await nem(() => YT.publish({ video_path: mp4, caption: CAP })) || ""));

const t = YT.tachCaption("# Tiêu đề\n\n\nMô tả dòng 1\ndòng 2\n");
ok("tachCaption: dòng đầu là tiêu đề, bỏ dấu #", t.tieu_de === "Tiêu đề" && t.mo_ta === "Mô tả dòng 1\ndòng 2");
const tuongLai = new Date(Date.now() + 3600e3).toISOString();
ok("kiemTra: tiêu đề >100 ký tự", YT.kiemTra({ tieu_de: "a".repeat(101), mo_ta: "", che_do: "private" }).loi.length === 1);
ok("kiemTra: ký tự < >", YT.kiemTra({ tieu_de: "a<b", mo_ta: "x>y", che_do: "private" }).loi.length === 2);
ok("kiemTra: mô tả >5000 byte (tiếng Việt tính theo byte)", YT.kiemTra({ tieu_de: "a", mo_ta: "ệ".repeat(1700), che_do: "private" }).loi.length === 1);
ok("kiemTra: publish_at quá khứ", YT.kiemTra({ tieu_de: "a", mo_ta: "", che_do: "private", publish_at: "2020-01-01T00:00:00Z" }).loi.length === 1);
ok("kiemTra: hợp lệ", YT.kiemTra({ tieu_de: "a", mo_ta: "0:00 x", che_do: "unlisted", publish_at: tuongLai }).loi.length === 0);

console.log("\nOAUTH");
reset();
const { url } = YT.taoUrlXacThuc();
const U = new URL(url);
const state = U.searchParams.get("state");
ok("URL có PKCE S256 + offline + consent", U.searchParams.get("code_challenge_method") === "S256"
  && U.searchParams.get("access_type") === "offline" && U.searchParams.get("prompt") === "consent");
ok("xin đủ hai quyền (upload + force-ssl)", /youtube\.upload/.test(U.searchParams.get("scope")) && /force-ssl/.test(U.searchParams.get("scope")));
ok("redirect về cổng dashboard", U.searchParams.get("redirect_uri") === "http://127.0.0.1:8787/oauth/youtube");
ok("state lạ bị từ chối", /không hợp lệ/.test(await nem(() => YT.xuLyCallback({ code: "MA-DUNG", state: "la" })) || ""));
ok("người dùng từ chối quyền -> báo rõ", /từ chối/.test(await nem(() => YT.xuLyCallback({ error: "access_denied" })) || ""));
{
  const e = await nem(() => YT.xuLyCallback({ code: "MA-SAI", state }));   // state đã bị dùng ở dòng trên? không: dùng lần đầu
  ok("code sai -> lỗi từ Google, state bị huỷ (không dùng lại được)", /invalid_grant|Google OAuth/.test(e || ""));
}
{
  const u2 = new URL(YT.taoUrlXacThuc().url);
  reset({ thieu_quyen: true });
  const e = await nem(() => YT.xuLyCallback({ code: "MA-DUNG", state: u2.searchParams.get("state") }));
  ok("thiếu quyền force-ssl -> báo thiếu, KHÔNG lưu token", /thiếu youtube\.force-ssl/.test(e || "") && !/YT_REFRESH_TOKEN=RT/.test(docEnv()));
}
{
  const u3 = new URL(YT.taoUrlXacThuc().url);
  reset();
  const r = await YT.xuLyCallback({ code: "MA-DUNG", state: u3.searchParams.get("state") });
  ok("callback đúng -> lưu refresh token + trả tên kênh", r.da_luu && r.kenh?.ten === "Kênh Thử" && /YT_REFRESH_TOKEN=RT-1/.test(docEnv()), JSON.stringify(r));
  ok(".env vẫn quyền 600 sau khi ghi token", (fs.statSync(ENVF).mode & 0o777) === 0o600, (fs.statSync(ENVF).mode & 0o777).toString(8));
  ok("không còn cần client để biết đã kết nối", YT.cauHinh().ket_noi_san_sang);
}
ok("check() dùng access token từ refresh", (await YT.check()).kenh.id === "UC1" && log.some((l) => l.h.authorization === "Bearer AT-1" || l.h.authorization === "Bearer AT-2"));

console.log("\nĐĂNG");
reset();
{
  const r = await YT.publish({ video_path: mp4, caption: CAP });
  ok("chế độ thử: không gọi upload", r.DRY_RUN === true && !log.some((l) => l.p.startsWith("/upload")));
  ok("chế độ thử: thấy đúng tiêu đề/chế độ/phụ đề", r.du_lieu.tieu_de === "Tập thử: nói về giấc ngủ" && r.du_lieu.che_do === "private" && r.du_lieu.phu_de === null);
}
datEnv("false");
fs.writeFileSync(ENVF, docEnv() + "YT_CLIENT_ID=123-abc.apps.googleusercontent.com\nYT_CLIENT_SECRET=GOCSPX-secret-secret\nYT_REFRESH_TOKEN=RT-1\n");
{
  reset();
  const r = await YT.publish({ video_path: mp4, caption: "Ai cần tài liệu thì inbox mình nha\n\nmô tả" });
  ok("không áp luật caption persona: vẫn đăng, chỉ giới hạn của YouTube", r.da_dang === true, JSON.stringify(r));
}
{
  reset();
  const r = await YT.publish({ video_path: mp4, tieu_de: "a<b", mo_ta: "" });
  ok("nội dung sai bị chặn TRƯỚC khi tốn quota", r.da_dang === false && !log.some((l) => l.p.startsWith("/upload")));
}
{
  reset({ rot_lan_dau: true });
  fs.writeFileSync(srt, SRT);
  const r = await YT.publish({ video_path: mp4, caption: CAP });
  ok("upload thành công sau khi rớt giữa chừng", r.da_dang === true && r.video_id === "VID123", JSON.stringify(r));
  ok("đã hỏi tiến độ rồi gửi tiếp đúng offset", kichban.hoi_tien_do === 1 && kichban.nhan === video.length
    && /^bytes \d+-299999\/300000$/.test(kichban.content_range), `${kichban.nhan} ${kichban.content_range}`);
  ok("metadata: private + không phải nội dung trẻ em + nhãn AI", kichban.meta.status.privacyStatus === "private"
    && kichban.meta.status.selfDeclaredMadeForKids === false && kichban.meta.status.containsSyntheticMedia === true);
  ok("tiêu đề/mô tả tách đúng từ caption", kichban.meta.snippet.title === "Tập thử: nói về giấc ngủ" && /^0:00 Mở đầu/.test(kichban.meta.snippet.description));
  ok("phụ đề gắn tự động từ .srt cạnh video", r.phu_de?.ok && kichban.phu_de_body.includes("Xin chào") && kichban.phu_de_body.includes("multipart") === false);
  ok("link youtu.be + studio", r.link === "https://youtu.be/VID123" && /studio\.youtube\.com\/video\/VID123/.test(r.studio));
}
{
  // Ảnh bìa ClipNest gửi sang nằm cạnh video với đuôi .bia (không phải .jpg để inbox không coi là bài ảnh)
  reset();
  const bia = mp4.replace(/\.[^.]+$/, ".bia");
  fs.writeFileSync(bia, Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(64, 1)]));
  const r = await YT.publish({ video_path: mp4, caption: CAP });
  ok("ảnh bìa .bia cạnh video tự đặt khi đăng (nhận diện JPEG bằng byte đầu)", r.anh_bia?.ok === true && kichban.bia > 0, JSON.stringify(r.anh_bia));
  fs.writeFileSync(bia, Buffer.from("khong phai anh"));
  const e = await nem(() => YT.publish({ video_path: mp4, caption: CAP }));
  ok("file .bia không phải JPEG/PNG bị từ chối trước khi tốn quota", /jpg hoặc png/.test(String(e?.message || e)), String(e?.message || e));
  fs.rmSync(bia, { force: true });
}
{
  reset({ phu_de_loi: true });
  const r = await YT.publish({ video_path: mp4, caption: CAP, che_do: "unlisted" });
  ok("phụ đề lỗi KHÔNG làm hỏng lần đăng", r.da_dang === true && r.phu_de.ok === false && r.canh_bao.some((c) => /Phụ đề/.test(c)), JSON.stringify(r));
}
{
  reset({ ep_private: true });
  const r = await YT.publish({ video_path: mp4, caption: CAP, che_do: "public" });
  ok("YouTube ép private -> cảnh báo (kiểm định API)", r.che_do_that === "private" && r.canh_bao.some((c) => /kiểm định/.test(c)), JSON.stringify(r.canh_bao));
}
{
  reset();
  const r = await YT.publish({ video_path: mp4, caption: CAP, che_do: "public", publish_at: tuongLai, nhan_ai: false });
  ok("hẹn giờ -> ép private + gửi publishAt + tắt nhãn AI khi yêu cầu", kichban.meta.status.privacyStatus === "private"
    && kichban.meta.status.publishAt === new Date(tuongLai).toISOString() && kichban.meta.status.containsSyntheticMedia === false
    && r.canh_bao.some((c) => /tự đặt private/.test(c)));
}
{
  reset({ quota: true });
  const e = await nem(() => YT.publish({ video_path: mp4, caption: CAP }));
  ok("hết quota -> thông báo tiếng Việt, không treo", /quotaExceeded.*Hết hạn mức/.test(e || ""), e);
}
{
  reset();
  const e = await nem(() => YT.publish({ video_path: path.join(KG, "x.avi"), caption: CAP }));
  ok("video không tồn tại bị báo", /Không thấy video/.test(e || ""));
}

console.log("\nQUẢN LÝ VIDEO ĐÃ ĐĂNG");
{
  reset();
  const r = await YT.listVideos({ limit: 10 });
  ok("liệt kê: đúng 2 video, đủ trường", r.video.length === 2 && r.video[0].id === "V1" && r.video[0].luot_xem === 42
    && r.video[0].che_do === "public" && r.video[1].hen_gio === "2026-12-01T10:00:00Z" && r.video[0].link === "https://youtu.be/V1", JSON.stringify(r).slice(0, 200));
  ok("liệt kê: dùng playlist uploads của kênh", log.some((l) => l.p === "/youtube/v3/playlistItems" && l.q.playlistId === "UU1"));
}
{
  reset();
  const r = await YT.capNhatVideo({ video_id: "V1", tieu_de: "Tiêu đề mới" });
  const b = kichban.cap_nhat;
  ok("sửa tiêu đề: giữ nguyên mô tả, categoryId, tags, quyền xem", r.da_sua === true && b.snippet.title === "Tiêu đề mới"
    && b.snippet.description === "mô tả một" && b.snippet.categoryId === "22" && b.snippet.tags[0] === "a" && b.status.privacyStatus === "public" && !b.status.publishAt, JSON.stringify(b));
}
{
  reset();
  await YT.capNhatVideo({ video_id: "V2", mo_ta: "mô tả mới" });
  ok("video đang hẹn giờ: sửa mô tả vẫn giữ private + giờ hẹn", kichban.cap_nhat.status.privacyStatus === "private"
    && kichban.cap_nhat.status.publishAt === "2026-12-01T10:00:00.000Z" && kichban.cap_nhat.snippet.title === "Video hai");
}
{
  reset();
  await YT.capNhatVideo({ video_id: "V1", che_do: "public", publish_at: tuongLai });
  ok("đặt giờ hẹn: ép private + gửi publishAt", kichban.cap_nhat.status.privacyStatus === "private" && kichban.cap_nhat.status.publishAt === new Date(tuongLai).toISOString());
}
{
  reset();
  await YT.capNhatVideo({ video_id: "V2", publish_at: "", che_do: "unlisted" });
  ok("gỡ giờ hẹn: không còn publishAt, đổi được quyền xem", kichban.cap_nhat.status.privacyStatus === "unlisted" && !kichban.cap_nhat.status.publishAt);
}
{
  reset();
  const r = await YT.capNhatVideo({ video_id: "V1", tieu_de: "a".repeat(101) });
  ok("tiêu đề >100 ký tự bị chặn TRƯỚC khi gọi update", r.da_sua === false && !kichban.cap_nhat);
}
{
  reset();
  const r = await YT.xoaVideo({ video_id: "V1" });
  ok("xoá không có confirm thì không xoá", r.da_xoa === false && !kichban.da_xoa);
  const r2 = await YT.xoaVideo({ video_id: "V1", confirm: true });
  ok("xoá có confirm: gọi DELETE đúng id", r2.da_xoa === true && kichban.da_xoa === "V1");
}
datEnv("true");
fs.writeFileSync(ENVF, docEnv() + "YT_CLIENT_ID=123-abc.apps.googleusercontent.com\nYT_CLIENT_SECRET=GOCSPX-secret-secret\nYT_REFRESH_TOKEN=RT-1\n");
{
  reset();
  const l = await YT.listVideos();
  const u = await YT.capNhatVideo({ video_id: "V1", tieu_de: "Thử" });
  const x = await YT.xoaVideo({ video_id: "V1", confirm: true });
  ok("chế độ thử: vẫn đọc danh sách, nhưng sửa và xoá không gọi nền tảng",
    l.video.length === 2 && u.DRY_RUN === true && x.DRY_RUN === true && !kichban.cap_nhat && !kichban.da_xoa, JSON.stringify({ u, x }).slice(0, 160));
}
datEnv("false");
fs.writeFileSync(ENVF, docEnv() + "YT_CLIENT_ID=123-abc.apps.googleusercontent.com\nYT_CLIENT_SECRET=GOCSPX-secret-secret\nYT_REFRESH_TOKEN=RT-1\n");

console.log("\nSẴN SÀNG ĐĂNG");
{
  reset();
  const r = await YT.kiemTraSanSang();
  ok("đủ điều kiện: sẵn sàng, thấy tên kênh", r.san_sang === true && r.kenh.ten === "Kênh Thử" && r.buoc.every((b) => b.ok), JSON.stringify(r.buoc.map((b) => [b.ma, b.ok])));
}
{
  reset({ thieu_quyen_info: true });
  const r = await YT.kiemTraSanSang();
  const q = r.buoc.find((b) => b.ma === "quyen");
  ok("thiếu quyền: báo đúng quyền thiếu, có hướng dẫn, dừng trước bước kênh", r.san_sang === false && q && !q.ok && /force-ssl/.test(q.thong_diep) && q.huong_dan && !r.buoc.some((b) => b.ma === "kenh"));
}
{
  reset({ api_tat: true });
  const r = await YT.kiemTraSanSang();
  const k = r.buoc.find((b) => b.ma === "kenh");
  ok("API chưa bật: nói rõ cách bật YouTube Data API v3", r.san_sang === false && k && !k.ok && /Enable|bật/i.test(k.huong_dan) && /YouTube Data API v3/.test(k.thong_diep));
}
{
  reset({ kenh_chua_xac_minh: true });
  const r = await YT.kiemTraSanSang();
  ok("kênh chưa xác minh: cảnh báo video dài, vẫn sẵn sàng cho video ngắn", r.san_sang === true && r.buoc.some((b) => b.ma === "video_dai" && !b.ok));
}
{
  const cu = docEnv();
  fs.writeFileSync(ENVF, cu.replace("YT_REFRESH_TOKEN=RT-1", "YT_REFRESH_TOKEN=RT-het-han"));
  reset();
  const r = await YT.kiemTraSanSang();
  const t = r.buoc.find((b) => b.ma === "token");
  ok("refresh token hết hạn: nhắc chế độ Testing 7 ngày", r.san_sang === false && t && !t.ok && /7 ngày/.test(t.thong_diep + t.huong_dan));
  fs.writeFileSync(ENVF, cu);
}

console.log("\nPHÉP THỬ ĐĂNG THẬT");
{
  reset();
  const r = await YT.thuDangThat();
  ok("đăng thật: upload được, quyền xem đúng, đã xoá video thử", r.chay && r.upload_ok && r.che_do_yeu_cau === "unlisted" && r.che_do_that === "unlisted"
    && r.bi_khoa_private === false && r.da_xoa === true && kichban.da_xoa === "VID123", JSON.stringify(r));
  ok("video thử được tải ở chế độ unlisted và xoá ngay trong cùng lần chạy", kichban.meta.status.privacyStatus === "unlisted" && /tự xoá/.test(kichban.meta.snippet.title));
}
{
  reset({ ep_private: true });
  const r = await YT.thuDangThat();
  ok("project chưa audit: phát hiện bị ép private + giải thích + vẫn xoá video thử", r.upload_ok && r.bi_khoa_private === true && r.da_xoa === true && /audit/i.test(r.ket_luan), r.ket_luan);
}
{
  reset({ quota: true });
  const r = await YT.thuDangThat();
  ok("hết quota: upload_ok=false, không gọi xoá", r.upload_ok === false && /quotaExceeded|Hết hạn mức/.test(r.loi) && !kichban.da_xoa);
}
{
  reset({ xoa_loi: true });
  const r = await YT.thuDangThat();
  ok("xoá lỗi: báo rõ video thử còn trên kênh + link xoá tay", r.upload_ok && r.da_xoa === false && /xoá tay/.test(r.ket_luan) && /studio\.youtube\.com/.test(r.studio || ""));
}
datEnv("true");
fs.writeFileSync(ENVF, docEnv() + "YT_CLIENT_ID=123-abc.apps.googleusercontent.com\nYT_CLIENT_SECRET=GOCSPX-secret-secret\nYT_REFRESH_TOKEN=RT-1\n");
{
  reset();
  const r = await YT.thuDangThat();
  ok("chế độ thử: không chạy, không tải gì lên", r.chay === false && !log.some((l) => l.p.startsWith("/upload")));
}
datEnv("false");
fs.writeFileSync(ENVF, docEnv() + "YT_CLIENT_ID=123-abc.apps.googleusercontent.com\nYT_CLIENT_SECRET=GOCSPX-secret-secret\nYT_REFRESH_TOKEN=RT-1\n");

console.log("\nNGẮT KẾT NỐI");
await YT.ngatKetNoi();
ok("xoá refresh token cục bộ", !YT.cauHinh().co_refresh_token && !/YT_REFRESH_TOKEN=RT-1/.test(docEnv()));

may.close(); fs.rmSync(TMP, { recursive: true, force: true });
console.log(`\n${sai ? `❌ ${sai}/${dem} sai` : `✅ ${dem}/${dem} đúng`}`);
process.exit(sai ? 1 : 0);
