// Quy trình xử lý 1 file media: nhận file -> kiểm kỹ thuật -> kiểm nguồn gốc
// -> kiểm trùng lặp -> caption -> lint -> xem trước -> xác nhận đăng -> ghi sổ.
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { execFileSync } from "node:child_process";
import { lintCaption, isHardViolation, rootDir, ghiFile } from "./core.mjs";
import { luuBai } from "./archive.mjs";

// Đường dẫn tính theo KHÔNG GIAN đang chọn -> phải là hàm, không phải hằng
const INBOX = () => path.join(rootDir(), "assets/inbox");
const BANK = () => path.join(rootDir(), "assets/bank");
const USED = () => path.join(rootDir(), "assets/used");
const INDEX = () => path.join(rootDir(), "posts/_index.md");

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

function step(ma, ten, trang_thai, thong_diep, chi_tiet) {
  return { ma, ten, trang_thai, thong_diep, chi_tiet: chi_tiet ?? null };
}

export function analyze(absPath) {
  const ten = path.basename(absPath);
  const buoc = [];
  if (!fs.existsSync(absPath)) return { ten, buoc: [step("nhan_file", "Nhận file", "loi", "Không thấy file")] };

  const st = fs.statSync(absPath);
  const MB = +(st.size / 1048576).toFixed(2);
  const video = isVideo(ten);

  // 1. NHẬN FILE
  const dungTen = /^\d{4}-\d{2}-\d{2}_\d{4}_/.test(ten);
  buoc.push(step("nhan_file", "Nhận file", MB > 0 ? "ok" : "loi",
    `${video ? "Video" : "Ảnh"} · ${MB} MB · ${st.mtime.toLocaleString("vi-VN")}`,
    dungTen ? null : "Tên chưa theo quy ước YYYY-MM-DD_HHMM_bối-cảnh — không chặn, nhưng nên đổi"));

  // 2. KỸ THUẬT
  const md = mdls(absPath, ["kMDItemPixelWidth", "kMDItemPixelHeight", "kMDItemDurationSeconds", "kMDItemCodecs"]);
  const truc = video ? docMp4(absPath) : docAnh(absPath);
  const W = truc.W || +md.kMDItemPixelWidth || 0;
  const H = truc.H || +md.kMDItemPixelHeight || 0;
  const giay = truc.giay ?? (md.kMDItemDurationSeconds ? +(+md.kMDItemDurationSeconds).toFixed(1) : null);
  const loi_kt = [], canh_kt = [];
  if (!W || !H) canh_kt.push("không đọc được kích thước");
  if (video) {
    const tyle = W && H ? +(W / H).toFixed(3) : 0;
    if (tyle && Math.abs(tyle - 9 / 16) > 0.02) loi_kt.push(`tỉ lệ ${W}×${H} (${tyle}) không phải 9:16 → không đăng Reels được, chỉ đăng video thường`);
    if (Number.isFinite(giay) && giay < 3) loi_kt.push(`chỉ ${giay}s, quá ngắn`);
    if (Number.isFinite(giay) && giay > 90) canh_kt.push(`${giay}s, dài hơn khung 15–45s ở 07-posting-playbook.md`);
    if (Number.isFinite(giay) && giay < 15) canh_kt.push(`${giay}s, ngắn hơn khung 15–45s (chấp nhận cho bài đời thường)`);
  }
  buoc.push(step("ky_thuat", "Kiểm kỹ thuật", loi_kt.length ? "loi" : canh_kt.length ? "canh_bao" : "ok",
    `${W && H ? `${W}×${H}` : "không đọc được kích thước"}${Number.isFinite(giay) ? ` · ${giay}s` : ""}${md.kMDItemCodecs ? " · " + md.kMDItemCodecs : ""}`,
    [...loi_kt, ...canh_kt].join(" · ") || null));

  // 3. NGUỒN GỐC (luật A2, H50)
  const wf = mdls(absPath, ["kMDItemWhereFroms"]).kMDItemWhereFroms || "";
  const txt = fs.existsSync(sidecarTxt(absPath)) ? fs.readFileSync(sidecarTxt(absPath), "utf8") : "";
  const daXacNhan = /TRẠNG THÁI:\s*✅/.test(txt) || /chủ page xác nhận/i.test(txt);
  const chuaDuoc = /TRẠNG THÁI:\s*⛔/.test(txt);
  const dangNgoTen = TEN_DANG_NGO.test(ten) || /Tên file gốc có dấu hiệu|đi qua công cụ tải web/i.test(txt);
  // Chủ page có khai báo thường trực: mọi file là nội dung của mình (xem ghi chú A2).
  // Nên bước này KHÔNG chặn nữa — chỉ ghi nhận, và chỉ chặn khi chính chủ page
  // đánh dấu file là lấy từ nơi khác mà chưa xác nhận lại.
  const canXN = chuaDuoc && !daXacNhan;
  const laAI = /🤖 SINH BẰNG AI/.test(txt);
  const aiModel = txt.match(/SINH BẰNG AI — model:\s*(.+)/)?.[1]?.trim() || "?";
  const dauVet = wf ? `metadata macOS: ${wf.slice(0, 80)}` : dangNgoTen ? "tên file gốc đi qua công cụ tải web" : null;
  buoc.push(step("nguon_goc", "Ghi nhận nguồn gốc",
    canXN ? "can_xac_nhan" : laAI ? "canh_bao" : "ok",
    canXN ? "Chủ page đã đánh dấu file này là lấy từ nơi khác"
          : laAI ? `Sinh bằng AI — ${aiModel}`
          : "Nội dung của chủ page (khai báo thường trực A2)",
    canXN ? "Bấm xác nhận sở hữu nếu vẫn muốn đăng (luật A2, H50)"
          : laAI ? "Luật A1: bật nhãn AI của Facebook VÀ caption phải có dấu hiệu AI trước khi đăng"
          : dauVet ? `Dấu vết đã lưu vào file .txt — ${dauVet}. Không chặn đăng.` : null));

  // 4. NGƯỜI TRONG KHUNG (luật 53)
  const t53 = txt.match(/NGƯỜI TRONG KHUNG \(luật 53\)\n([\s\S]*?)(?=\n\n|$)/)?.[1] || "";
  const cam53 = /⛔/.test(t53);
  const chua53 = /⬜/.test(t53) || !t53.trim();
  buoc.push(step("nguoi_53", "Người trong khung (53)",
    cam53 ? "loi" : chua53 ? "can_xac_nhan" : "ok",
    cam53 ? "Có khách lạ / nhân viên quán — luật 53 cấm"
      : chua53 ? "Chưa khai thuộc tầng nào — luật 53 coi như khách lạ"
      : t53.split("\n")[0].replace(/^\s*✅\s*/, "").trim(),
    t53.trim() ? t53.trim() : "Khai ở ô \"Người trong khung\" khi upload, hoặc bấm khai lại bên dưới"));

  // 5. TRÙNG LẶP (luật D25 — không dùng lại trong 90 ngày)
  const hash = sha(absPath);
  let trung = null;
  try {
    for (const f of fs.readdirSync(USED()).filter(isMedia)) {
      if (sha(path.join(USED(), f)) === hash) { trung = f; break; }
    }
  } catch { /* chưa có used */ }
  const idx = fs.existsSync(INDEX()) ? fs.readFileSync(INDEX(), "utf8") : "";
  const tenTrongSo = idx.includes(ten);
  buoc.push(step("trung_lap", "Kiểm trùng lặp", trung || tenTrongSo ? "loi" : "ok",
    trung ? `Trùng nội dung với file đã dùng: ${trung}` : tenTrongSo ? "Tên file đã có trong posts/_index.md" : `Chưa từng dùng · hash ${hash}`,
    trung || tenTrongSo ? "Luật D25: không dùng lại trong 90 ngày" : null));

  // 6. GHI CHÚ CỦA CLAUDE (sau khi xem frame)
  const notesPath = absPath.replace(/\.[^.]+$/, ".notes.md");
  const notes = fs.existsSync(notesPath) ? fs.readFileSync(notesPath, "utf8").trim() : "";
  const coCanhBao = /⚠|CẢNH BÁO|vi phạm|H5[23]|chữ cháy/i.test(notes);
  buoc.push(step("ghi_chu", "Claude đã xem clip",
    !notes ? "cho" : coCanhBao ? "canh_bao" : "ok",
    !notes ? (video ? "Chưa cắt frame / chưa xem. Bấm \"Cắt frame\" rồi nhắn Claude" : "Chưa xem")
           : coCanhBao ? "Đã xem — CÓ điểm cần lưu ý" : "Đã xem — không có vấn đề",
    notes || null));

  // 7. CAPTION
  const cap = fs.existsSync(sidecarCap(absPath)) ? fs.readFileSync(sidecarCap(absPath), "utf8").trim() : "";
  buoc.push(step("caption", "Caption", cap ? "ok" : "cho",
    cap ? `${cap.split(/\s+/).length} từ` : "Chưa có. Nhắn Claude \"đọc file trong inbox và viết caption\"",
    cap || null));

  // 8. LINT
  const vp = cap ? lintCaption(cap) : [];
  buoc.push(step("lint", "Soi luật caption", !cap ? "cho" : vp.length === 0 ? "ok" : isHardViolation(vp) ? "loi" : "canh_bao",
    !cap ? "chờ caption" : vp.length === 0 ? "Không vi phạm" : `${vp.length} vi phạm${isHardViolation(vp) ? " (có vi phạm CỨNG)" : ""}`,
    vp.length ? vp.join("\n") : null));

  const chan = buoc.some((b) => b.trang_thai === "loi" || b.trang_thai === "can_xac_nhan" || b.trang_thai === "cho");
  return {
    ten, duong_dan: absPath, la_video: video, MB, hash,
    W, H, giay: Number.isFinite(giay) ? giay : null, buoc,
    san_sang: !chan,
    co_srt: video && fs.existsSync(absPath.replace(/\.[^.]+$/, ".srt")),
    de_xuat_loai: video ? (W && H && Math.abs(W / H - 9 / 16) <= 0.02 ? "reel" : "video") : "photos",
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

export function confirmOwnership(absPath, ghi_chu) {
  const p = sidecarTxt(absPath);
  const now = new Date().toLocaleString("vi-VN");
  const cu = fs.existsSync(p) ? fs.readFileSync(p, "utf8").trimEnd() + "\n\n" : "";
  ghiFile(p, cu +
    `TRẠNG THÁI: ✅ ĐƯỢC ĐĂNG\n  Chủ page xác nhận ${now}: nội dung do chính mình tạo.\n` +
    (ghi_chu ? `  Ghi chú: ${ghi_chu}\n` : "") +
    `  -> không vi phạm A2 (nội dung của chủ page) và H50 (trải nghiệm thật).\n`);
  return { da_xac_nhan: true, file: p };
}

// Sau khi đăng: chuyển media sang used/ rồi LƯU TRỮ bài (luật D24, B10).
// Không tự ghi posts/_index.md nữa — file đó do lib/archive.mjs sinh ra.
export function afterPublish({ absPath, tru, link, loai, chi_tiet_moi, quan, cach_dang, post_id, video_id, nhan_vat, so_lieu }) {
  const ket_qua = { da_chuyen: [] };
  const ten = path.basename(absPath);
  fs.mkdirSync(USED(), { recursive: true });

  const capFile = sidecarCap(absPath);
  const caption = fs.existsSync(capFile) ? fs.readFileSync(capFile, "utf8").trim() : "";
  const notesFile = absPath.replace(/\.[^.]+$/, ".notes.md");
  const notes = fs.existsSync(notesFile) ? fs.readFileSync(notesFile, "utf8").trim() : "";
  const txt = fs.existsSync(sidecarTxt(absPath)) ? fs.readFileSync(sidecarTxt(absPath), "utf8").trim() : "";

  // .srt: phụ đề podcast nằm cạnh mp4 — đi theo file khi đăng (YouTube đã nhận hoặc khách đã tải tay)
  const srtFile = absPath.replace(/\.[^.]+$/, ".srt");
  for (const p of [absPath, sidecarTxt(absPath), capFile, notesFile, srtFile]) {
    if (fs.existsSync(p)) { const d = path.join(USED(), path.basename(p)); fs.renameSync(p, d); ket_qua.da_chuyen.push(path.basename(p)); }
  }

  const luu = luuBai({
    ngay: new Date().toISOString(),
    tieu_de: quan || (caption.split(/\s+/).slice(0, 5).join("-")),
    tru, loai, cach_dang: cach_dang || "qua API", link, post_id, video_id,
    media: path.join(USED(), ten),
    quan: quan || null,
    nhan_vat: nhan_vat || [],
    canon: chi_tiet_moi ? [chi_tiet_moi] : [],
    so_lieu: so_lieu || null,
    caption,
    boi_canh: (notes.match(/## Nội dung thật\n([\s\S]*?)(?=\n## |$)/)?.[1] || "").trim() || txt.split("\n").slice(0, 3).join(" "),
    ghi_chu_luat: (notes.match(/⚠[\s\S]*/)?.[0] || "").trim(),
  });
  return { ...ket_qua, luu_tru: luu };
}

// ---- Upload qua bảng điều khiển ----
const DUOI_CHO_PHEP = /\.(mp4|mov|m4v|jpe?g|png|webp|gif|heic)$/i;
const TOI_DA_MB = 300;
// Tên file cho thấy có thể là nội dung tải từ nơi khác
const TEN_DANG_NGO = /ytsave|youtube|yt[-_]?dlp|shorts?[-_]|tiktok|snaptik|ssstik|douyin|kuaishou|fbdown|savefrom|getvideo|download|instagram|reels?[-_]?download|capcut[-_]?export/i;

// Ba tầng của luật 53 — ghi vào file .txt để bước kiểm đọc lại được
const TANG = {
  khong_mat: ["  ✅ 53a — KHÔNG có mặt người trong khung.", "     Luôn được đăng, không cần xin phép ai."],
  tracy: ["  ✅ 53b — Mặt của người đóng Tracy (đã đồng ý làm hiện thân công khai).",
          "     Nhắc: không đổi người; ngoại hình trong 01-identity.md phải khớp người này."],
  ban_be: ["  ✅ 53c — Bạn bè / người đi cùng, ĐÃ đồng ý cho clip lên page.",
           "     Điều kiện: không cận mặt một mình, caption làm rõ đó là người đi cùng,",
           "     không đăng lại người đó thường xuyên tới mức bị tưởng là Tracy."],
  khach_la: ["  ⛔ Có khách lạ / nhân viên quán trong khung — luật 53 CẤM, không ngoại lệ."],
};

const khongDauSlug = (s) => String(s).normalize("NFD").replace(/[\u0300-\u036f]/g, "")
  .replace(/đ/gi, "d").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40);

export function nhanUpload({ ten_goc, bytes, boi_canh, nguon, thoi_diem, dich, trong_khung, ai_model }) {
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
  try { fs.utimesSync(dest, d, d); } catch {}

  const dangNgo = TEN_DANG_NGO.test(ten_goc);
  const laAI = nguon === "ai";   // video do chính chủ page sinh bằng AI (luật A1 page hoạt hình)
  const dong = [
    "--- GHI CHÚ FILE ---",
    `Tên gốc      : ${ten_goc}`,
    `Upload lúc   : ${new Date().toLocaleString("vi-VN")} (qua bảng điều khiển)`,
    `Thời điểm file: ${d.toLocaleString("vi-VN")}`,
    `Dung lượng   : ${MB} MB`,
    "",
    "NGUỒN GỐC",
    laAI ? `  🤖 SINH BẰNG AI — model: ${ai_model || "(chưa ghi)"}` : null,
    laAI ? "  Do chính chủ page sinh, không lấy của ai. Nhưng luật A1 buộc gắn nhãn:" : null,
    laAI ? "  bật nhãn AI của Facebook + caption phải có dấu hiệu AI người đọc thấy được." : null,
    laAI ? null : "  Theo khai báo thường trực của chủ page (19/08/2026): mọi file upload lên đây",
    laAI ? null : "  đều là nội dung do chính chủ page tạo. Xem ghi chú A2 trong 00-RULES.md.",
    dangNgo && !laAI ? `  (ghi nhận) Tên file gốc có dấu hiệu đi qua công cụ tải web: "${ten_goc}"` : null,
    nguon === "noi_khac" ? "  (ghi nhận) Chủ page đánh dấu file này là lấy từ nơi khác." : null,
    "",
    nguon === "noi_khac"
      ? "TRẠNG THÁI: ⛔ CHƯA ĐƯỢC ĐĂNG\n  Chủ page đã đánh dấu là lấy từ nơi khác -> bấm xác nhận trong tab Quy trình nếu vẫn muốn đăng."
      : laAI
      ? "TRẠNG THÁI: ✅ ĐƯỢC ĐĂNG (kèm nhãn AI)\n  Nội dung chủ page tự sinh. Không vi phạm A2, H50. Nhớ luật A1."
      : "TRẠNG THÁI: ✅ ĐƯỢC ĐĂNG\n  Nội dung của chủ page (khai báo thường trực). Không vi phạm A2, H50.",
    "",
    "NGƯỜI TRONG KHUNG (luật 53)",
    ...(TANG[trong_khung] || ["  ⬜ CHƯA KHAI — luật 53 coi như khách lạ, chưa đăng được.",
                             "     Khai lại trong tab Quy trình hoặc sửa dòng này thành một trong 3 tầng."]),
    "",
  ].filter((x) => x !== null).join("\n");
  ghiFile(sidecarTxt(dest), dong);

  return { da_luu: true, ten, duong_dan: dest, MB, thu_muc: dich === "bank" ? "bank" : "inbox",
    can_xac_nhan: nguon === "noi_khac", tang_53: trong_khung || null, sinh_bang_ai: laAI ? (ai_model || true) : false };
}

// ---- Cắt frame để Claude xem được nội dung video ----
const FRAMES = () => path.join(rootDir(), "assets/frames");

export function catFrame(absPath, { moi_giay = 2 } = {}) {
  if (!fs.existsSync(absPath)) throw new Error("không thấy file");
  const ten = path.basename(absPath, path.extname(absPath));
  const dir = path.join(FRAMES(), ten);
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(dir, { recursive: true });

  let cach = null, so = 0;
  // Cách 1: ffmpeg -> nhiều frame, tốt nhất
  try {
    execFileSync("ffmpeg", ["-loglevel", "error", "-i", absPath,
      "-vf", `fps=1/${moi_giay},scale=720:-2`, path.join(dir, "f_%03d.jpg")], { stdio: "pipe" });
    cach = `ffmpeg — 1 frame mỗi ${moi_giay}s`;
  } catch {
    // Cách 2: qlmanage (có sẵn trên macOS) -> chỉ 1 frame đại diện
    try {
      execFileSync("qlmanage", ["-t", "-s", "900", "-o", dir, absPath], { stdio: "pipe" });
      cach = "qlmanage — chỉ 1 frame đại diện (cài ffmpeg để có nhiều frame)";
    } catch (e) { throw new Error(`không cắt được frame: ${e.message}`) }
  }
  const files = fs.readdirSync(dir).filter((f) => /\.(jpg|png)$/i.test(f)).sort();
  so = files.length;
  return {
    cach, so_frame: so, thu_muc: dir,
    frames: files.map((f) => path.join(dir, f)),
    ghi_chu: so <= 1
      ? "Chỉ có 1 frame — Claude sẽ chỉ thấy được cảnh đầu. Cài ffmpeg (brew install ffmpeg) để cắt cả clip."
      : `Claude đọc được ${so} frame, đủ để nắm diễn biến clip.`,
  };
}

// Ghi chú của Claude sau khi xem frame — file <tên>.notes.md
const sidecarNotes = (p) => p.replace(/\.[^.]+$/, ".notes.md");
export function luuGhiChu(absPath, text) {
  ghiFile(sidecarNotes(absPath), String(text ?? "").trim() + "\n");
  return { da_luu: true, file: sidecarNotes(absPath) };
}

// Chủ page tự đăng trên app -> ghi lại y như đăng qua phần mềm
export function ghiDaTuDang({ absPath, caption, tru, quan, chi_tiet_moi, link, loai }) {
  if (!fs.existsSync(absPath)) throw new Error("không thấy file media");
  if (caption?.trim()) ghiFile(sidecarCap(absPath), caption.trim() + "\n");
  const cap = fs.existsSync(sidecarCap(absPath)) ? fs.readFileSync(sidecarCap(absPath), "utf8").trim() : "";
  if (!cap) throw new Error("chưa có caption — không ghi lại được");
  const vp = lintCaption(cap);
  return {
    da_ghi: true,
    canh_bao_lint: vp,
    ...afterPublish({
      absPath, tru, link: link || null, loai: loai || (/\.(mp4|mov|m4v)$/i.test(absPath) ? "reel" : "ảnh"),
      cach_dang: "tự đăng trên app", chi_tiet_moi, quan,
    }),
  };
}

// Khai (hoặc khai lại) tầng 53 cho một file đã có
export function khai53(duong_dan, tang) {
  if (!TANG[tang]) throw new Error(`tầng không hợp lệ: ${tang}`);
  const absPath = path.isAbsolute(duong_dan) ? duong_dan : path.resolve(rootDir(), duong_dan);
  if (!absPath.startsWith(path.join(rootDir(), "assets"))) throw new Error("chỉ khai được cho file trong assets/");
  if (!fs.existsSync(absPath)) throw new Error(`không thấy file: ${absPath}`);
  const p = sidecarTxt(absPath);
  let s = fs.existsSync(p) ? fs.readFileSync(p, "utf8") : "--- GHI CHÚ FILE ---\n";
  const khoi = `NGƯỜI TRONG KHUNG (luật 53)\n${TANG[tang].join("\n")}\n  (khai lúc ${new Date().toLocaleString("vi-VN")})\n`;
  s = /NGƯỜI TRONG KHUNG \(luật 53\)\n[\s\S]*?(?=\n\n|$)/.test(s)
    ? s.replace(/NGƯỜI TRONG KHUNG \(luật 53\)\n[\s\S]*?(?=\n\n|$)/, khoi.trimEnd())
    : s.trimEnd() + "\n\n" + khoi;
  ghiFile(p, s);
  return { da_khai: tang, file: p };
}
