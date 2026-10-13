// Hàng chờ đăng của một nơi đăng: nhận file (từ ClipNest hoặc thêm tay) -> kiểm kỹ thuật -> kiểm nguồn
// -> kiểm trùng lặp -> caption -> duyệt -> đăng -> ghi sổ.
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { execFileSync } from "node:child_process";
import { rootDir, ghiFile, laKhongGianReup } from "./core.mjs";
import { luuBai, tenMediaDaDang } from "./archive.mjs";

// Đường dẫn tính theo KHÔNG GIAN đang chọn -> phải là hàm, không phải hằng
const INBOX = () => path.join(rootDir(), "assets/inbox");
const BANK = () => path.join(rootDir(), "assets/bank");
const USED = () => path.join(rootDir(), "assets/used");
const SO_CLIPNEST = () => path.join(rootDir(), "posts/clipnest.json");

const isVideo = (f) => /\.(mp4|mov|m4v)$/i.test(f);
const isImage = (f) => /\.(jpe?g|png|webp|gif|heic)$/i.test(f);
const isMedia = (f) => isVideo(f) || isImage(f);

// Đọc kích thước + thời lượng TRỰC TIẾP từ file mp4/mov (atom mvhd & tkhd).
// Không phụ thuộc Spotlight — file vừa copy vào là đọc được ngay.
function docMp4(file) {
  let buf;
  try { buf = fs.readFileSync(file); } catch { return {}; }
  const out = {};
  // mvhd -> thời lượng
  const iM = buf.indexOf("mvhd");
  if (iM > 0) {
    const v = buf[iM + 4];
    const ts = v === 1 ? buf.readUInt32BE(iM + 8 + 16) : buf.readUInt32BE(iM + 8 + 8);
    const du = v === 1 ? Number(buf.readBigUInt64BE(iM + 8 + 20)) : buf.readUInt32BE(iM + 8 + 12);
    if (ts > 0) out.giay = +(du / ts).toFixed(1);
  }
  // tkhd -> lấy track có kích thước lớn nhất (track video)
  let i = 0, W = 0, H = 0;
  while ((i = buf.indexOf("tkhd", i)) > 0) {
    const v = buf[i + 4];
    const off = i + 4 + 4 + (v === 1 ? 32 : 20) + 52;
    if (off + 8 <= buf.length) {
      const w = buf.readUInt32BE(off) / 65536, h = buf.readUInt32BE(off + 4) / 65536;
      if (w > W && w < 20000) { W = Math.round(w); H = Math.round(h); }
    }
    i += 4;
  }
  if (W && H) { out.W = W; out.H = H; }
  return out;
}

// Ảnh: sips luôn đọc được, không cần Spotlight
function docAnh(file) {
  try {
    const out = execFileSync("sips", ["-g", "pixelWidth", "-g", "pixelHeight", file], { encoding: "utf8" });
    return { W: +(out.match(/pixelWidth:\s*(\d+)/)?.[1] || 0), H: +(out.match(/pixelHeight:\s*(\d+)/)?.[1] || 0) };
  } catch { return {}; }
}

function mdls(file, keys) {
  try {
    const out = execFileSync("mdls", [...keys.flatMap((k) => ["-name", k]), file], { encoding: "utf8" });
    const o = {};
    for (const line of out.split("\n")) {
      const m = line.match(/^(\w+)\s*=\s*(.*)$/);
      if (m && m[2].trim() !== "(null)") o[m[1]] = m[2].trim();
    }
    // mdls trả mảng nhiều dòng cho WhereFroms và Codecs -> gộp lại
    for (const k of ["kMDItemWhereFroms", "kMDItemCodecs"]) {
      const m = out.match(new RegExp(k + "\\s*=\\s*\\(([\\s\\S]*?)\\n\\)"));
      if (m && m[1].trim() !== "(null)") o[k] = m[1].split("\n").map((x) => x.trim().replace(/^"|",?$/g, "")).filter(Boolean).join(" + ");
    }
    return o;
  } catch { return {}; }
}

const sha = (p) => crypto.createHash("sha256").update(fs.readFileSync(p)).digest("hex").slice(0, 16);
const sidecarTxt = (p) => p.replace(/\.[^.]+$/, ".txt");
const sidecarCap = (p) => p.replace(/\.[^.]+$/, ".caption.md");
const sidecarBia = (p) => p.replace(/\.[^.]+$/, ".bia");   // ảnh bìa ClipNest gửi sang (xem nhanAnhBiaClipNest)

function step(ma, ten, trang_thai, thong_diep, chi_tiet) {
  return { ma, ten, trang_thai, thong_diep, chi_tiet: chi_tiet ?? null };
}

// ---- Sổ ClipNest: mã Kho -> file đã nhận + đã đăng ở đâu --------------------------
// Một file reup có thể đi nhiều nền tảng (Facebook, YouTube). Sổ này là chỗ ClipNest hỏi
// lại "video này tới đâu rồi" mà không phải biết tên file hay đường dẫn trong Studio.
const NEN_TANG_DICH = ["facebook", "youtube"];

function docSoClipNest() {
  try { return JSON.parse(fs.readFileSync(SO_CLIPNEST(), "utf8")); } catch { return {}; }
}
function ghiSoClipNest(so) {
  fs.mkdirSync(path.dirname(SO_CLIPNEST()), { recursive: true });
  ghiFile(SO_CLIPNEST(), JSON.stringify(so, null, 2) + "\n");
}

/** Khối "NGUỒN CLIPNEST" trong file .txt cạnh media; null nếu file không đến từ ClipNest. */
function docKhoiClipNest(txt) {
  const m = String(txt || "").match(/NGUỒN CLIPNEST\n([\s\S]*?)(?=\n\n|$)/);
  if (!m) return null;
  const lay = (nhan) => m[1].match(new RegExp(`^\\s*${nhan}\\s*:\\s*(.*)$`, "m"))?.[1]?.trim() || "";
  const ma = lay("Mã Kho");
  return ma ? {
    ma, nguon_url: lay("Link gốc"), nen_tang: lay("Nền tảng gốc"), kenh: lay("Kênh gốc"),
    tieu_de: lay("Tiêu đề"), quy_trinh: lay("Quy trình"),
    dich: lay("Đích đăng").split(",").map((x) => x.trim()).filter((x) => NEN_TANG_DICH.includes(x)),
  } : null;
}

export function analyze(absPath) {
  const ten = path.basename(absPath);
  const buoc = [];
  if (!fs.existsSync(absPath)) return { ten, buoc: [step("nhan_file", "Nhận file", "loi", "Không thấy file")] };

  const st = fs.statSync(absPath);
  const MB = +(st.size / 1048576).toFixed(2);
  const video = isVideo(ten);

  // 1. NHẬN FILE
  buoc.push(step("nhan_file", "Nhận file", MB > 0 ? "ok" : "loi",
    `${video ? "Video" : "Ảnh"} · ${MB} MB · ${st.mtime.toLocaleString("vi-VN")}`, null));

  // 2. KỸ THUẬT — chỉ chặn khi không thể đăng ở đâu cả; tỉ lệ ngang chỉ loại Reels (YouTube vẫn nhận)
  const md = mdls(absPath, ["kMDItemPixelWidth", "kMDItemPixelHeight", "kMDItemDurationSeconds", "kMDItemCodecs"]);
  const truc = video ? docMp4(absPath) : docAnh(absPath);
  const W = truc.W || +md.kMDItemPixelWidth || 0;
  const H = truc.H || +md.kMDItemPixelHeight || 0;
  const giay = truc.giay ?? (md.kMDItemDurationSeconds ? +(+md.kMDItemDurationSeconds).toFixed(1) : null);
  const loi_kt = [], canh_kt = [];
  if (!W || !H) canh_kt.push("không đọc được kích thước");
  if (video) {
    const tyle = W && H ? +(W / H).toFixed(3) : 0;
    if (tyle && Math.abs(tyle - 9 / 16) > 0.02) canh_kt.push(`tỉ lệ ${W}×${H} không phải 9:16 → không đăng Reels được, chỉ đăng video thường hoặc YouTube`);
    if (Number.isFinite(giay) && giay < 3) loi_kt.push(`chỉ ${giay}s, quá ngắn`);
  }
  buoc.push(step("ky_thuat", "Kiểm kỹ thuật", loi_kt.length ? "loi" : canh_kt.length ? "canh_bao" : "ok",
    `${W && H ? `${W}×${H}` : "không đọc được kích thước"}${Number.isFinite(giay) ? ` · ${giay}s` : ""}${md.kMDItemCodecs ? " · " + md.kMDItemCodecs : ""}`,
    [...loi_kt, ...canh_kt].join(" · ") || null));

  // 3. NGUỒN: video từ ClipNest là của người khác nên cần chủ page duyệt; file tự thêm thì không cần
  const txt = fs.existsSync(sidecarTxt(absPath)) ? fs.readFileSync(sidecarTxt(absPath), "utf8") : "";
  const daXacNhan = /TRẠNG THÁI:\s*✅/.test(txt) || /chủ page xác nhận|duyệt đăng lại/i.test(txt);
  const chuaDuoc = /TRẠNG THÁI:\s*⛔/.test(txt);
  const cn = docKhoiClipNest(txt);
  const nguonCN = cn ? `${cn.nen_tang || "nền tảng khác"}${cn.kenh ? " · " + cn.kenh : ""} — ${cn.nguon_url || "(không có link)"}` : "";
  const choDuyet = (!!cn || chuaDuoc) && !daXacNhan;
  buoc.push(step("nguon_goc", "Nguồn video",
    choDuyet ? "can_xac_nhan" : "ok",
    cn ? (choDuyet ? `Từ ClipNest, chờ bạn duyệt: ${nguonCN}` : `Đã duyệt: ${nguonCN}`) : "Video tự thêm vào",
    choDuyet ? `Xem clip và nguồn rồi duyệt.${cn?.tieu_de ? " Tiêu đề đã dịch: " + cn.tieu_de : ""}` : null));

  // 4. TRÙNG LẶP: cùng nội dung, cùng tên, hoặc cùng link gốc đã đăng
  const hash = sha(absPath);
  let trung = null;
  try {
    for (const f of fs.readdirSync(USED()).filter(isMedia)) {
      if (sha(path.join(USED(), f)) === hash) { trung = f; break; }
    }
  } catch { /* chưa có used */ }
  const daDangTen = tenMediaDaDang();
  const so = cn ? docSoClipNest() : {};
  const dangDo = !!(cn && so[cn.ma] && Object.keys(so[cn.ma].dang || {}).length);   // đã đăng một nơi, còn nơi kia: không tính là trùng
  const tenTrongSo = !dangDo && daDangTen.has(ten);
  const trungNguon = cn?.nguon_url
    ? Object.values(so).find((e) => e.ma !== cn.ma && e.nguon_url === cn.nguon_url && Object.keys(e.dang || {}).length)
    : null;
  buoc.push(step("trung_lap", "Kiểm trùng lặp", trung || tenTrongSo || trungNguon ? "loi" : "ok",
    trung ? `Trùng nội dung với file đã đăng: ${trung}`
      : tenTrongSo ? "Tên file đã có trong sổ đã đăng"
      : trungNguon ? `Cùng link gốc đã đăng bằng mã Kho ${trungNguon.ma}`
      : dangDo ? `Đã đăng ${Object.keys(so[cn.ma].dang).join(", ")}, còn nơi chưa đăng`
      : "Chưa từng đăng",
    trungNguon ? "Một nguồn chỉ đăng một lần" : null));

  // 5. CAPTION: ClipNest gửi sẵn (dòng đầu là tiêu đề YouTube, tối đa 100 ký tự), sửa được trước khi đăng
  const cap = fs.existsSync(sidecarCap(absPath)) ? fs.readFileSync(sidecarCap(absPath), "utf8").trim() : "";
  const dong1 = [...(cap.split("\n").find((l) => l.trim()) || "").replace(/^#+\s*/, "")];
  const dai = dong1.length > 100;
  buoc.push(step("caption", "Caption", !cap ? "cho" : dai ? "canh_bao" : "ok",
    !cap ? "Chưa có caption — nhập ở ô Caption"
         : dai ? `Dòng đầu ${dong1.length} ký tự — YouTube chỉ nhận tiêu đề tối đa 100` : `${cap.split(/\s+/).length} từ`,
    null));

  const chan = buoc.some((b) => b.trang_thai === "loi" || b.trang_thai === "can_xac_nhan" || b.trang_thai === "cho");
  const dung916 = !!(W && H && Math.abs(W / H - 9 / 16) <= 0.02);
  const ngan = Number.isFinite(giay) && giay < 3;
  return {
    ten, duong_dan: absPath, la_video: video, MB, hash,
    // Mỗi nơi đăng có điều kiện riêng — giao diện đọc để biết file đăng được đâu
    dich: {
      facebook_reel: { ok: video && dung916 && !ngan, ly_do: !video ? "không phải video" : !dung916 ? "không phải 9:16" : ngan ? "dưới 3 giây" : null },
      facebook_video: { ok: video && !ngan, ly_do: !video ? "không phải video" : ngan ? "dưới 3 giây" : null },
      facebook_anh: { ok: !video, ly_do: video ? "là video" : null },
      youtube: { ok: video && !ngan, ly_do: !video ? "không phải video" : ngan ? "dưới 3 giây" : null },
    },
    clipnest: cn,
    W, H, giay: Number.isFinite(giay) ? giay : null, buoc,
    san_sang: !chan,
    can_duyet: choDuyet,
    co_srt: video && fs.existsSync(absPath.replace(/\.[^.]+$/, ".srt")),
    co_anh_bia: video && fs.existsSync(sidecarBia(absPath)),
    de_xuat_loai: video ? (dung916 ? "reel" : "video") : "photos",
    caption: cap,
  };
}

export function listPipeline() {
  const out = [];
  for (const dir of [INBOX(), BANK()]) {
    let files = [];
    try { files = fs.readdirSync(dir).filter((f) => isMedia(f) && !f.startsWith(".")); } catch { continue }
    for (const f of files) out.push({ nguon: path.basename(dir), ...analyze(path.join(dir, f)) });
  }
  return out;
}

export function saveCaption(absPath, text) {
  ghiFile(sidecarCap(absPath), String(text ?? "").trim() + "\n");
  return { da_luu: true, file: sidecarCap(absPath) };
}

/** Chủ page duyệt: đã xem clip và nguồn, đồng ý đăng. Ghi vào .txt cạnh file kèm giờ. */
export function confirmOwnership(absPath, ghi_chu) {
  const p = sidecarTxt(absPath);
  const now = new Date().toLocaleString("vi-VN");
  const cu = fs.existsSync(p) ? fs.readFileSync(p, "utf8").trimEnd() + "\n\n" : "";
  ghiFile(p, cu +
    `TRẠNG THÁI: ✅ ĐƯỢC ĐĂNG\n  Chủ page duyệt đăng lại ${now}: đã xem clip và nguồn.\n` +
    (ghi_chu ? `  Ghi chú: ${ghi_chu}\n` : ""));
  return { da_xac_nhan: true, file: p };
}

/**
 * Sau khi đăng một nơi: ghi sổ bài đã đăng, và chuyển file sang used/ khi không còn nơi nào sắp đăng.
 * `xong` do giao diện gửi:
 *   true  = nơi này là nơi cuối người dùng chọn -> chuyển file (kể cả khi ClipNest muốn nhiều nơi hơn)
 *   false = còn nơi khác sắp đăng -> giữ file ở inbox
 *   bỏ trống = theo `dich` ClipNest đã khai (đăng đủ mới chuyển), không có thì chuyển ngay
 */
export function afterPublish({ absPath, link, loai, cach_dang, post_id, video_id, xong }) {
  const ket_qua = { da_chuyen: [] };
  const ten = path.basename(absPath);
  fs.mkdirSync(USED(), { recursive: true });

  const capFile = sidecarCap(absPath);
  const caption = fs.existsSync(capFile) ? fs.readFileSync(capFile, "utf8").trim() : "";
  const txt = fs.existsSync(sidecarTxt(absPath)) ? fs.readFileSync(sidecarTxt(absPath), "utf8").trim() : "";

  // File từ ClipNest: ghi nơi đã đăng vào sổ để ClipNest hỏi lại được.
  const cn = docKhoiClipNest(txt);
  const nen = loai === "YOUTUBE" ? "youtube" : "facebook";
  let con_cho = xong === false ? ["(còn nơi khác)"] : [];
  if (cn) {
    const so = docSoClipNest();
    const e = so[cn.ma] || (so[cn.ma] = { ma: cn.ma, nguon_url: cn.nguon_url, tieu_de: cn.tieu_de, dich: cn.dich, dang: {} });
    e.dang = { ...(e.dang || {}), [nen]: { link: link || null, post_id: post_id || null, video_id: video_id || null, luc: new Date().toISOString() } };
    if (xong === true) e.dich = Object.keys(e.dang);        // người dùng chọn nơi đăng tại chỗ: coi như đủ
    con_cho = xong === false ? ["(còn nơi khác)"] : (e.dich || []).filter((n) => !e.dang[n]);
    e.trang_thai = con_cho.length ? "dang_do" : "da_dang";
    ghiSoClipNest(so);
  }

  // .srt và ảnh bìa (.bia) đi theo file khi chuyển
  const srtFile = absPath.replace(/\.[^.]+$/, ".srt");
  if (!con_cho.length) for (const p of [absPath, sidecarTxt(absPath), capFile, srtFile, sidecarBia(absPath)]) {
    if (fs.existsSync(p)) { const d = path.join(USED(), path.basename(p)); if (d !== p) fs.renameSync(p, d); ket_qua.da_chuyen.push(path.basename(p)); }
  }
  ket_qua.con_cho = con_cho;

  const luu = luuBai({
    ngay: new Date().toISOString(),
    // Một video đăng hai nơi = hai bài: id riêng theo nền tảng để bài sau không ghi đè link bài trước
    id: `${new Date().toISOString().slice(0, 10)}-${khongDauSlug(caption.split(/\s+/).slice(0, 5).join("-") || ten)}-${nen}`,
    loai, cach_dang: cach_dang || "qua API", link, post_id, video_id,
    media: con_cho.length ? absPath : path.join(USED(), ten),
    caption,
  });
  return { ...ket_qua, luu_tru: luu };
}

// ---- Thêm file vào hàng chờ ----
const DUOI_CHO_PHEP = /\.(mp4|mov|m4v|jpe?g|png|webp|gif|heic)$/i;
const TOI_DA_MB = 300;

const khongDauSlug = (s) => String(s).normalize("NFD").replace(/[\u0300-\u036f]/g, "")
  .replace(/đ/gi, "d").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40);

/**
 * Nhận byte của một file vào inbox (hoặc bank) kèm file .txt ghi nguồn.
 * nguon === "noi_khac" (ClipNest gửi sang): chưa được đăng cho tới khi chủ page duyệt. Còn lại là file tự thêm.
 */
export function nhanUpload({ ten_goc, bytes, boi_canh, nguon, thoi_diem, dich }) {
  if (!DUOI_CHO_PHEP.test(ten_goc)) throw new Error(`Đuôi file không cho phép: ${path.extname(ten_goc)}`);
  const MB = +(bytes.length / 1048576).toFixed(2);
  if (MB > TOI_DA_MB) throw new Error(`File ${MB}MB, vượt giới hạn ${TOI_DA_MB}MB`);

  const d = thoi_diem ? new Date(Number(thoi_diem)) : new Date();
  const stamp = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}` +
                `_${String(d.getHours()).padStart(2, "0")}${String(d.getMinutes()).padStart(2, "0")}`;
  const slug = khongDauSlug(boi_canh || path.basename(ten_goc, path.extname(ten_goc)));
  const ext = path.extname(ten_goc).toLowerCase();
  const thuMuc = dich === "bank" ? BANK() : INBOX();
  fs.mkdirSync(thuMuc, { recursive: true });

  let ten = `${stamp}_${slug}${ext}`, i = 2;
  while (fs.existsSync(path.join(thuMuc, ten))) ten = `${stamp}_${slug}-${i++}${ext}`;
  const dest = path.join(thuMuc, ten);
  ghiFile(dest, bytes);
  try { fs.utimesSync(dest, d, d); } catch { /* không đặt được giờ thì thôi */ }

  const choDuyet = nguon === "noi_khac";
  ghiFile(sidecarTxt(dest), [
    "--- GHI CHÚ FILE ---",
    `Tên gốc      : ${ten_goc}`,
    `Nhận lúc     : ${new Date().toLocaleString("vi-VN")}`,
    `Dung lượng   : ${MB} MB`,
    "",
    choDuyet ? "TRẠNG THÁI: ⛔ CHỜ DUYỆT\n  Video của người khác, chủ page duyệt trước khi đăng."
             : "TRẠNG THÁI: ✅ ĐƯỢC ĐĂNG\n  File do chủ page tự thêm.",
    "",
  ].join("\n"));

  return { da_luu: true, ten, duong_dan: dest, MB, thu_muc: dich === "bank" ? "bank" : "inbox", can_xac_nhan: choDuyet };
}

// ---- Nhận video từ ClipNest ---------------------------------------------------
// ClipNest đẩy thành phẩm sang đây (POST /api/clipnest/nhan). Dùng lại nhanUpload để file
// vào inbox đúng quy ước; phần riêng là khối NGUỒN CLIPNEST (link gốc, mã Kho) và sổ.
const MA_OK = /^[A-Za-z0-9_-]{4,64}$/;
const mot_dong = (v, n) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, n);

export function nhanTuClipNest({ ten_goc, bytes, ma, nguon_url, nguon_nen_tang, nguon_kenh, tieu_de, mo_ta, quy_trinh, dich }) {
  if (!laKhongGianReup()) {
    throw new Error(`Không gian "${path.basename(rootDir())}" chưa bật chế độ reup (page.json: "che_do": "reup"). Tạo không gian reup hoặc bật cờ này rồi gửi lại.`);
  }
  if (!MA_OK.test(String(ma || ""))) throw new Error("Thiếu hoặc sai mã Kho (ma): 4–64 ký tự chữ, số, gạch");
  if (nguon_url && !/^https?:\/\//i.test(nguon_url)) throw new Error("nguon_url phải là link http(s)");
  const dsDich = [...new Set(String(dich || "").split(",").map((x) => x.trim()).filter(Boolean))];
  const la = dsDich.find((x) => !NEN_TANG_DICH.includes(x));
  if (la) throw new Error(`Đích đăng không hỗ trợ: ${la} (nhận: ${NEN_TANG_DICH.join(", ")})`);

  // Gửi lại cùng mã Kho thì không nhận hai lần — trừ khi file chưa đăng mà đã bị xoá khỏi inbox
  const so = docSoClipNest();
  const cu = so[ma];
  if (cu) {
    const con = cu.ten_file && fs.existsSync(path.join(INBOX(), cu.ten_file));
    if (con || Object.keys(cu.dang || {}).length) return { da_nhan_truoc: true, ...trangThaiClipNest(ma) };
  }

  const kq = nhanUpload({ ten_goc, bytes, boi_canh: tieu_de || ma, nguon: "noi_khac", dich: "inbox" });
  const goc = fs.readFileSync(sidecarTxt(kq.duong_dan), "utf8");
  ghiFile(sidecarTxt(kq.duong_dan), goc.trimEnd() + "\n\n" + [
    "NGUỒN CLIPNEST",
    `  Mã Kho       : ${ma}`,
    `  Link gốc     : ${mot_dong(nguon_url, 500) || "(không có)"}`,
    `  Nền tảng gốc : ${mot_dong(nguon_nen_tang, 40)}`,
    `  Kênh gốc     : ${mot_dong(nguon_kenh, 120)}`,
    `  Tiêu đề      : ${mot_dong(tieu_de, 300)}`,
    `  Quy trình    : ${mot_dong(quy_trinh, 80)}`,
    `  Đích đăng    : ${dsDich.join(", ")}`,
    `  Mô tả gốc    : ${mot_dong(mo_ta, 800)}`,
    "",
  ].join("\n"));

  so[ma] = {
    ma, ten_file: kq.ten, nhan_luc: new Date().toISOString(), nguon_url: mot_dong(nguon_url, 500),
    tieu_de: mot_dong(tieu_de, 300), dich: dsDich, trang_thai: "cho_duyet", dang: {},
  };
  ghiSoClipNest(so);
  return { da_nhan_truoc: false, ...trangThaiClipNest(ma) };
}

/**
 * Caption do ClipNest dịch sẵn: dòng đầu là tiêu đề (YouTube dùng làm tiêu đề, Facebook đọc cả khối), phần sau là mô tả.
 * Chỉ ghi khi chưa có .caption.md: chủ page đã sửa tay thì gửi lại không được ghi đè.
 */
export function nhanCaptionClipNest({ ma, tieu_de, mo_ta }) {
  const e = docSoClipNest()[ma];
  if (!e?.ten_file) throw new Error(`Chưa nhận video nào có mã Kho ${ma}`);
  const video = path.join(INBOX(), e.ten_file);
  if (!fs.existsSync(video)) throw new Error("Video đã rời inbox, không ghi caption được nữa");
  const dich = sidecarCap(video);
  if (fs.existsSync(dich)) return { da_luu: false, ly_do: "đã có caption, giữ bản đang sửa" };
  const tieu = mot_dong(tieu_de, 300);
  if (!tieu) throw new Error("Thiếu tiêu đề (tieu_de)");
  // Mô tả giữ nguyên xuống dòng; YouTube nhận tối đa 5000 byte cho cả mô tả, chừa chỗ cho dấu cắt
  let mt = String(mo_ta ?? "").replace(/\r/g, "").replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, "").trim();
  while (Buffer.byteLength(mt, "utf8") > 4800) mt = mt.slice(0, Math.floor(mt.length * 0.95));
  ghiFile(dich, mt ? `${tieu}\n\n${mt}\n` : `${tieu}\n`);
  return { da_luu: true, file: path.basename(dich), tu_ky_tu: mt.length };
}

/** Phụ đề .srt đi cạnh video (YouTube tự gắn khi đăng). Chỉ nhận cho mã đã gửi và còn ở inbox. */
export function nhanPhuDeClipNest({ ma, srt }) {
  const e = docSoClipNest()[ma];
  if (!e?.ten_file) throw new Error(`Chưa nhận video nào có mã Kho ${ma}`);
  const video = path.join(INBOX(), e.ten_file);
  if (!fs.existsSync(video)) throw new Error("Video đã rời inbox, không gắn phụ đề được nữa");
  const text = String(srt || "");
  if (!text.trim()) throw new Error("File phụ đề rỗng");
  if (Buffer.byteLength(text) > 2 * 1048576) throw new Error("File phụ đề vượt 2MB");
  const dich = video.replace(/\.[^.]+$/, ".srt");
  ghiFile(dich, text);
  return { da_luu: true, file: path.basename(dich) };
}

/**
 * Ảnh bìa tiếng Việt do ClipNest dựng sẵn (thay chữ Trung trên ảnh bìa gốc). Đi cạnh video với đuôi `.bia`
 * (không phải .jpg: inbox coi mọi ảnh là một bài ảnh riêng). YouTube tự đặt làm ảnh bìa khi đăng.
 * Chỉ nhận JPEG/PNG, tối đa 2MB (giới hạn của YouTube).
 */
export function nhanAnhBiaClipNest({ ma, bytes }) {
  const e = docSoClipNest()[ma];
  if (!e?.ten_file) throw new Error(`Chưa nhận video nào có mã Kho ${ma}`);
  const video = path.join(INBOX(), e.ten_file);
  if (!fs.existsSync(video)) throw new Error("Video đã rời inbox, không gắn ảnh bìa được nữa");
  const b = Buffer.isBuffer(bytes) ? bytes : Buffer.from(bytes || "");
  if (b.length === 0) throw new Error("Ảnh bìa rỗng");
  if (b.length > 2 * 1048576) throw new Error("Ảnh bìa vượt 2MB");
  const jpeg = b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff;
  const png = b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47;
  if (!jpeg && !png) throw new Error("Ảnh bìa chỉ nhận JPEG hoặc PNG");
  const dich = sidecarBia(video);
  fs.writeFileSync(dich, b);
  return { da_luu: true, file: path.basename(dich), dinh_dang: jpeg ? "jpeg" : "png" };
}

/**
 * Video này tới đâu rồi. Không truyền ma thì trả cả sổ (nhẹ, không phân tích file) để ClipNest
 * hỏi một lần cho nhiều mục.
 *   cho_xu_ly: còn bước chưa qua (duyệt, caption...) · san_sang: qua hết, chờ bấm đăng
 *   dang_do: đã đăng một phần đích · da_dang: đủ đích · mat_file: bị xoá khỏi inbox khi chưa đăng
 */
export function trangThaiClipNest(ma) {
  const so = docSoClipNest();
  if (!ma) return { muc: Object.values(so).map((e) => ({ ma: e.ma, trang_thai: e.trang_thai, dich: e.dich, dang: e.dang })) };
  const e = so[ma];
  if (!e) return { ma, trang_thai: "chua_nhan" };
  const dang = e.dang || {};
  const ra = { ma, ten_file: e.ten_file, nhan_luc: e.nhan_luc, dich: e.dich || [], dang, trang_thai: e.trang_thai };
  if (e.trang_thai === "da_dang") return ra;
  const f = path.join(INBOX(), e.ten_file || "");
  if (!e.ten_file || !fs.existsSync(f)) return { ...ra, trang_thai: "mat_file" };
  const a = analyze(f);
  return {
    ...ra,
    trang_thai: Object.keys(dang).length ? "dang_do" : a.san_sang ? "san_sang" : "cho_xu_ly",
    dich_dang_duoc: a.dich,
    chua_qua: a.buoc.filter((b) => b.trang_thai !== "ok" && b.trang_thai !== "canh_bao").map((b) => ({ ma: b.ma, ten: b.ten, trang_thai: b.trang_thai })),
  };
}
