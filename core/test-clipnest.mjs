#!/usr/bin/env node
// Chạy: node core/test-clipnest.mjs
// Kiểm đường ClipNest -> Studio mà KHÔNG chạm khong-gian thật:
//   chép core/lib + core/mau sang thư mục tạm, dựng không gian giả bên cạnh.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import assert from "node:assert/strict";
import { fileURLToPath, pathToFileURL } from "node:url";

const CORE = path.dirname(fileURLToPath(import.meta.url));
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), "clipnest-test-"));
fs.cpSync(path.join(CORE, "lib"), path.join(TMP, "core", "lib"), { recursive: true });
fs.cpSync(path.join(CORE, "mau"), path.join(TMP, "core", "mau"), { recursive: true });
fs.symlinkSync(path.join(CORE, "node_modules"), path.join(TMP, "core", "node_modules"));
const KG = path.join(TMP, "khong-gian");
fs.mkdirSync(path.join(KG, "tu-quay", "assets", "inbox"), { recursive: true });
fs.writeFileSync(path.join(KG, "tu-quay", "page.json"), JSON.stringify({ ten: "Tự quay" }));
fs.writeFileSync(path.join(KG, "_current.json"), JSON.stringify({ current: "tu-quay" }));

const C = await import(pathToFileURL(path.join(TMP, "core", "lib", "core.mjs")));
const P = await import(pathToFileURL(path.join(TMP, "core", "lib", "pipeline.mjs")));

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
const test = (ten, fn) => { try { fn(); n++; console.log("  ✓", ten); } catch (e) { console.error("  ✕", ten, "\n   ", e.message); process.exitCode = 1; } };

try {
  console.log("ClipNest -> Studio");

  test("tạo không gian reup: page.json có che_do + có 00-RULES.md", () => {
    C.taoKhongGian("reup-vn", { ten: "Reup VN", che_do: "reup" });
    assert.equal(C.docPage("reup-vn").che_do, "reup");
    assert.ok(fs.existsSync(path.join(KG, "reup-vn", "00-RULES.md")));
    assert.equal(C.docPage("tu-quay").che_do, null);
  });

  test("ghiPage không làm rơi che_do khi chỉ đổi tên", () => {
    C.ghiPage("reup-vn", { ten: "Reup Việt" });
    assert.equal(C.docPage("reup-vn").che_do, "reup");
  });

  test("che_do lạ bị từ chối trước khi tạo thư mục", () => {
    assert.throws(() => C.taoKhongGian("khac", { che_do: "xyz" }), /che_do/);
    assert.ok(!fs.existsSync(path.join(KG, "khac")));
  });

  test("từ chối gửi vào page chưa bật reup", () => {
    assert.throws(() => C.chayTrongKhongGian("tu-quay", () => P.nhanTuClipNest({ ten_goc: "a.mp4", bytes: mp4(1080, 1920), ma: "kho-0001" })), /chế độ reup/);
  });

  test("slug lạ bị chặn (không thoát khỏi khong-gian/)", () => {
    assert.throws(() => C.chayTrongKhongGian("../etc", () => 1), /Không có không gian/);
  });

  test("nhận file: vào đúng page, con trỏ _current.json không đổi", () => {
    const r = gui();
    assert.equal(r.da_nhan_truoc, false);
    assert.equal(r.trang_thai, "cho_xu_ly");
    assert.equal(inbox().filter((f) => f.endsWith(".mp4")).length, 1);
    assert.equal(JSON.parse(fs.readFileSync(path.join(KG, "_current.json"))).current, "tu-quay");
    assert.equal(fs.readdirSync(path.join(KG, "tu-quay", "assets", "inbox")).length, 0);
  });

  test("sidecar có khối NGUỒN CLIPNEST và không còn khối luật 53", () => {
    const txt = fs.readFileSync(path.join(KG, "reup-vn", "assets", "inbox", inbox().find((f) => f.endsWith(".txt"))), "utf8");
    assert.match(txt, /NGUỒN CLIPNEST/);
    assert.match(txt, /Link gốc\s+: https:\/\/v\.douyin\.com\/abc/);
    assert.match(txt, /Mô tả gốc\s+: mô tả dài/);   // xuống dòng bị gộp để khối không vỡ
    assert.doesNotMatch(txt, /NGƯỜI TRONG KHUNG/);
    assert.match(txt, /TRẠNG THÁI: ⛔/);
  });

  test("gửi lại cùng mã Kho không nhận hai lần", () => {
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

  test("phân tích: chờ duyệt, luật 53 không áp dụng, đủ cả hai đích", () => {
    const a = phanTich();
    assert.equal(buoc(a, "nguon_goc").trang_thai, "can_xac_nhan");
    assert.equal(buoc(a, "nguoi_53").trang_thai, "ok");
    assert.equal(a.clipnest.ma, "kho-0001");
    assert.equal(a.dich.facebook_reel.ok, true);
    assert.equal(a.dich.youtube.ok, true);
  });

  test("duyệt đăng lại ghi lời duyệt, không ghi 'do chính mình tạo'", () => {
    C.chayTrongKhongGian("reup-vn", () => P.confirmOwnership(file(), "ok"));
    const txt = fs.readFileSync(file().replace(/\.mp4$/, ".txt"), "utf8");
    assert.match(txt, /duyệt đăng lại/);
    assert.doesNotMatch(txt, /do chính mình tạo/);
    assert.equal(buoc(phanTich(), "nguon_goc").trang_thai, "ok");
  });

  test("phụ đề .srt nằm cạnh video", () => {
    C.chayTrongKhongGian("reup-vn", () => P.nhanPhuDeClipNest({ ma: "kho-0001", srt: "1\n00:00:00,000 --> 00:00:01,000\nxin chào\n" }));
    assert.ok(fs.existsSync(file().replace(/\.mp4$/, ".srt")));
  });

  test("video ngang: Reels bị loại nhưng YouTube vẫn đăng được, không chặn cả file", () => {
    gui({ ma: "kho-0002", nguon_url: "https://v.douyin.com/ngang", bytes: mp4(1920, 1080), ten_goc: "ngang.mp4", dich: "youtube" });
    const f = fileCua("kho-0002");
    const a = C.chayTrongKhongGian("reup-vn", () => P.analyze(f));
    assert.equal(buoc(a, "ky_thuat").trang_thai, "canh_bao");
    assert.equal(a.dich.facebook_reel.ok, false);
    assert.equal(a.dich.youtube.ok, true);
  });

  test("đăng Facebook trước: file ở lại inbox chờ YouTube, sổ ghi đã đăng Facebook", () => {
    const r = C.chayTrongKhongGian("reup-vn", () => P.afterPublish({ absPath: file(), link: "https://fb.com/reel/1", loai: "REEL", video_id: "1", quan: "cafe" }));
    assert.deepEqual(r.con_cho, ["youtube"]);
    assert.ok(fs.existsSync(file()), "file phải còn ở inbox");
    const t = C.chayTrongKhongGian("reup-vn", () => P.trangThaiClipNest("kho-0001"));
    assert.equal(t.trang_thai, "dang_do");
    assert.equal(t.dang.facebook.link, "https://fb.com/reel/1");
  });

  test("đăng dở dang: không bị báo 'trùng' chính mình ở bước trùng lặp", () => {
    assert.equal(buoc(phanTich(), "trung_lap").trang_thai, "ok");
  });

  test("đăng YouTube sau: chuyển file sang used/, hai bài lưu hai id khác nhau", () => {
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

  test("cùng link gốc với video đã đăng thì bị chặn", () => {
    gui({ ma: "kho-0003", ten_goc: "lai.mp4", tieu_de: "Bản tải lần hai", bytes: mp4(1080, 1920, 11) });
    const f = fileCua("kho-0003");
    const a = C.chayTrongKhongGian("reup-vn", () => P.analyze(f));
    assert.equal(buoc(a, "trung_lap").trang_thai, "loi");
    assert.match(buoc(a, "trung_lap").thong_diep, /kho-0001/);
  });

  test("sổ tổng hợp trả đủ mục, mã lạ là chua_nhan", () => {
    const ds = C.chayTrongKhongGian("reup-vn", () => P.trangThaiClipNest());
    assert.deepEqual(ds.muc.map((m) => m.ma).sort(), ["kho-0001", "kho-0002", "kho-0003"]);
    assert.equal(C.chayTrongKhongGian("reup-vn", () => P.trangThaiClipNest("khong-co")).trang_thai, "chua_nhan");
  });

  test("page tự quay giữ nguyên hành vi: luật 53 vẫn chặn khi chưa khai", () => {
    const f = path.join(KG, "tu-quay", "assets", "inbox", "2026-10-11_1200_a.mp4");
    fs.writeFileSync(f, mp4(1080, 1920));
    const a = C.chayTrongKhongGian("tu-quay", () => P.analyze(f));
    assert.equal(buoc(a, "nguoi_53").trang_thai, "can_xac_nhan");
    assert.equal(a.clipnest, null);
  });

  console.log(`\n${n} test đạt${process.exitCode ? ", CÓ TEST HỎNG" : ""}`);
} finally {
  fs.rmSync(TMP, { recursive: true, force: true });
}
