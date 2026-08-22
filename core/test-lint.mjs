#!/usr/bin/env node
// Chạy: node mcp/test-lint.mjs
// Kiểm bộ lint sau mỗi lần sửa luật trong lib/core.mjs.
import { lintCaption, isHardViolation } from "./lib/core.mjs";

const PHAI_CHAN = [
  ["Uong toi ben di moi nguoi, quan nay bao nhieu cung het", "H46"],
  ["Tối nay uống tới bến, không say không về nha cả nhà", "H46"],
  ["Uống xong tự lái về cũng có 15 phút thôi", "H48"],
  ["Mấy bạn cấp 3 mà vô đây là bay liền", "H45"],
  ["Bạn mình say mèm gục trên bàn luôn", "H47"],
  ["Quán đang free flow, mua 1 tặng 1 đồ uống nha", "H49"],
  ["Quán này có bóng cười nữa", "H54"],
  ["Phục vụ dở lắm, chờ 20 phút", "H52"],
  ["Ai can tai lieu thi inbox minh nha", "A9"],
  ["Ai cần tài liệu thì inbox mình nha", "A9"],
  ["5 buoc de thanh cong", "listicle"],
  ["Nghiên cứu cho thấy 90% người thành công đều làm vậy", "G3"],
  ["Cam ket ap dung la het stress", "G42/A4"],
];

const PHAI_SACH = [
  "Gọi một ly gin tonic rồi ngồi ngoài ban công. Nhạc vừa đủ, nói chuyện được. Về gọi xe, để xe ở nhà từ chiều.",
  "Khuya rồi mà vẫn còn chỗ ăn như vầy thì khó mà về sớm.",
  "Quán nhỏ, nhạc vừa, hai người ngồi nói chuyện được. Một buổi tầm 250k. Mình sẽ quay lại.",
  "Cần mang theo sạc dự phòng, tại về khuya hay phải gọi xe mà điện thoại thì hết pin.",
  "Cô Bảy hỏi sao về khuya z con. Con đi làm về mà cô.",
  "Mình uống được có một ly là hết ngưỡng, nên hay là người tỉnh nhất bàn.",
  "Nhạc to quá, mình không nói chuyện được nên ra ngoài ngồi.",
  "Mưa, đứng trước cửa quán chờ xe 15 phút. Xe tới thì mưa tạnh.",
  "Con mèo ngồi chờ ở cửa, 1 giờ sáng vẫn chưa ngủ.",
  "Quán mời mình tới, nên nói trước cho mọi người biết.",
  "Ra quán lúc 6h40, chú Tám nói hết đá. Ngồi uống cà phê nóng trong khi ngoài kia 32 độ.",
  // Từ khoá bán hàng nằm LỌT TRONG chữ khác. Thiếu \b thì /ebook/ khớp vào giữa
  // "facEBOOK" -> mọi caption nhắc Facebook đều thành vi phạm CỨNG A9, force không bỏ được.
  "Cách bật kiếm tiền Facebook ở Việt Nam, mình ghi lại đúng những gì mình làm.",
  "Đứng ở border quán chờ xe, bên trong đang mở nhạc worship gì đó.",
];

let sai = 0;
console.log("PHẢI BỊ CHẶN");
for (const [t, mong] of PHAI_CHAN) {
  const w = lintCaption(t);
  const dat = w.some((x) => x.includes(mong));
  if (!dat) sai++;
  console.log(`  ${dat ? "✓" : "✗ LỌT"} ${mong.padEnd(9)}${isHardViolation(w) ? "CỨNG " : "     "}${t.slice(0, 44)}`);
}
console.log("\nPHẢI SẠCH (dương tính giả)");
for (const t of PHAI_SACH) {
  const w = lintCaption(t);
  if (w.length) { sai++; console.log(`  ✗ ${w.join(" | ")}\n      ${t.slice(0, 60)}`); }
  else console.log(`  ✓ ${t.slice(0, 60)}`);
}
const tong = PHAI_CHAN.length + PHAI_SACH.length;
console.log(`\n${sai ? `❌ ${sai}/${tong} sai` : `✅ ${tong}/${tong} đúng`}`);
process.exit(sai ? 1 : 0);
