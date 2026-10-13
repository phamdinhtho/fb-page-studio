#!/usr/bin/env node
// Chạy: node core/test-clipnest.mjs
// Kiểm đường ClipNest -> Studio mà KHÔNG chạm khong-gian thật:
//   chép core/lib sang thư mục tạm, dựng không gian giả bên cạnh.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import assert from "node:assert/strict";
import { fileURLToPath, pathToFileURL } from "node:url";

const CORE = path.dirname(fileURLToPath(import.meta.url));
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), "clipnest-test-"));
fs.cpSync(path.join(CORE, "lib"), path.join(TMP, "core", "lib"), { recursive: true });
const KG = path.join(TMP, "khong-gian");
fs.mkdirSync(path.join(KG, "tu-quay", "assets", "inbox"), { recursive: true });
fs.writeFileSync(path.join(KG, "tu-quay", "page.json"), JSON.stringify({ ten: "Tự quay" }));
fs.writeFileSync(path.join(KG, "_current.json"), JSON.stringify({ current: "tu-quay" }));

const C = await import(pathToFileURL(path.join(TMP, "core", "lib", "core.mjs")));
const P = await import(pathToFileURL(path.join(TMP, "core", "lib", "pipeline.mjs")));
const A = await import(pathToFileURL(path.join(TMP, "core", "lib", "actions.mjs")));

// mp4 giả chỉ đủ atom mvhd + tkhd để docMp4 đọc ra thời lượng và kích thước
function mp4(W, H, giay = 10) {
  const b = Buffer.alloc(400, 1);
  b.write("mvhd", 10); b[14] = 0; b.writeUInt32BE(1000, 26); b.writeUInt32BE(giay * 1000, 30);
  b.write("tkhd", 100); b[104] = 0; b.writeUInt32BE(W * 65536, 180); b.writeUInt32BE(H * 65536, 184);
  return b;
}
const buoc = (a, ma) => a.buoc.find((x) => x.ma === ma);
const inbox = () => fs.readdirSync(path.join(KG, "reup-vn", "assets", "inbox"));
const gui = (o) => C.chayTrongKhongGian("reup-vn", () => P.nhanTuClipNest({
  ten_goc: "video.mp4", bytes: mp4(1080, 1920), ma: "kho-0001", nguon_url: "https://v.douyin.com/abc",
  nguon_nen_tang: "Douyin", nguon_kenh: "kênh A", tieu_de: "Quán cà phê ven sông", mo_ta: "mô tả\n\ndài", quy_trinh: "QT1",
  dich: "facebook,youtube", ...o,
}));
let n = 0;
const test = async (ten, fn) => { try { await fn(); n++; console.log("  ✓", ten); } catch (e) { console.error("  ✕", ten, "\n   ", e.message); process.exitCode = 1; } };

try {
  console.log("ClipNest -> Studio");

  await test("tạo nơi đăng nhận ClipNest: page.json có che_do, thư mục và .env riêng quyền 600", () => {
    C.taoKhongGian("reup-vn", { ten: "Reup VN", che_do: "reup" });
    assert.equal(C.docPage("reup-vn").che_do, "reup");
    assert.ok(fs.existsSync(path.join(KG, "reup-vn", "assets", "inbox")));
    assert.equal(fs.statSync(path.join(KG, "reup-vn", ".env")).mode & 0o777, 0o600);
    assert.ok(!fs.existsSync(path.join(KG, "reup-vn", "00-RULES.md")), "không còn bộ luật persona");
    assert.equal(C.docPage("tu-quay").che_do, null);
  });

  await test("ghiPage không làm rơi che_do khi chỉ đổi tên", () => {
    C.ghiPage("reup-vn", { ten: "Reup Việt" });
    assert.equal(C.docPage("reup-vn").che_do, "reup");
  });

  await test("che_do lạ bị từ chối trước khi tạo thư mục", () => {
    assert.throws(() => C.taoKhongGian("khac", { che_do: "xyz" }), /che_do/);
    assert.ok(!fs.existsSync(path.join(KG, "khac")));
  });

  await test("từ chối gửi vào page chưa bật reup", () => {
    assert.throws(() => C.chayTrongKhongGian("tu-quay", () => P.nhanTuClipNest({ ten_goc: "a.mp4", bytes: mp4(1080, 1920), ma: "kho-0001" })), /chế độ reup/);
  });

  await test("slug lạ bị chặn (không thoát khỏi khong-gian/)", () => {
    assert.throws(() => C.chayTrongKhongGian("../etc", () => 1), /Không có không gian/);
  });

  await test("nhận file: vào đúng page, con trỏ _current.json không đổi", () => {
    const r = gui();
    assert.equal(r.da_nhan_truoc, false);
    assert.equal(r.trang_thai, "cho_xu_ly");
    assert.equal(inbox().filter((f) => f.endsWith(".mp4")).length, 1);
    assert.equal(JSON.parse(fs.readFileSync(path.join(KG, "_current.json"))).current, "tu-quay");
    assert.equal(fs.readdirSync(path.join(KG, "tu-quay", "assets", "inbox")).length, 0);
  });

  await test("sidecar có khối NGUỒN CLIPNEST và không còn khối luật 53", () => {
    const txt = fs.readFileSync(path.join(KG, "reup-vn", "assets", "inbox", inbox().find((f) => f.endsWith(".txt"))), "utf8");
    assert.match(txt, /NGUỒN CLIPNEST/);
    assert.match(txt, /Link gốc\s+: https:\/\/v\.douyin\.com\/abc/);
    assert.match(txt, /Mô tả gốc\s+: mô tả dài/);   // xuống dòng bị gộp để khối không vỡ
    assert.doesNotMatch(txt, /NGƯỜI TRONG KHUNG/);
    assert.match(txt, /TRẠNG THÁI: ⛔/);
  });

  await test("gửi lại cùng mã Kho không nhận hai lần", () => {
    const r = gui();
    assert.equal(r.da_nhan_truoc, true);
    assert.equal(inbox().filter((f) => f.endsWith(".mp4")).length, 1);
  });

  // Tìm file theo mã Kho qua sổ, không đoán theo thứ tự thư mục (inbox sẽ có nhiều video)
  const fileCua = (ma) => {
    const so = JSON.parse(fs.readFileSync(path.join(KG, "reup-vn", "posts", "clipnest.json"), "utf8"));
    return path.join(KG, "reup-vn", "assets", "inbox", so[ma].ten_file);
  };
  const file = () => fileCua("kho-0001");
  const phanTich = () => C.chayTrongKhongGian("reup-vn", () => P.analyze(file()));

  await test("phân tích: chờ duyệt, không còn bước luật 53, đủ các đích", () => {
    const a = phanTich();
    assert.equal(buoc(a, "nguon_goc").trang_thai, "can_xac_nhan");
    assert.equal(a.can_duyet, true);
    assert.equal(buoc(a, "nguoi_53"), undefined);
    assert.equal(a.clipnest.ma, "kho-0001");
    assert.equal(a.dich.facebook_reel.ok, true);
    assert.equal(a.dich.facebook_video.ok, true);
    assert.equal(a.dich.youtube.ok, true);
  });

  await test("duyệt đăng lại ghi lời duyệt, không ghi 'do chính mình tạo'", () => {
    C.chayTrongKhongGian("reup-vn", () => P.confirmOwnership(file(), "ok"));
    const txt = fs.readFileSync(file().replace(/\.mp4$/, ".txt"), "utf8");
    assert.match(txt, /duyệt đăng lại/);
    assert.doesNotMatch(txt, /do chính mình tạo/);
    assert.equal(buoc(phanTich(), "nguon_goc").trang_thai, "ok");
  });

  await test("caption từ ClipNest: dòng đầu là tiêu đề, giữ xuống dòng của mô tả", () => {
    const r = C.chayTrongKhongGian("reup-vn", () => P.nhanCaptionClipNest({ ma: "kho-0001", tieu_de: "Quán cà phê ven sông", mo_ta: "Dòng một\n\nDòng hai #cafe" }));
    assert.equal(r.da_luu, true);
    const cap = fs.readFileSync(file().replace(/\.mp4$/, ".caption.md"), "utf8");
    assert.equal(cap, "Quán cà phê ven sông\n\nDòng một\n\nDòng hai #cafe\n");
    const a = phanTich();
    assert.equal(buoc(a, "caption").trang_thai, "ok");
    assert.equal(a.buoc.find((x) => x.ma === "ghi_chu"), undefined, "page reup không có bước nhờ Claude xem clip");
    assert.equal(a.buoc.find((x) => x.ma === "lint"), undefined, "page reup không soi luật persona");
  });

  await test("gửi lại caption không ghi đè bản chủ page đã sửa", () => {
    fs.writeFileSync(file().replace(/\.mp4$/, ".caption.md"), "Tiêu đề tôi sửa\n");
    const r = C.chayTrongKhongGian("reup-vn", () => P.nhanCaptionClipNest({ ma: "kho-0001", tieu_de: "Khác", mo_ta: "x" }));
    assert.equal(r.da_luu, false);
    assert.equal(fs.readFileSync(file().replace(/\.mp4$/, ".caption.md"), "utf8"), "Tiêu đề tôi sửa\n");
  });

  await test("tiêu đề dài hơn 100 ký tự và đích có YouTube thì cảnh báo, không chặn", () => {
    fs.writeFileSync(file().replace(/\.mp4$/, ".caption.md"), "a".repeat(120) + "\n\nmô tả\n");
    assert.equal(buoc(phanTich(), "caption").trang_thai, "canh_bao");
    fs.writeFileSync(file().replace(/\.mp4$/, ".caption.md"), "Tiêu đề ngắn\n\nmô tả\n");
  });

  await test("mô tả quá dài bị cắt dưới 5000 byte của YouTube", () => {
    gui({ ma: "kho-0009", ten_goc: "dai.mp4", tieu_de: "Mô tả dài", nguon_url: "https://v.douyin.com/dai", bytes: mp4(1080, 1920, 12) });
    C.chayTrongKhongGian("reup-vn", () => P.nhanCaptionClipNest({ ma: "kho-0009", tieu_de: "Mô tả dài", mo_ta: "ế".repeat(6000) }));
    const so = JSON.parse(fs.readFileSync(path.join(KG, "reup-vn", "posts", "clipnest.json"), "utf8"));
    const cap = fs.readFileSync(path.join(KG, "reup-vn", "assets", "inbox", so["kho-0009"].ten_file.replace(/\.mp4$/, ".caption.md")), "utf8");
    assert.ok(Buffer.byteLength(cap, "utf8") < 5000, `caption ${Buffer.byteLength(cap, "utf8")} byte`);
  });

  await test("phụ đề .srt nằm cạnh video", () => {
    C.chayTrongKhongGian("reup-vn", () => P.nhanPhuDeClipNest({ ma: "kho-0001", srt: "1\n00:00:00,000 --> 00:00:01,000\nxin chào\n" }));
    assert.ok(fs.existsSync(file().replace(/\.mp4$/, ".srt")));
  });

  await test("ảnh bìa tiếng Việt nằm cạnh video (.bia), chỉ nhận JPEG/PNG tối đa 2MB, không thành bài ảnh riêng", () => {
    const jpg = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(100)]);
    const r = C.chayTrongKhongGian("reup-vn", () => P.nhanAnhBiaClipNest({ ma: "kho-0001", bytes: jpg }));
    assert.equal(r.dinh_dang, "jpeg");
    assert.ok(fs.existsSync(file().replace(/\.mp4$/, ".bia")));
    const loi = (bytes, ma = "kho-0001") => () => C.chayTrongKhongGian("reup-vn", () => P.nhanAnhBiaClipNest({ ma, bytes }));
    assert.throws(loi(Buffer.from("khong phai anh")), /JPEG hoặc PNG/);
    assert.throws(loi(Buffer.alloc(2 * 1048576 + 1, 0xff)), /vượt 2MB/);
    assert.throws(loi(jpg, "khong-co-ma"), /Chưa nhận video/);
    const ds = C.chayTrongKhongGian("reup-vn", () => P.listPipeline());
    assert.ok(!JSON.stringify(ds).includes('.bia"'), "ảnh bìa không được hiện như một mục trong hàng chờ");
  });

  await test("video ngang: Reels bị loại nhưng YouTube vẫn đăng được, không chặn cả file", () => {
    gui({ ma: "kho-0002", nguon_url: "https://v.douyin.com/ngang", bytes: mp4(1920, 1080), ten_goc: "ngang.mp4", dich: "youtube" });
    const f = fileCua("kho-0002");
    const a = C.chayTrongKhongGian("reup-vn", () => P.analyze(f));
    assert.equal(buoc(a, "ky_thuat").trang_thai, "canh_bao");
    assert.equal(a.dich.facebook_reel.ok, false);
    assert.equal(a.dich.youtube.ok, true);
  });

  await test("đăng Facebook trước: file ở lại inbox chờ YouTube, sổ ghi đã đăng Facebook", () => {
    const r = C.chayTrongKhongGian("reup-vn", () => P.afterPublish({ absPath: file(), link: "https://fb.com/reel/1", loai: "REEL", video_id: "1", quan: "cafe" }));
    assert.deepEqual(r.con_cho, ["youtube"]);
    assert.ok(fs.existsSync(file()), "file phải còn ở inbox");
    const t = C.chayTrongKhongGian("reup-vn", () => P.trangThaiClipNest("kho-0001"));
    assert.equal(t.trang_thai, "dang_do");
    assert.equal(t.dang.facebook.link, "https://fb.com/reel/1");
  });

  await test("đăng dở dang: không bị báo 'trùng' chính mình ở bước trùng lặp", () => {
    assert.equal(buoc(phanTich(), "trung_lap").trang_thai, "ok");
  });

  await test("đăng YouTube sau: chuyển file sang used/, hai bài lưu hai id khác nhau", () => {
    const f = file();
    const r = C.chayTrongKhongGian("reup-vn", () => P.afterPublish({ absPath: f, link: "https://youtu.be/xyz", loai: "YOUTUBE", video_id: "xyz", quan: "cafe" }));
    assert.deepEqual(r.con_cho, []);
    assert.ok(!fs.existsSync(f));
    const used = fs.readdirSync(path.join(KG, "reup-vn", "assets", "used"));
    assert.ok(used.some((x) => x.endsWith(".mp4")) && used.some((x) => x.endsWith(".srt")));
    const luu = fs.readdirSync(path.join(KG, "reup-vn", "posts", "luu", String(new Date().getFullYear())));
    assert.equal(luu.length, 2);
    assert.equal(C.chayTrongKhongGian("reup-vn", () => P.trangThaiClipNest("kho-0001")).trang_thai, "da_dang");
  });

  await test("cùng link gốc với video đã đăng thì bị chặn", () => {
    gui({ ma: "kho-0003", ten_goc: "lai.mp4", tieu_de: "Bản tải lần hai", bytes: mp4(1080, 1920, 11) });
    const f = fileCua("kho-0003");
    const a = C.chayTrongKhongGian("reup-vn", () => P.analyze(f));
    assert.equal(buoc(a, "trung_lap").trang_thai, "loi");
    assert.match(buoc(a, "trung_lap").thong_diep, /kho-0001/);
  });

  await test("sổ tổng hợp trả đủ mục, mã lạ là chua_nhan", () => {
    const ds = C.chayTrongKhongGian("reup-vn", () => P.trangThaiClipNest());
    assert.deepEqual(ds.muc.map((m) => m.ma).sort(), ["kho-0001", "kho-0002", "kho-0003", "kho-0009"].concat([]).sort());
    assert.equal(C.chayTrongKhongGian("reup-vn", () => P.trangThaiClipNest("khong-co")).trang_thai, "chua_nhan");
  });

  await test("luật caption persona không chặn đăng ở bất kỳ nơi đăng nào", async () => {
    const env = "FB_PAGE_ID=1\nFB_PAGE_ACCESS_TOKEN=thu\nFB_DRY_RUN=true\n";
    fs.writeFileSync(path.join(KG, "reup-vn", ".env"), env);
    fs.writeFileSync(path.join(KG, "tu-quay", ".env"), env);
    const cau = "Uống tới bến đi mọi người, không say không về";   // vi phạm H46 của page bar
    for (const kg of ["reup-vn", "tu-quay"]) {
      const r = await C.chayTrongKhongGian(kg, () => A.publishText({ message: cau }));
      assert.equal(r.DRY_RUN, true, `${kg} phải qua: ` + JSON.stringify(r).slice(0, 120));
    }
  });

  await test("file tự thêm: không cần duyệt, không có luật 53", () => {
    const r = C.chayTrongKhongGian("tu-quay", () => P.nhanUpload({ ten_goc: "clip.mp4", bytes: mp4(1080, 1920), boi_canh: "clip của tôi", nguon: "", dich: "inbox" }));
    const a = C.chayTrongKhongGian("tu-quay", () => P.analyze(r.duong_dan));
    assert.equal(a.clipnest, null);
    assert.equal(a.can_duyet, false);
    assert.equal(buoc(a, "nguoi_53"), undefined);
    assert.equal(buoc(a, "nguon_goc").trang_thai, "ok");
  });

  await test("xong:false giữ file ở inbox, xong:true chuyển sang used/ dù ClipNest muốn nhiều nơi hơn", () => {
    gui({ ma: "kho-0010", ten_goc: "hai.mp4", tieu_de: "Hai nơi", nguon_url: "https://v.douyin.com/hai", bytes: mp4(1080, 1920, 13), dich: "facebook,youtube" });
    const f = fileCua("kho-0010");
    const r1 = C.chayTrongKhongGian("reup-vn", () => P.afterPublish({ absPath: f, link: "https://fb.com/reel/10", loai: "REEL", video_id: "10", xong: false }));
    assert.ok(r1.con_cho.length > 0 && fs.existsSync(f), "xong:false phải giữ file");
    const r2 = C.chayTrongKhongGian("reup-vn", () => P.afterPublish({ absPath: f, link: "https://youtu.be/10", loai: "YOUTUBE", video_id: "10", xong: true }));
    assert.deepEqual(r2.con_cho, []);
    assert.ok(!fs.existsSync(f), "xong:true phải chuyển file");
    assert.equal(C.chayTrongKhongGian("reup-vn", () => P.trangThaiClipNest("kho-0010")).trang_thai, "da_dang");
  });

  await test("chọn chỉ một nơi đăng tại chỗ (xong:true) thì coi như đã đăng đủ, ClipNest không còn thấy dở dang", () => {
    gui({ ma: "kho-0011", ten_goc: "mot.mp4", tieu_de: "Một nơi", nguon_url: "https://v.douyin.com/mot", bytes: mp4(1080, 1920, 14), dich: "facebook,youtube" });
    const f = fileCua("kho-0011");
    C.chayTrongKhongGian("reup-vn", () => P.afterPublish({ absPath: f, link: "https://fb.com/reel/11", loai: "REEL", video_id: "11", xong: true }));
    const t = C.chayTrongKhongGian("reup-vn", () => P.trangThaiClipNest("kho-0011"));
    assert.equal(t.trang_thai, "da_dang");
    assert.deepEqual(Object.keys(t.dang), ["facebook"]);
  });

  // ---- quản lý bài Facebook đã đăng: Graph API giả ----
  const goiGraph = [];
  const thatFetch = globalThis.fetch;
  globalThis.fetch = async (input, init = {}) => {
    const u = new URL(typeof input === "string" ? input : input.url ?? String(input));
    if (u.hostname !== "graph.facebook.com") return thatFetch(input, init);
    const m = init.method || "GET";
    goiGraph.push({ m, p: u.pathname.replace(/^\/v[\d.]+/, ""), q: Object.fromEntries(u.searchParams) });
    const tra = (o, code = 200) => new Response(JSON.stringify(o), { status: code, headers: { "Content-Type": "application/json" } });
    const p = u.pathname.replace(/^\/v[\d.]+/, "");
    if (p === "/me/accounts") return tra({ data: [] });
    if (p.endsWith("/published_posts")) return tra({ data: [
      { id: "1_10", message: "Bài một", created_time: "2026-10-01T00:00:00+0000", permalink_url: "https://fb.com/1_10", attachments: { data: [{ media_type: "video" }] }, likes: { summary: { total_count: 3 } }, comments: { summary: { total_count: 1 } }, shares: { count: 0 } },
    ] });
    if (p.endsWith("/scheduled_posts")) return tra({ data: [{ id: "1_20", message: "Hẹn giờ", scheduled_publish_time: 1790000000, created_time: "2026-10-02T00:00:00+0000" }] });
    if (m === "POST" && p === "/1_10") return tra({ success: true });
    if (m === "DELETE" && p === "/1_10") return tra({ success: true });
    return tra({ error: { message: "giả: không có " + p } }, 404);
  };
  try {
    await test("liệt kê bài đã đăng trên Facebook: caption, loại, link, số tương tác", async () => {
      const r = await C.chayTrongKhongGian("reup-vn", () => A.listPosts(5));
      assert.equal(r.bai_viet.length, 1);
      assert.deepEqual([r.bai_viet[0].id, r.bai_viet[0].caption, r.bai_viet[0].loai, r.bai_viet[0].link, r.bai_viet[0].like], ["1_10", "Bài một", "video", "https://fb.com/1_10", 3]);
    });
    await test("liệt kê bài đã hẹn giờ: đổi mốc unix sang ISO", async () => {
      const r = await C.chayTrongKhongGian("reup-vn", () => A.listScheduled());
      assert.equal(r.bai_hen_gio[0].id, "1_20");
      assert.equal(r.bai_hen_gio[0].hen_luc, new Date(1790000000 * 1000).toISOString());
    });
    await test("chế độ thử: sửa caption và xoá bài không gọi Facebook", async () => {
      goiGraph.length = 0;
      const e = await C.chayTrongKhongGian("reup-vn", () => A.editCaption({ post_id: "1_10", message: "Caption mới" }));
      const d = await C.chayTrongKhongGian("reup-vn", () => A.deletePost({ post_id: "1_10", confirm: true }));
      assert.equal(e.DRY_RUN, true);
      assert.equal(d.DRY_RUN, true);
      assert.ok(!goiGraph.some((g) => g.m === "POST" || g.m === "DELETE"), JSON.stringify(goiGraph));
    });
    fs.writeFileSync(path.join(KG, "reup-vn", ".env"), "FB_PAGE_ID=1\nFB_PAGE_ACCESS_TOKEN=thu\nFB_DRY_RUN=false\n");
    await test("đăng thật: sửa caption gọi POST đúng bài; xoá cần confirm", async () => {
      goiGraph.length = 0;
      const e = await C.chayTrongKhongGian("reup-vn", () => A.editCaption({ post_id: "1_10", message: "Caption mới" }));
      assert.equal(e.da_sua, true);
      assert.ok(goiGraph.some((g) => g.m === "POST" && g.p === "/1_10"));
      const chua = await C.chayTrongKhongGian("reup-vn", () => A.deletePost({ post_id: "1_10" }));
      assert.equal(chua.da_xoa, false);
      assert.ok(!goiGraph.some((g) => g.m === "DELETE"));
      const roi = await C.chayTrongKhongGian("reup-vn", () => A.deletePost({ post_id: "1_10", confirm: true }));
      assert.equal(roi.da_xoa, true);
      assert.ok(goiGraph.some((g) => g.m === "DELETE" && g.p === "/1_10"));
    });
  } finally { globalThis.fetch = thatFetch; }

  // ---- sổ bài đã đăng đi theo thao tác sửa / xoá ----
  await test("sổ bài đã đăng: sửa caption và xoá theo id nền tảng", async () => {
    const AR = await import(pathToFileURL(path.join(TMP, "core", "lib", "archive.mjs")));
    C.chayTrongKhongGian("reup-vn", () => AR.luuBai({ ngay: "2026-10-05T00:00:00.000Z", id: "2026-10-05-thu-facebook", loai: "REELS", post_id: "9_99", video_id: "99", link: "https://fb.com/reel/99", caption: "Caption cũ" }));
    const doc = () => C.chayTrongKhongGian("reup-vn", () => AR.docTatCa().find((b) => b.id === "2026-10-05-thu-facebook"));
    assert.equal(doc().caption, "Caption cũ");
    assert.equal(doc().post_id, "9_99", "ID phải giữ dạng chuỗi");
    C.chayTrongKhongGian("reup-vn", () => AR.capNhatTheoId("99", { caption: "Caption mới" }));
    assert.equal(doc().caption, "Caption mới");
    assert.equal(C.chayTrongKhongGian("reup-vn", () => AR.xoaTheoId("9_99")), 1);
    assert.equal(doc(), undefined);
  });

  console.log(`\n${n} test đạt${process.exitCode ? ", CÓ TEST HỎNG" : ""}`);
} finally {
  fs.rmSync(TMP, { recursive: true, force: true });
}
