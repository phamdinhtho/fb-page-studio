// Chuỗi số liệu theo thời gian — CHỈ GHI THÊM, không bao giờ sửa dòng cũ.
//
// Vì sao tách khỏi frontmatter của bài: frontmatter chỉ giữ được số liệu MỚI NHẤT
// (mỗi lần đo là ghi đè), nên không trả lời được "bài này 7 ngày đầu lên view thế nào".
// Một dòng ở đây = một lần đo. Đo mỗi bài mỗi ngày, 500 bài/năm ≈ 1,8MB/năm.
import fs from "node:fs";
import path from "node:path";
import { rootDir, themDong } from "./core.mjs";

const FILE = () => path.join(rootDir(), "posts/so-lieu.jsonl");
const CHI_SO = ["xem", "reach", "like", "comment", "share"];

export function doc(post_id) {
  if (!fs.existsSync(FILE())) return [];
  const rows = fs.readFileSync(FILE(), "utf8").split("\n").filter(Boolean)
    .map((l) => { try { return JSON.parse(l); } catch { return null; } })
    .filter(Boolean);
  return post_id ? rows.filter((r) => r.post_id === post_id) : rows;
}

// Nhận cả 2 dạng: hàng của soSanh() và so_lieu trong frontmatter.
function chuanHoa(b) {
  return {
    post_id: b.post_id || b.id || null,
    ngay_dang: b.ngay_dang || b.ngay || null,
    loai: b.loai || null,
    xem: b.luot_xem ?? b.xem ?? null,
    reach: b.reach ?? null,
    like: b.like ?? 0,
    comment: b.comment ?? 0,
    share: b.share ?? 0,
  };
}

// Ghi một lần đo. Bỏ qua bài nào có số y hệt lần đo trước -> mở tab 10 lần/ngày
// cũng không làm phình file, mà vẫn bắt được đúng thời điểm số liệu thay đổi.
export function ghiDo(danhSach) {
  const cuoi = new Map();
  for (const r of doc()) cuoi.set(r.post_id, r); // dòng sau ghi đè dòng trước -> còn lại là mới nhất
  const luc = new Date().toISOString();
  let them = 0, bo_qua = 0;
  for (const raw of danhSach || []) {
    const d = chuanHoa(raw);
    if (!d.post_id) continue;
    const t = cuoi.get(d.post_id);
    if (t && CHI_SO.every((k) => t[k] === d[k])) { bo_qua++; continue; }
    themDong(FILE(), JSON.stringify({ ...d, luc }));
    them++;
  }
  return { da_ghi: them, khong_doi: bo_qua };
}

// Gom theo bài, kèm tuổi bài lúc đo -> vẽ được "view theo ngày tuổi", so bài với bài.
export function chuoi() {
  const theoBai = new Map();
  for (const r of doc()) {
    if (!theoBai.has(r.post_id)) {
      theoBai.set(r.post_id, { post_id: r.post_id, ngay_dang: r.ngay_dang, loai: r.loai, diem: [] });
    }
    const b = theoBai.get(r.post_id);
    if (!b.ngay_dang && r.ngay_dang) b.ngay_dang = r.ngay_dang;
    if (!b.loai && r.loai) b.loai = r.loai;
    b.diem.push({
      luc: r.luc,
      ngay_tuoi: b.ngay_dang ? +((new Date(r.luc) - new Date(b.ngay_dang)) / 864e5).toFixed(2) : null,
      xem: r.xem, reach: r.reach, like: r.like, comment: r.comment, share: r.share,
      tuong_tac: (r.like || 0) + (r.comment || 0) + (r.share || 0),
    });
  }
  const bai = [...theoBai.values()];
  for (const b of bai) b.diem.sort((x, y) => new Date(x.luc) - new Date(y.luc));
  bai.sort((a, b) => new Date(b.ngay_dang || 0) - new Date(a.ngay_dang || 0));
  return { bai, tong_lan_do: doc().length, file: "posts/so-lieu.jsonl" };
}
