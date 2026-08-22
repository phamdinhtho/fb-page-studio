// Test luật caption riêng của page (lib/luatcaption.mjs).
// Chạy: node core/test-luat-rieng.mjs
//
// Test apDung() với bộ luật dựng sẵn trong bộ nhớ, KHÔNG đụng 13-luat-caption.md của
// không gian thật — test không được phép sửa dữ liệu của người dùng.
import { docLuat, apDung, DAU_CHAN } from "./lib/luatcaption.mjs";

const NGUON = `
## xung-ho
kieu: thay_the
muc: canh_bao
loi: Page xưng "mình", không xưng "tôi"
thay: tôi => mình; chúng tôi => tụi mình

## cam-doi-thu
kieu: co_mat
muc: chan
loi: Không nhắc page khác
tu: quán ABC

## nhau-ca-khong-dau
kieu: co_mat
muc: canh_bao
loi: Cấm rủ nhậu
bo_dau: co
tu: nhậu

## nhac-quan-nhieu-lan
kieu: so_lan
muc: canh_bao
loi: Nhắc "quán" quá nhiều
tu: quán
so: 2

## lap-tu
kieu: lap_lai
muc: goi_y
loi: Lặp chữ, caption có mùi khuôn
so: 2
`;

const { luat, loi: loiCuPhap } = docLuat(NGUON);

// [caption, tên luật phải dính (null = phải sạch), có phải mức chặn không]
const CA = [
  // Cái bẫy chính của tiếng Việt: bỏ dấu thì tối/tôi/tồi/tới dồn làm một.
  // Luật cấm "tôi" KHÔNG được bắt "Tối nay".
  ["Tối nay ra ngoài uống nước, ngồi một chút rồi về.", null, false],
  ["Tối qua tôi ghé chỗ cũ.", "xung-ho", false],
  ["Chúng tôi ngồi tới khuya.", "xung-ho", false],

  // Ranh giới từ: "quán ABCD" không phải "quán ABC".
  ["Ghé quán ABC chơi.", "cam-doi-thu", true],
  ["Ghé quán ABCD chơi.", null, false],

  // bo_dau: co -> bắt cả kiểu gõ không dấu. Đổi lại là bắt rộng ("nhau" cũng dính),
  // nên khoá này phải tự khai chứ không bật sẵn.
  ["Rủ nhau đi nhậu nè", "nhau-ca-khong-dau", false],
  ["Ru nhau di nhau ne", "nhau-ca-khong-dau", false],

  ["Quán này quán kia rồi lại quán nọ.", "nhac-quan-nhieu-lan", false],
  ["Ngồi ngồi ngồi mãi ở đây.", "lap-tu", false],
];

let sai = 0;
console.log("LUẬT ĐỌC ĐƯỢC");
console.log("  " + luat.map((l) => `${l.ten}(${l.kieu}/${l.muc}${l.bo_dau ? "/bỏ dấu" : ""})`).join("  "));
if (loiCuPhap.length) { sai++; console.log("  ✗ không được có lỗi cú pháp:", loiCuPhap); }

console.log("\nSOI CAPTION");
for (const [t, mong, chanMong] of CA) {
  const v = apDung(t, luat);
  const dinh = v.length > 0;
  const chan = v.some((x) => x.includes(DAU_CHAN));
  const dungLuat = mong ? v.some((x) => x.includes(`[luật riêng: ${mong}]`)) : !dinh;
  const dungChan = chan === chanMong;
  const ok = dungLuat && dungChan;
  if (!ok) sai++;
  console.log(`  ${ok ? "✓" : "✗"} ${(chan ? "CHẶN" : dinh ? "báo " : "sạch").padEnd(5)}${mong ? `[${mong}]`.padEnd(22) : "[sạch]".padEnd(22)}${t.slice(0, 42)}`);
  if (!ok) for (const x of v) console.log("        · " + x);
}

// Luật hỏng phải bị bỏ qua và báo rõ, không được làm chết cả bộ soi.
console.log("\nLUẬT HỎNG");
const hong = docLuat(`
## thieu-kieu
muc: chan
loi: x

## kieu-la
kieu: khong-ton-tai
loi: x

## thieu-tu
kieu: co_mat
loi: x
`);
const mongLoi = 3;
const okHong = hong.luat.length === 0 && hong.loi.length === mongLoi;
if (!okHong) sai++;
console.log(`  ${okHong ? "✓" : "✗"} bỏ qua ${3 - hong.luat.length}/3 luật hỏng, báo ${hong.loi.length}/${mongLoi} lỗi`);
for (const l of hong.loi) console.log("      · " + l);

const tong = CA.length + 2;
console.log(`\n${sai ? `❌ ${sai}/${tong} sai` : `✅ ${tong}/${tong} đúng`}`);
process.exit(sai ? 1 : 0);
