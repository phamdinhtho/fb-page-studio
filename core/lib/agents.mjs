// WORKFLOW NHIỀU AGENT — dây chuyền làm nội dung.
//
//   ý tưởng -> biên kịch -> hoạ sĩ -> dựng phim -> copywriter -> kiểm duyệt -> bàn giao
//                              ^                        |            |
//                              └────── vòng sửa ────────┴────────────┘
//
// Mỗi agent là một mắt xích có trạng thái riêng, ghi vào ho-so.json. Nhờ vậy:
//   · agent gãy giữa đường -> chạy lại ĐÚNG mắt xích đó, không làm lại từ đầu
//     (quan trọng: dựng phim là khâu đắt nhất, làm lại là mất tiền thật)
//   · agent kiểm duyệt bắt lỗi -> chỉ những mắt xích liên quan bị đánh dấu làm lại
//   · cron gọi được, dashboard gọi được, cùng một hồ sơ
//
// KHÔNG agent nào tự đăng. Bàn giao xong là dừng: khách bấm "Tự đăng" rồi
// "Đã đăng → ghi sổ" trong tab Quy trình (luật D23).
import fs from "node:fs";
import path from "node:path";
import { rootDir, ghiFile, lintCaption, isHardViolation } from "./core.mjs";
import { nhanUpload } from "./pipeline.mjs";
import * as N from "./sangtao.mjs";

const XUONG = () => path.join(rootDir(), "posts/drafts/anime");
const hoSoFile = (id) => path.join(XUONG(), id, "ho-so.json");
const nay = () => new Date().toISOString();

// ---------------------------------------------------------------- schema
const S_YTUONG = {
  type: "object", additionalProperties: false, required: ["y_tuong", "chon", "vi_sao"],
  properties: {
    y_tuong: {
      type: "array", description: "3 đến 5 ý tưởng khác nhau",
      items: {
        type: "object", additionalProperties: false, required: ["tieu_de", "mo_ta", "tru"],
        properties: {
          tieu_de: { type: "string" },
          mo_ta: { type: "string", description: "2-3 câu: chuyện gì xảy ra, vì sao người xem dừng lại" },
          tru: { type: "string", description: "Thuộc trụ nội dung nào trong 06-content-pillars.md" },
        },
      },
    },
    chon: { type: "integer", description: "Chỉ số (từ 0) của ý tưởng chọn làm hôm nay" },
    vi_sao: { type: "string", description: "Vì sao chọn cái đó — dựa vào trụ còn thiếu và bài đã đăng" },
  },
};

const S_KICHBAN = {
  type: "object", additionalProperties: false, required: ["tieu_de", "canh"],
  properties: {
    tieu_de: { type: "string", description: "Tên nội bộ, ngắn, dùng đặt tên file" },
    canh: {
      type: "array", description: "Các cảnh, đúng thứ tự, liền mạch thành một câu chuyện",
      items: {
        type: "object", additionalProperties: false, required: ["thu_tu", "anh_prompt", "chuyen_dong"],
        properties: {
          thu_tu: { type: "integer" },
          anh_prompt: { type: "string", description: "Prompt sinh ảnh, TIẾNG ANH, bố cục dọc 9:16, kết thúc bằng đúng câu style lock" },
          chuyen_dong: { type: "string", description: "Chuyển động cho image-to-video, TIẾNG ANH, ngắn gọn" },
        },
      },
    },
  },
};

const S_CAPTION = {
  type: "object", additionalProperties: false, required: ["caption"],
  properties: { caption: { type: "string", description: "Caption tiếng Việt đăng Facebook" } },
};

const S_DUYET = {
  type: "object", additionalProperties: false, required: ["dat", "diem", "nhan_xet", "van_de"],
  properties: {
    dat: { type: "boolean", description: "true nếu đủ chuẩn bàn giao cho khách" },
    diem: { type: "integer", description: "0-10" },
    nhan_xet: { type: "string" },
    van_de: {
      type: "array",
      items: {
        type: "object", additionalProperties: false, required: ["buoc", "mo_ta"],
        properties: {
          buoc: { type: "string", enum: ["bien_kich", "hoa_si", "copywriter"], description: "Mắt xích nào phải làm lại" },
          mo_ta: { type: "string", description: "Sai cái gì, sửa theo hướng nào" },
        },
      },
    },
  },
};

// ---------------------------------------------------------------- vai của từng agent
// Đây là "con người" của mỗi agent — câu định vai gửi lên đầu mỗi lượt gọi.
// Để ở đây thành dữ liệu, không chôn trong hàm, để giao diện đọc và hiện ra được.
export const VAI = {
  y_tuong: "Bạn là agent Ý TƯỞNG của một xưởng nội dung. Việc của bạn là tìm ý đáng làm, không phải ý an toàn.",
  bien_kich: "Bạn là agent BIÊN KỊCH. Bạn chia một ý tưởng thành các cảnh dựng được bằng máy.",
  copywriter: "Bạn là agent COPYWRITER. Bạn viết như người thật viết, không như máy.",
  kiem_duyet: "Bạn là agent KIỂM DUYỆT. Bạn là người khó tính cuối cùng trước khi bàn giao cho khách. "
    + "Mặc định là CHƯA ĐẠT, chỉ cho đạt khi thật sự không còn gì phải sửa.",
};

// ---------------------------------------------------------------- 7 agent
export const AGENTS = [
  {
    ma: "y_tuong", ten: "Ý tưởng", claude: true,
    mo_ta: "Đọc trụ nội dung còn thiếu và bài đã đăng, đề 3–5 ý rồi chọn 1",
    vai_goc: VAI.y_tuong, doc: ["06-content-pillars.md", "posts/_index.md", "00-RULES.md"], ra: "3–5 ý tưởng + ý được chọn + lý do",
    async chay(hs) {
      const daDang = (() => {
        try { return fs.readFileSync(path.join(rootDir(), "posts/_index.md"), "utf8").split("\n").slice(-40).join("\n"); }
        catch { return "(chưa có bài nào)"; }
      })();
      const r = await N.goiClaude({
        vai: vaiCua("y_tuong"), model: N.modelCua("y_tuong"),
        viec: `Đề 3–5 ý tưởng cho một bài ${hs.loai === "reel" ? "REEL hoạt hình 2D" : "POST ảnh hoạt hình 2D"}.\n\n`
          + `Chủ đề chủ page muốn: ${hs.chu_de || "(không chỉ định — tự chọn theo trụ còn thiếu)"}\n\n`
          + `Bài đã đăng gần đây (đừng lặp lại):\n${daDang}\n\n`
          + "Rồi chọn 1 ý làm hôm nay và nói vì sao.",
        schema: S_YTUONG, ten_tool: "de_y_tuong",
      });
      const chon = r.y_tuong[Math.min(r.chon ?? 0, r.y_tuong.length - 1)];
      return { ...r, da_chon: chon };
    },
  },
  {
    ma: "bien_kich", ten: "Biên kịch", claude: true,
    mo_ta: "Chia ý tưởng thành từng cảnh: tả hình + tả chuyển động",
    vai_goc: VAI.bien_kich, doc: ["01-identity.md (style lock)", "NHAN-VAT.md", "ý tưởng đã chọn"], ra: "danh sách cảnh: tả hình + tả chuyển động",
    async chay(hs) {
      const y = hs.dl.y_tuong.da_chon;
      const sua = hs.sua?.bien_kich;
      return N.goiClaude({
        vai: vaiCua("bien_kich"), model: N.modelCua("bien_kich"),
        viec: `Viết kịch bản ${hs.so_shot} cảnh cho: "${y.tieu_de}" — ${y.mo_ta}\n`
          + `Trụ: ${y.tru}\n\n`
          + `Mỗi cảnh ${hs.giay_moi_shot} giây. Tổng ${hs.so_shot * hs.giay_moi_shot} giây.\n`
          + `Mọi anh_prompt PHẢI kết thúc bằng đúng câu style lock này, không đổi một chữ:\n"${N.styleLock()}"\n\n`
          + (sua ? `LÀM LẠI — kiểm duyệt đã trả về vấn đề sau, phải sửa:\n${sua}\n\n` : "")
          + "Nhân vật đã có sheet trong sổ nhân vật thì gọi đúng tên, đừng tả lại tạo hình (luật B10).",
        schema: S_KICHBAN, ten_tool: "viet_kich_ban",
      });
    },
  },
  {
    ma: "hoa_si", ten: "Hoạ sĩ", claude: false,
    mo_ta: "Sinh keyframe từng cảnh, truyền character sheet vào để nhân vật không trôi",
    doc: ["kịch bản", "assets/bank/nhan-vat/ (character sheet)"], ra: "1 keyframe mỗi cảnh",
    async chay(hs, { dir }) {
      const refs = N.sheetNhanVat();
      const ra = [];
      let nha = null;
      for (const canh of hs.dl.bien_kich.canh) {
        const a = await N.sinhAnh({ prompt: canh.anh_prompt, refs });
        nha = a.nha;
        const f = path.join(dir, `keyframe-${canh.thu_tu}.jpg`);
        ghiFile(f, a.bytes);
        // url có thể null với nhà miễn phí — bước dựng phim cần url nên sẽ báo rõ
        ra.push({ thu_tu: canh.thu_tu, file: f, url: a.url });
      }
      return { keyframe: ra, dung_sheet: refs.length, nha };
    },
  },
  {
    ma: "dung_phim", ten: "Dựng phim", claude: false, chi_loai: "reel", dat_tien: true,
    mo_ta: "Image-to-video từng cảnh rồi ffmpeg ghép, chuẩn hoá 1080×1920",
    doc: ["keyframe", "chuyển động từng cảnh"], ra: "clip từng cảnh + 1 video ghép 1080×1920",
    async chay(hs, { dir }) {
      const clip = [];
      if (hs.dl.hoa_si.keyframe.some((k) => !k.url))
        throw new Error(`Keyframe sinh bằng "${hs.dl.hoa_si.nha}" nên không có url công khai, `
          + "mà bước image-to-video cần url. Không có nhà sinh video miễn phí nào thay được — "
          + "làm REEL thì phải nạp fal (SANGTAO_ANH_NHA=fal). Làm POST ảnh thì không cần bước này.");
      for (const kf of hs.dl.hoa_si.keyframe) {
        const canh = hs.dl.bien_kich.canh.find((c) => c.thu_tu === kf.thu_tu);
        const url = await N.sinhClip({ chuyen_dong: canh.chuyen_dong, anh_url: kf.url, giay: hs.giay_moi_shot });
        const f = path.join(dir, `canh-${kf.thu_tu}.mp4`);
        ghiFile(f, await N.taiVe(url));
        clip.push(f);
      }
      const out = path.join(dir, "ghep.mp4");
      ghiFile(out, N.ghepClip(clip));
      return { clip, video: out, MB: +(fs.statSync(out).size / 1048576).toFixed(2) };
    },
  },
  {
    ma: "copywriter", ten: "Copywriter", claude: true,
    mo_ta: "Viết caption đúng giọng, tự soi lint và tự sửa nếu vi phạm cứng",
    vai_goc: VAI.copywriter, doc: ["08-post-templates.md", "02-voice-and-tone.md", "kịch bản"], ra: "caption đã qua lint",
    async chay(hs) {
      const y = hs.dl.y_tuong.da_chon;
      const canh = hs.dl.bien_kich.canh.map((c) => `${c.thu_tu}. ${c.anh_prompt}`).join("\n");
      const sua = hs.sua?.copywriter;
      let viec = `Viết caption cho bài "${y.tieu_de}".\n\nNội dung video/ảnh gồm các cảnh:\n${canh}\n\n`
        + (sua ? `LÀM LẠI — kiểm duyệt trả về:\n${sua}\n\n` : "");

      for (let lan = 0; lan < 2; lan++) {
        const r = await N.goiClaude({
          vai: vaiCua("copywriter"), model: N.modelCua("copywriter"),
          viec, schema: S_CAPTION, ten_tool: "viet_caption",
        });
        const vp = lintCaption(r.caption);
        if (!vp.length) return { caption: r.caption, lint: [], sua_lan: lan };
        if (!isHardViolation(vp) || lan === 1) return { caption: r.caption, lint: vp, sua_lan: lan };
        // vi phạm CỨNG -> tự sửa một lần, đưa nguyên danh sách vi phạm vào
        viec += `Bản trước vi phạm luật CỨNG, viết lại:\n${vp.join("\n")}\n\n`;
      }
    },
  },
  {
    ma: "kiem_duyet", ten: "Kiểm duyệt", claude: true,
    mo_ta: "Xem thật keyframe bằng mắt máy, đối chiếu caption với hình, soi luật",
    vai_goc: VAI.kiem_duyet, doc: ["keyframe (xem bằng mắt máy)", "caption", "kết quả lint", "00-RULES.md"], ra: "điểm /10 + mắt xích phải làm lại",
    async chay(hs) {
      const anh_file = (hs.dl.hoa_si?.keyframe || []).slice(0, 6).map((k) => k.file);
      const vp = lintCaption(hs.dl.copywriter.caption);
      return N.goiClaude({
        vai: vaiCua("kiem_duyet"), model: N.modelCua("kiem_duyet"),
        viec: `Đây là ${anh_file.length} keyframe của bài "${hs.dl.bien_kich.tieu_de}".\n\n`
          + `Caption sẽ đăng:\n"""\n${hs.dl.copywriter.caption}\n"""\n\n`
          + `Lint tự động báo: ${vp.length ? vp.join(" · ") : "không vi phạm"}\n\n`
          + "Soi đúng 6 thứ:\n"
          + "1. Hình có khớp caption không — người xem đọc caption rồi xem hình có thấy lệch?\n"
          + "2. Nhân vật có nhất quán giữa các cảnh không (luật B10)?\n"
          + "3. Lỗi model: tay thừa ngón, chữ trong hình méo, vật thể dị dạng?\n"
          + "4. Caption có giọng AI không (luật C17)? Có dấu hiệu AI cho người đọc thấy chưa (luật A1)?\n"
          + "5. **NGUYÊN BẢN (luật E33) — soi khắt khe nhất ở đây.** Facebook hạ phân phối và "
          + "gỡ quyền kiếm tiền của nội dung bị xếp là sản xuất đại trà. Trả lời thẳng: bài này "
          + "có MỘT chi tiết nào chỉ có ở nó không — một món đồ, một câu kết, một việc nhân vật "
          + "làm mà bài khác không có? Nếu bài này thay tên đồ vật là thành bài bất kỳ khác, thì "
          + "nó là khuôn chung — CHƯA ĐẠT, và vấn đề thuộc bien_kich.\n"
          + "   Kèm theo: 4 cảnh có phải cùng một bộ góc quay lặp lại không (luật E33b)?\n"
          + "6. Có vi phạm luật nào khác của page không? Đặc biệt nhóm E: page có bị trông như "
          + "một tiệm thật (E30)? Món đồ có gợi tự hại / ma tuý / bệnh nan y (E34)?\n\n"
          + "Vấn đề nào thì ghi rõ mắt xích phải làm lại: bien_kich (kịch bản sai), "
          + "hoa_si (hình sai), copywriter (caption sai).",
        schema: S_DUYET, ten_tool: "duyet", anh_file,
      });
    },
  },
  {
    ma: "ban_giao", ten: "Bàn giao", claude: false,
    mo_ta: "Đổ vào inbox, khai nguồn AI, ghi phiếu — rồi dừng, chờ khách bấm Tự đăng",
    doc: ["toàn bộ hồ sơ"], ra: "file vào assets/inbox/ + .caption.md + .notes.md + phieu.md",
    async chay(hs, { dir }) {
      const c = N.cauHinh();
      const kb = hs.dl.bien_kich, cap = hs.dl.copywriter.caption, duyet = hs.dl.kiem_duyet;
      const ra = [];

      if (hs.loai === "reel") {
        ra.push(nhanUpload({
          ten_goc: `${kb.tieu_de}.mp4`, bytes: fs.readFileSync(hs.dl.dung_phim.video),
          boi_canh: kb.tieu_de, nguon: "ai", ai_model: c.fal_video, trong_khung: "khong_mat",
        }));
      } else {
        for (const kf of hs.dl.hoa_si.keyframe) {
          ra.push(nhanUpload({
            ten_goc: `${kb.tieu_de}-${kf.thu_tu}.jpg`, bytes: fs.readFileSync(kf.file),
            boi_canh: kb.tieu_de, nguon: "ai", ai_model: c.fal_anh, trong_khung: "khong_mat",
          }));
        }
      }

      const goc = ra[0].duong_dan;
      ghiFile(goc.replace(/\.[^.]+$/, ".caption.md"), cap.trim() + "\n");

      // .notes.md — bước 6 của quy trình đọc file này. ⚠ để dashboard hiện vàng.
      ghiFile(goc.replace(/\.[^.]+$/, ".notes.md"), [
        `# ${kb.tieu_de} — dây chuyền agent`, "",
        "⚠ CHƯA NGƯỜI NÀO XEM BẰNG MẮT. Luật D23: mở xem hết rồi mới được đăng.",
        "⚠ Luật A1: bật nhãn AI của Facebook trước khi đăng.", "",
        `Agent kiểm duyệt cho ${duyet.diem}/10 — ${duyet.dat ? "ĐẠT" : "CHƯA ĐẠT"}`,
        `Nhận xét: ${duyet.nhan_xet}`,
        ...(duyet.van_de || []).map((v) => `  · còn vướng [${v.buoc}]: ${v.mo_ta}`), "",
        "Video/ảnh ĐÁNG LẼ thể hiện các cảnh sau — đối chiếu lại:", "",
        ...kb.canh.map((k) => `${k.thu_tu}. ${k.anh_prompt}\n   chuyển động: ${k.chuyen_dong}`),
      ].join("\n") + "\n");

      // phiếu: giữ lịch sử CHỮ (media đã bị .gitignore chặn)
      const phieu = path.join(dir, "phieu.md");
      ghiFile(phieu, [
        `# ${kb.tieu_de}`, "",
        `- hồ sơ: \`${hs.id}\``, `- loại: ${hs.loai}`, `- ngày: ${new Date().toLocaleString("vi-VN")}`,
        `- ý tưởng chọn: ${hs.dl.y_tuong.da_chon.tieu_de} (trụ ${hs.dl.y_tuong.da_chon.tru})`,
        `- vì sao: ${hs.dl.y_tuong.vi_sao}`,
        `- kiểm duyệt: ${duyet.diem}/10 ${duyet.dat ? "đạt" : "chưa đạt"}`,
        `- vòng sửa: ${hs.vong}`, `- chi phí: $${hs.chi_phi.toFixed(3)}`, "",
        "## Caption", "", cap, "",
        "## Cảnh", "",
        ...kb.canh.flatMap((k) => [`**${k.thu_tu}.** ${k.anh_prompt}`, `> ${k.chuyen_dong}`, ""]),
        "## Ý tưởng đã loại", "",
        ...hs.dl.y_tuong.y_tuong.filter((_, i) => i !== hs.dl.y_tuong.chon)
          .map((y) => `- ~~${y.tieu_de}~~ — ${y.mo_ta}`),
      ].join("\n") + "\n");

      return {
        file: ra.map((r) => ({ ten: r.ten, duong_dan: r.duong_dan, MB: r.MB })),
        phieu,
        khach_lam_gi: [
          "Mở tab Quy trình — file đã nằm sẵn trong inbox",
          "Xem hết video/ảnh, đối chiếu với .notes.md (luật D23)",
          "Bấm Copy caption + Mở file, đăng trên app Facebook, GẮN NHẠC, BẬT NHÃN AI",
          "Quay lại bấm \"Đã tự đăng → ghi lại\", dán link — hệ thống tự ghi sổ",
        ],
      };
    },
  },
];

// ---- vai sửa được: mỗi không gian giữ bản riêng trong 11-vai-agent.md ----
// Đổi tính cách agent thì sửa file này (hoặc sửa trong tab Nhân sự), không sửa code.
const VAI_FILE = () => path.join(rootDir(), "11-vai-agent.md");

function docVaiFile() {
  const o = {};
  let t = "";
  try { t = fs.readFileSync(VAI_FILE(), "utf8"); } catch { return o; }
  for (const khoi of t.split(/^## +/m).slice(1)) {
    const nl = khoi.indexOf("\n");
    const ma = khoi.slice(0, nl < 0 ? khoi.length : nl).trim();
    const than = (nl < 0 ? "" : khoi.slice(nl + 1)).trim();
    if (ma && than) o[ma] = than;
  }
  return o;
}

/** Vai đang dùng thật của một agent: bản chủ page sửa nếu có, không thì bản mặc định. */
export function vaiCua(ma) {
  return docVaiFile()[ma] || VAI[ma] || "";
}

/** Ghi lại vai. Truyền text rỗng = trả về bản mặc định. */
export function ghiVai(ma, text) {
  if (!VAI[ma]) throw new Error(`agent "${ma}" không dùng Claude nên không có vai`);
  const cur = docVaiFile();
  if (String(text || "").trim()) cur[ma] = String(text).trim(); else delete cur[ma];
  const dong = ["# VAI CỦA CÁC AGENT", "",
    "Sửa ở đây là đổi tính cách agent — không cần sửa code. Xoá một mục là trả về bản mặc định.",
    "Mỗi mục là một `## <mã agent>` rồi tới câu định vai.", ""];
  for (const [k, v] of Object.entries(cur)) dong.push(`## ${k}`, "", v, "");
  if (Object.keys(cur).length) ghiFile(VAI_FILE(), dong.join("\n"));
  else { try { fs.rmSync(VAI_FILE()); } catch {} }
  return { ma, da_sua: !!cur[ma], vai: vaiCua(ma) };
}

/** Danh sách nhân sự cho giao diện. */
export function dsNhanSu() {
  const c = N.cauHinh();
  const sua = docVaiFile();
  return AGENTS.map((a) => ({
    ma: a.ma, ten: a.ten, mo_ta: a.mo_ta, doc: a.doc || [], ra: a.ra || null,
    dat_tien: !!a.dat_tien, chi_loai: a.chi_loai || null,
    dung: a.claude ? N.modelCua(a.ma) : a.ma === "hoa_si" ? c.fal_anh
      : a.ma === "dung_phim" ? `${c.fal_video} + ffmpeg` : "cục bộ, không gọi API",
    model: a.claude ? N.modelCua(a.ma) : null,
    model_mac_dinh: a.claude ? (N.MODEL_MAC_DINH[a.ma] || c.model) : null,
    he_so_gia: a.claude ? N.heSoModel(N.modelCua(a.ma)) : null,
    claude: !!a.claude,
    vai: a.claude ? vaiCua(a.ma) : null,
    vai_goc: a.vai_goc || null,
    da_sua: !!sua[a.ma],
  }));
}

const TIM = (ma) => AGENTS.find((a) => a.ma === ma);
// làm lại mắt xích nào thì những mắt xích ăn theo cũng phải làm lại
const PHU_THUOC = { bien_kich: ["hoa_si", "dung_phim"], hoa_si: ["dung_phim"], copywriter: [] };

// ---------------------------------------------------------------- hồ sơ
export function dsHoSo() {
  let ds = [];
  try { ds = fs.readdirSync(XUONG()); } catch { return []; }
  return ds.map((id) => { try { return docHoSo(id); } catch { return null; } })
    .filter(Boolean).sort((a, b) => (a.tao_luc < b.tao_luc ? 1 : -1));
}

export function docHoSo(id) {
  return JSON.parse(fs.readFileSync(hoSoFile(id), "utf8"));
}

function luuHoSo(hs) {
  hs.cap_nhat = nay();
  ghiFile(hoSoFile(hs.id), JSON.stringify(hs, null, 2) + "\n");
  return hs;
}

export function xoaHoSo(id) {
  fs.rmSync(path.join(XUONG(), id), { recursive: true, force: true });
  return { da_xoa: id };
}

function taoHoSo({ loai, chu_de, so_shot, giay_moi_shot }) {
  const g = N.uocGia({ loai, so_shot, giay_moi_shot });
  const d = new Date();
  const goc = `${d.toISOString().slice(0, 10)}-${String(d.getHours()).padStart(2, "0")}${String(d.getMinutes()).padStart(2, "0")}`;
  let id = goc, i = 2;
  while (fs.existsSync(path.join(XUONG(), id))) id = `${goc}-${i++}`;
  fs.mkdirSync(path.join(XUONG(), id), { recursive: true });
  const hs = {
    id, loai, chu_de: chu_de || null, so_shot: g.so_shot, giay_moi_shot: g.giay_moi_shot,
    tao_luc: nay(), cap_nhat: nay(), vong: 0, lan_dung_phim: 0, chi_phi: 0,
    uoc_gia: g, buoc: {}, dl: {}, sua: {},
  };
  for (const a of AGENTS) {
    hs.buoc[a.ma] = { trang_thai: a.chi_loai && a.chi_loai !== loai ? "bo_qua" : "cho" };
  }
  return luuHoSo(hs);
}

// ---------------------------------------------------------------- bộ chạy
// Bậc giá theo cache: mắt xích Claude ĐẦU TIÊN của hồ sơ phải dựng cache bộ luật,
// những mắt xích sau đọc lại cache nên rẻ đi ~10 lần.
function giaBuoc(hs, ma) {
  const c = N.cauHinh();
  if (TIM(ma).claude) {
    const da_goi = AGENTS.filter((a) => a.claude && hs.buoc[a.ma]?.trang_thai === "xong").length;
    const goc = da_goi === 0 ? c.gia_agent_dau : c.gia_agent_sau;
    return +(goc * N.heSoModel(N.modelCua(ma))).toFixed(4);
  }
  if (ma === "hoa_si") return hs.so_shot * c.gia_anh;
  if (ma === "dung_phim") return hs.so_shot * hs.giay_moi_shot * c.gia_giay;
  return 0;
}

async function chayBuoc(hs, ma) {
  const a = TIM(ma);
  const dir = path.join(XUONG(), hs.id);
  const t0 = Date.now();
  hs.buoc[ma] = { trang_thai: "dang_chay", bat_dau: nay() };
  luuHoSo(hs);
  const giay = () => +((Date.now() - t0) / 1000).toFixed(1);
  try {
    const kq = await a.chay(hs, { dir });
    hs.dl[ma] = kq;
    const gia = giaBuoc(hs, ma);
    hs.chi_phi = +(hs.chi_phi + gia).toFixed(3);
    if (ma === "dung_phim") hs.lan_dung_phim++;
    hs.buoc[ma] = { trang_thai: "xong", bat_dau: new Date(t0).toISOString(), luc: nay(), giay: giay(),
      chi_phi: gia,
      // Agent SDK báo lại chi phí thật + tín hiệu tính tiền -> giữ vào hồ sơ để có
      // dấu vết, ngày nào Anthropic đổi sang trừ credit là thấy ngay ở đây.
      chi_phi_that: kq?._chi_phi_usd ?? null,
      kenh: kq?._kenh ?? null,
      model: kq?._model ?? null,
      tin_hieu_tinh_tien: kq?._tin_hieu?.length ? kq._tin_hieu : null };
  } catch (e) {
    hs.buoc[ma] = { trang_thai: "loi", bat_dau: new Date(t0).toISOString(), luc: nay(), giay: giay(), loi: e.message };
    luuHoSo(hs);
    throw e;
  }
  return luuHoSo(hs);
}

/**
 * Chạy dây chuyền. Gọi lại nhiều lần là an toàn — mắt xích nào "xong" thì bỏ qua,
 * nên agent gãy giữa đường chỉ cần gọi lại là chạy tiếp từ đúng chỗ gãy.
 */
export async function chayWorkflow({ loai = "reel", chu_de, so_shot, giay_moi_shot, id, thu = false } = {}) {
  if (!["post", "reel"].includes(loai)) throw new Error(`loai phải là "post" hoặc "reel", nhận "${loai}"`);
  const c = N.cauHinh();
  const g = N.uocGia({ loai, so_shot, giay_moi_shot });

  if (thu || !c.san_sang) {
    return {
      thu: true, loai, chu_de: chu_de || null, gia: g, thieu: c.thieu,
      day_chuyen: AGENTS.filter((a) => !a.chi_loai || a.chi_loai === loai).map((a) => ({
        ma: a.ma, ten: a.ten, mo_ta: a.mo_ta,
        dung: a.claude ? `Claude ${c.model}` : a.ma === "hoa_si" ? c.fal_anh : a.ma === "dung_phim" ? `${c.fal_video} + ffmpeg` : "cục bộ",
        chi_phi: a.claude ? c.gia_agent : a.ma === "hoa_si" ? +(g.so_shot * c.gia_anh).toFixed(3)
          : a.ma === "dung_phim" ? +g.chi_tiet.video.toFixed(3) : 0,
      })),
      ghi_chu: c.san_sang ? "Chạy thử — chưa gọi API, chưa tiêu đồng nào."
        : "CHƯA CHẠY THẬT ĐƯỢC — còn thiếu cấu hình ở trên.",
    };
  }
  if (g.vuot_tran) throw new Error(`Ước $${g.tong_usd}, vượt trần $${g.tran_ngay}/ngày. Giảm số cảnh hoặc nâng SANGTAO_TRAN_NGAY.`);

  let hs = id ? docHoSo(id) : taoHoSo({ loai, chu_de, so_shot, giay_moi_shot });

  for (let an_toan = 0; an_toan < 40; an_toan++) {
    const ke = AGENTS.find((a) => hs.buoc[a.ma].trang_thai === "cho" || hs.buoc[a.ma].trang_thai === "loi");
    if (!ke) break;
    hs = await chayBuoc(hs, ke.ma);

    // kiểm duyệt trả CHƯA ĐẠT -> đánh dấu làm lại đúng mắt xích liên quan
    if (ke.ma === "kiem_duyet") {
      const d = hs.dl.kiem_duyet;
      if (d.dat || hs.vong >= c.vong_sua_toi_da) continue;
      const lam_lai = new Set();
      for (const v of d.van_de || []) {
        lam_lai.add(v.buoc);
        for (const sau of PHU_THUOC[v.buoc] || []) lam_lai.add(sau);
        hs.sua[v.buoc] = (hs.sua[v.buoc] ? hs.sua[v.buoc] + "\n" : "") + v.mo_ta;
      }
      // dựng phim là khâu đắt nhất: chỉ cho máy tự làm lại MỘT lần
      if (lam_lai.has("dung_phim") && hs.lan_dung_phim >= 1) {
        hs.dl.kiem_duyet.ghi_chu_he_thong =
          "Kiểm duyệt muốn dựng lại video, nhưng đã dựng 1 lần rồi. Dừng tự sửa để không đốt tiền — "
          + "bàn giao kèm nhận xét, chủ page tự quyết có chạy lại hay không.";
        luuHoSo(hs);
        continue;
      }
      if (!lam_lai.size) continue;
      hs.vong++;
      for (const ma of lam_lai) if (hs.buoc[ma].trang_thai !== "bo_qua") hs.buoc[ma] = { trang_thai: "cho" };
      hs.buoc.kiem_duyet = { trang_thai: "cho" };
      luuHoSo(hs);
    }
  }

  return {
    da_xong: hs.buoc.ban_giao.trang_thai === "xong",
    id: hs.id, loai: hs.loai, vong: hs.vong, chi_phi: hs.chi_phi,
    tieu_de: hs.dl.bien_kich?.tieu_de, caption: hs.dl.copywriter?.caption,
    kiem_duyet: hs.dl.kiem_duyet, ban_giao: hs.dl.ban_giao,
    buoc: AGENTS.map((a) => ({ ma: a.ma, ten: a.ten, ...hs.buoc[a.ma] })),
  };
}

/** Chạy lại đúng một mắt xích (và những mắt xích ăn theo), rồi đi tiếp. */
export async function chayLaiBuoc(id, ma, { ghi_chu } = {}) {
  const hs = docHoSo(id);
  if (!hs.buoc[ma]) throw new Error(`không có mắt xích "${ma}"`);
  if (ghi_chu) hs.sua[ma] = ghi_chu;
  hs.buoc[ma] = { trang_thai: "cho" };
  for (const sau of PHU_THUOC[ma] || []) if (hs.buoc[sau]?.trang_thai !== "bo_qua") hs.buoc[sau] = { trang_thai: "cho" };
  for (const sau of ["kiem_duyet", "ban_giao"]) hs.buoc[sau] = { trang_thai: "cho" };
  luuHoSo(hs);
  return chayWorkflow({ id, loai: hs.loai });
}
