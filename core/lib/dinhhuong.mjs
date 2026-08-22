// ĐỊNH HƯỚNG PAGE — mỗi không gian giữ bản riêng ở 12-dinh-huong.md.
//
// Vì sao cần: lint ở core.mjs chỉ soi CÂU CHỮ (giọng AI, từ bán hàng, luật rượu).
// Nó không biết bài đang nói về CHỦ ĐỀ gì, nên một bài đúng giọng nhưng lệch hẳn
// khỏi việc của page vẫn qua lint sạch. Chuyện đã xảy ra thật: bài hướng dẫn bật
// kiếm tiền Facebook ngày 21/08 lint 0 vi phạm trong khi page là blog quán bar.
//
// File này là thứ chặn khoảng trống đó: nó đi vào system prompt của MỌI agent Claude
// (qua nenLuat ở sangtao.mjs), và agent kiểm duyệt phải đối chiếu bài với nó.
//
// Chủ page bỏ trống thì agent tự soạn một bản nháp từ các file luật đã có, rồi chủ
// page sửa lại cho đúng ý. Bản chủ page sửa luôn thắng.
import fs from "node:fs";
import path from "node:path";
import { rootDir, ghiFile } from "./core.mjs";

const FILE = () => path.join(rootDir(), "12-dinh-huong.md");

// Thứ tự ở đây quyết định thứ tự hiện trên giao diện và trong prompt.
export const MUC = [
  { ma: "muc_dich", ten: "Page này để làm gì",
    goi_y: "Một hai câu. Page tồn tại để làm gì, người đọc được gì khi theo dõi." },
  { ma: "nguoi_doc", ten: "Viết cho ai",
    goi_y: "Tuổi, nơi ở, mối quan tâm. Càng hẹp càng dễ viết đúng." },
  { ma: "duoc_dang", ten: "Chủ đề ĐƯỢC đăng",
    goi_y: "Mỗi dòng một chủ đề. Đây là hàng rào ngoài của page." },
  { ma: "khong_dang", ten: "Chủ đề KHÔNG đăng",
    goi_y: "Mỗi dòng một chủ đề. Phần quan trọng nhất — agent dựa vào đây để chặn bài lệch." },
  { ma: "ghi_chu", ten: "Ghi chú thêm", goi_y: "Tuỳ chọn. Thứ không xếp được vào ô nào ở trên." },
];
const LA_MUC = new Set(MUC.map((m) => m.ma));

/** Đọc file thành { ma: nội dung }. Không có file thì trả về object rỗng. */
export function doc() {
  const o = {};
  let t = "";
  try { t = fs.readFileSync(FILE(), "utf8"); } catch { return o; }
  for (const khoi of t.split(/^## +/m).slice(1)) {
    const nl = khoi.indexOf("\n");
    const ma = khoi.slice(0, nl < 0 ? khoi.length : nl).trim();
    // ghi() chèn một dòng <!-- tên mục --> cho người sửa file tay dễ đọc. Phải bóc ra
    // ở đây, không thì nó thành nội dung: đọc-rồi-lưu một vòng là comment nhân đôi,
    // và cả nó lẫn bản nhân đôi đều chui vào prompt của agent.
    const than = (nl < 0 ? "" : khoi.slice(nl + 1)).replace(/^\s*<!--[\s\S]*?-->\s*/, "").trim();
    if (LA_MUC.has(ma) && than) o[ma] = than;
  }
  return o;
}

/** Có ít nhất một mục có chữ hay chưa. */
export const daCo = () => Object.keys(doc()).length > 0;

/** Ghi lại. Mục nào để trống thì bị xoá khỏi file; trống hết thì xoá luôn file. */
export function ghi(obj = {}) {
  const cur = {};
  for (const { ma } of MUC) {
    const v = String(obj[ma] ?? "").trim();
    if (v) cur[ma] = v;
  }
  if (!Object.keys(cur).length) {
    try { fs.rmSync(FILE()); } catch { /* chưa có thì thôi */ }
    return { da_ghi: false, da_xoa: true, dinh_huong: {} };
  }
  const dong = ["# ĐỊNH HƯỚNG PAGE", "",
    "File này đi thẳng vào system prompt của mọi agent Claude trong xưởng.",
    "Sửa ở đây (hoặc ở tab Hồ sơ page) là đổi việc agent được phép làm — không cần sửa code.",
    "Mỗi mục là một `## <mã mục>` rồi tới nội dung.", ""];
  for (const { ma, ten } of MUC) {
    if (cur[ma]) dong.push(`## ${ma}`, "", `<!-- ${ten} -->`, cur[ma], "");
  }
  ghiFile(FILE(), dong.join("\n"));
  return { da_ghi: true, file: FILE(), dinh_huong: cur };
}

/**
 * Khối chữ chèn vào đầu bộ luật. Trả về "" khi chưa khai gì — không bịa ra hàng rào
 * giả, vì hàng rào giả còn tệ hơn không có: agent sẽ tự tin chặn/không chặn sai.
 */
export function choPrompt() {
  const d = doc();
  if (!Object.keys(d).length) return "";
  const phan = MUC.filter((m) => d[m.ma]).map((m) => `## ${m.ten}\n${d[m.ma]}`);
  return "# ĐỊNH HƯỚNG PAGE\n"
    + "Đây là hàng rào chủ đề của page. Bài lệch khỏi đây là hỏng, kể cả khi câu chữ "
    + "đúng giọng và không phạm luật nào khác.\n\n"
    + phan.join("\n\n");
}

/** Cho giao diện: danh sách mục kèm nội dung đang có. */
export function choGiaoDien() {
  const d = doc();
  return { da_co: Object.keys(d).length > 0, file: "12-dinh-huong.md",
    muc: MUC.map((m) => ({ ...m, noi_dung: d[m.ma] || "" })) };
}
