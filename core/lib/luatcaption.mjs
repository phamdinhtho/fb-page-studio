// LUẬT CAPTION RIÊNG CỦA TỪNG PAGE — 13-luat-caption.md.
//
// Mô hình học từ Vale (vale.sh), bộ soi văn xuôi dùng trong ngành tài liệu kỹ thuật.
// Ý chính mượn về: luật là DỮ LIỆU chứ không phải code, mỗi luật khai một "kiểu"
// đã có sẵn, và có nhiều MỨC nặng nhẹ chứ không chỉ đạt/không đạt.
//
// Vì sao cần, cụ thể ở dự án này: các luật trong core.mjs (AI_SMELLS, SALES_PATTERNS…)
// là mảng regex chôn trong code. Chúng đúng cho MỌI page nên phải giữ nguyên. Nhưng
// mỗi page lại có tật riêng — page này xưng "mình" chứ không "tôi", page kia cấm nhắc
// tên đối thủ — mà thêm mấy thứ đó vào code là sai chỗ: chúng thuộc về page, không
// thuộc về xưởng. File này là lớp luật riêng, sửa được từ tab Hồ sơ page.
//
// Khác Vale ở chỗ có ý: Vale mỗi luật một file YAML, ở đây gộp một file cho dễ sửa tay,
// và không dùng thư viện YAML nào — bộ đọc ở dưới chỉ nhận đúng cú pháp cần dùng, sai
// thì báo rõ dòng nào sai chứ không nuốt lặng.
import fs from "node:fs";
import path from "node:path";
import { rootDir, ghiFile, boDau } from "./core.mjs";

const FILE = () => path.join(rootDir(), "13-luat-caption.md");

// Bốn kiểu, lấy theo Vale nhưng chỉ giữ cái dùng được cho caption.
export const KIEU = {
  co_mat: { ten: "Cấm chữ", can: ["tu"],
    mo_ta: "Caption chứa một trong các từ/cụm này là dính. (Vale gọi là existence)" },
  thay_the: { ten: "Dùng chữ khác", can: ["thay"],
    mo_ta: "Bắt được chữ cũ thì báo kèm chữ nên dùng. (Vale: substitution)" },
  so_lan: { ten: "Quá số lần", can: ["tu", "so"],
    mo_ta: "Tổng số lần xuất hiện vượt quá `so` là dính. (Vale: occurrence)" },
  lap_lai: { ten: "Lặp chữ", can: ["so"],
    mo_ta: "Một từ bất kỳ lặp quá `so` lần là dính — bắt caption viết theo khuôn. (Vale: repetition)" },
};

export const MUC = {
  goi_y: { ten: "Gợi ý", chan: false },
  canh_bao: { ten: "Cảnh báo", chan: false },
  chan: { ten: "Chặn", chan: true },
};

// Dấu hiệu để isHardViolation ở core.mjs nhận ra luật riêng mức "chặn".
export const DAU_CHAN = "(luật riêng — chặn)";

const tachDanhSach = (v) => v.split(/[,;\n]/).map((x) => x.trim()).filter(Boolean);

/**
 * Đọc file thành danh sách luật. Không ném lỗi: file của người dùng sửa tay, một luật
 * hỏng không được phép làm chết cả bộ soi — luật hỏng bị bỏ qua và ghi vào `loi` để
 * giao diện hiện lên.
 */
export function docLuat(text) {
  const t = text ?? (() => { try { return fs.readFileSync(FILE(), "utf8"); } catch { return ""; } })();
  const ra = [], loi = [];
  for (const khoi of t.split(/^## +/m).slice(1)) {
    const dong = khoi.split("\n");
    const ten = dong[0].trim();
    const o = { ten, kieu: null, muc: "canh_bao", loi: "", tu: [], thay: [], so: null, bo_dau: false };
    for (const d of dong.slice(1)) {
      const m = d.match(/^\s*([a-z_]+)\s*:\s*(.*)$/i);
      if (!m) continue;
      const k = m[1].toLowerCase(), v = m[2].trim();
      if (k === "kieu") o.kieu = v;
      else if (k === "muc") o.muc = v;
      else if (k === "loi") o.loi = v;
      else if (k === "so") o.so = Number(v);
      else if (k === "bo_dau") o.bo_dau = /^(co|có|true|1|yes)$/i.test(v);
      else if (k === "tu") o.tu.push(...tachDanhSach(v));
      else if (k === "thay") {
        for (const c of tachDanhSach(v)) {
          const [a, b] = c.split(/=>|->/).map((x) => (x || "").trim());
          if (a && b) o.thay.push([a, b]);
        }
      }
    }
    if (!ten) continue;
    if (!KIEU[o.kieu]) { loi.push(`Luật "${ten}": kiểu "${o.kieu || "(trống)"}" không có. Chọn: ${Object.keys(KIEU).join(" · ")}`); continue; }
    if (!MUC[o.muc]) { loi.push(`Luật "${ten}": mức "${o.muc}" không có. Chọn: ${Object.keys(MUC).join(" · ")}`); continue; }
    const thieu = KIEU[o.kieu].can.filter((c) => (c === "so" ? !(o.so > 0) : !o[c]?.length));
    if (thieu.length) { loi.push(`Luật "${ten}" (kiểu ${o.kieu}) thiếu: ${thieu.join(", ")}`); continue; }
    ra.push(o);
  }
  return { luat: ra, loi };
}

// ---- so khớp ----
// MẶC ĐỊNH GIỮ DẤU. Bỏ dấu là bẫy trong tiếng Việt: "tối / tôi / tồi / tới" đều thành
// "toi", nên luật cấm "tôi" sẽ bắt luôn "Tối nay". core.mjs đã dính đúng lớp lỗi này
// (xem ghi chú ở ALCOHOL_PATTERNS). Luật nào thật sự muốn bắt cả kiểu gõ không dấu thì
// tự khai `bo_dau: co`, và tự chịu chuyện nó bắt rộng.
//
// Ranh giới từ dùng \p{L}\p{N} chứ không dùng \b: \b tính theo bảng chữ ASCII nên với
// chữ có dấu nó cắt sai chỗ.
const RANH = (s) => `(?<![\\p{L}\\p{N}])${s}(?![\\p{L}\\p{N}])`;
const thoat = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

function taoRe(tu, boDauKhong) {
  const t = boDauKhong ? boDau(tu) : tu;
  // Cụm nhiều chữ: khoảng trắng trong luật khớp mọi khoảng trắng trong caption.
  const than = thoat(t).replace(/\\?\s+/g, "\\s+");
  return new RegExp(RANH(than), "giu");
}
const chuanCau = (s, boDauKhong) => (boDauKhong ? boDau(String(s)) : String(s));
const demHien = (text, tu, boDauKhong) => (chuanCau(text, boDauKhong).match(taoRe(tu, boDauKhong)) || []).length;
const coTrong = (text, tu, boDauKhong) => taoRe(tu, boDauKhong).test(chuanCau(text, boDauKhong));

/** Áp một bộ luật đã đọc lên caption. Tách khỏi docLuat để test được mà khỏi ghi file. */
export function apDung(caption, luat) {
  const text = String(caption || "");
  const ra = [];
  const bao = (l, chiTiet) => {
    const dau = MUC[l.muc].chan ? ` ${DAU_CHAN}` : "";
    ra.push(`${l.loi || l.ten}${chiTiet ? ` — ${chiTiet}` : ""} [luật riêng: ${l.ten}]${dau}`);
  };
  for (const l of luat) {
    const bd = l.bo_dau;
    if (l.kieu === "co_mat") {
      const dinh = l.tu.filter((t) => coTrong(text, t, bd));
      if (dinh.length) bao(l, `dính: ${dinh.join(", ")}`);
    } else if (l.kieu === "thay_the") {
      const dinh = l.thay.filter(([a]) => coTrong(text, a, bd));
      if (dinh.length) bao(l, dinh.map(([a, b]) => `"${a}" -> dùng "${b}"`).join(" · "));
    } else if (l.kieu === "so_lan") {
      const n = l.tu.reduce((t, x) => t + demHien(text, x, bd), 0);
      if (n > l.so) bao(l, `${n} lần, tối đa ${l.so}`);
    } else if (l.kieu === "lap_lai") {
      // Đếm theo chữ CÓ DẤU, viết thường. Chỉ tính từ >=4 ký tự: từ ngắn ("mà", "thì",
      // "là") lặp nhiều là chuyện bình thường của tiếng Việt nói — bắt chúng thì luật
      // này kêu suốt rồi thành vô dụng.
      const dem = new Map();
      for (const w of text.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter((w) => w.length >= 4)) {
        dem.set(w, (dem.get(w) || 0) + 1);
      }
      const qua = [...dem.entries()].filter(([, n]) => n > l.so).sort((a, b) => b[1] - a[1]);
      if (qua.length) bao(l, qua.slice(0, 3).map(([w, n]) => `"${w}" ${n} lần`).join(", "));
    }
  }
  return ra;
}

/** Soi caption bằng luật riêng của không gian đang chọn. */
export function soi(caption) {
  const { luat } = docLuat();
  return luat.length ? apDung(caption, luat) : [];
}

/** Cho giao diện: nội dung file thô + luật đã đọc được + lỗi cú pháp nếu có. */
export function choGiaoDien() {
  let text = "";
  try { text = fs.readFileSync(FILE(), "utf8"); } catch { /* chưa có file */ }
  const { luat, loi } = docLuat(text);
  return {
    text, file: "13-luat-caption.md", loi,
    luat: luat.map((l) => ({ ten: l.ten, kieu: l.kieu, muc: l.muc, loi: l.loi })),
    kieu: Object.entries(KIEU).map(([ma, v]) => ({ ma, ...v })),
    muc: Object.entries(MUC).map(([ma, v]) => ({ ma, ...v })),
  };
}

export function ghi(text) {
  const t = String(text || "").trim();
  if (!t) { try { fs.rmSync(FILE()); } catch { /* chưa có thì thôi */ } return { da_xoa: true, ...choGiaoDien() }; }
  ghiFile(FILE(), t.endsWith("\n") ? t : t + "\n");
  return { da_ghi: true, ...choGiaoDien() };
}

export const MAU = `# LUẬT CAPTION RIÊNG CỦA PAGE
# Mỗi luật là một "## tên-luật" rồi tới các dòng "khoá: giá trị".
# Kiểu: co_mat (cấm chữ) · thay_the (dùng chữ khác) · so_lan (quá số lần) · lap_lai (lặp chữ)
# Mức:  goi_y · canh_bao · chan   (chan = không cho đăng)

## xung-ho
kieu: thay_the
muc: canh_bao
loi: Page xưng "mình", không xưng "tôi"
thay: tôi => mình; chúng tôi => tụi mình

## khong-nhac-doi-thu
kieu: co_mat
muc: chan
loi: Không nhắc tên page/thương hiệu khác
tu: tên-page-khác-1, tên-page-khác-2

## lap-tu
kieu: lap_lai
muc: goi_y
loi: Một từ lặp quá nhiều, caption đang có mùi khuôn
so: 3
`;
