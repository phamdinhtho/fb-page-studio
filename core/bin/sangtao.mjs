#!/usr/bin/env node
// Bộ chạy dây chuyền agent từ dòng lệnh — dùng cho cron / launchd / GitHub Actions.
//
//   node core/bin/sangtao.mjs reel     --chu-de "..." [--canh 4] [--giay 5] [--thu]
//   node core/bin/sangtao.mjs post     --chu-de "..." [--anh 2] [--thu]
//   node core/bin/sangtao.mjs podcast  --chu-de "..." [--phut 15] [--thu]
//   node core/bin/sangtao.mjs tiep     --id 2026-08-21-0600        # chạy tiếp hồ sơ gãy
//   node core/bin/sangtao.mjs lai      --id ... --buoc copywriter [--ghi-chu "..."]
//   node core/bin/sangtao.mjs ho-so    [--id ...]
//   node core/bin/sangtao.mjs nhan-vat --ten "Mai" --ta "20 tuổi, tóc ngắn, áo sơ mi xanh"
//   node core/bin/sangtao.mjs gia
//
// Thêm --kg <slug> để chạy trên không gian khác mà KHÔNG đổi con trỏ đang mở.
import { docDangKy, chonKhongGian } from "../lib/core.mjs";
import { uocGia, cauHinh, taoNhanVat, sinhAnh } from "../lib/sangtao.mjs";
import { chayWorkflow, chayLaiBuoc, dsHoSo, docHoSo, AGENTS } from "../lib/agents.mjs";

const argv = process.argv.slice(2);
const lenh = argv[0] || "gia";
const co = (t) => argv.includes(t);
const val = (t, mac) => {
  const i = argv.indexOf(t);
  return i >= 0 && argv[i + 1] && !argv[i + 1].startsWith("--") ? argv[i + 1] : mac;
};

const kg = val("--kg", null);
const cuoiCung = kg ? docDangKy().current : null;
if (kg) {
  chonKhongGian(kg);
  // Trả con trỏ về kể cả khi bị kill / SIGPIPE / timeout của cron — nếu không,
  // dashboard của chủ page sẽ mở ra ở sai không gian.
  let daTra = false;
  const tra = () => { if (!daTra && cuoiCung) { daTra = true; try { chonKhongGian(cuoiCung); } catch {} } };
  process.on("exit", tra);
  for (const sig of ["SIGINT", "SIGTERM", "SIGPIPE", "SIGHUP"]) process.on(sig, () => { tra(); process.exit(1); });
}

try {
  let r;
  switch (lenh) {
    case "reel":
      r = await chayWorkflow({ loai: "reel", chu_de: val("--chu-de"), so_shot: val("--canh"), giay_moi_shot: val("--giay"), thu: co("--thu") });
      break;
    case "post":
      r = await chayWorkflow({ loai: "post", chu_de: val("--chu-de"), so_shot: val("--anh"), thu: co("--thu") });
      break;
    case "podcast":
      r = await chayWorkflow({ loai: "podcast", chu_de: val("--chu-de"), phut: val("--phut"), thu: co("--thu") });
      break;
    case "tiep":
      r = await chayWorkflow({ id: val("--id"), loai: docHoSo(val("--id")).loai });
      break;
    case "lai":
      r = await chayLaiBuoc(val("--id"), val("--buoc"), { ghi_chu: val("--ghi-chu") });
      break;
    case "ho-so":
      r = val("--id") ? docHoSo(val("--id")) : dsHoSo().map((h) => ({
        id: h.id, loai: h.loai, xong: h.buoc?.ban_giao?.trang_thai === "xong",
        diem: h.dl?.kiem_duyet?.diem ?? null, vong: h.vong, chi_phi: h.chi_phi,
      }));
      break;
    case "nhan-vat":
      r = await taoNhanVat({ ten: val("--ten"), ta: val("--ta") });
      break;
    case "kiem-anh": {
      // Gọi thật nhà sinh ảnh đang chọn, bằng một prompt tối giản. Rẻ, và trả lời
      // được câu "key của tôi có chạy không" trước khi giao việc cho cả dây chuyền.
      const c = cauHinh();
      process.stdout.write(`Đang thử nhà "${c.nha_anh}"… `);
      const t0 = Date.now();
      const a = await sinhAnh({ prompt: "a single wooden chair in an empty room, 2D anime style, clean lineart" });
      const f = `/tmp/kiem-anh-${c.nha_anh}.jpg`;
      (await import("node:fs")).writeFileSync(f, a.bytes);
      r = {
        nha: a.nha, ok: true, bytes: a.bytes.length,
        giay: +((Date.now() - t0) / 1000).toFixed(1),
        url_cong_khai: a.url || null,
        lam_duoc_video: !!a.url,
        anh_luu_tai: f,
        ghi_chu: a.url ? "Có url công khai -> làm được cả POST và REEL."
          : "Không có url công khai -> làm được POST ảnh, KHÔNG làm được REEL video.",
      };
      break;
    }
    case "gia":
      r = {
        cau_hinh: cauHinh(),
        day_chuyen: AGENTS.map((a) => `${a.ma} — ${a.mo_ta}`),
        reel_4x5s: uocGia({ loai: "reel", so_shot: 4, giay_moi_shot: 5 }),
        post_2anh: uocGia({ loai: "post", so_shot: 2 }),
      };
      break;
    default:
      console.error(`Không rõ lệnh "${lenh}". Có: reel · post · podcast · tiep · lai · ho-so · nhan-vat · kiem-anh · gia`);
      process.exit(2);
  }
  console.log(JSON.stringify(r, null, 2));
} catch (e) {
  console.error("LỖI:", e.message);
  process.exitCode = 1;
}
