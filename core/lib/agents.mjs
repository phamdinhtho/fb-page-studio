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
import * as DH from "./dinhhuong.mjs";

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

const S_KICHBAN_PODCAST = {
  type: "object", additionalProperties: false, required: ["tieu_de", "doan"],
  properties: {
    tieu_de: { type: "string", description: "Tên nội bộ, ngắn, dùng đặt tên file" },
    doan: {
      type: "array", description: "Các đoạn của tập podcast, đúng thứ tự",
      items: {
        type: "object", additionalProperties: false,
        required: ["thu_tu", "tieu_de_doan", "loi_doc", "anh_prompt"],
        properties: {
          thu_tu: { type: "integer" },
          tieu_de_doan: { type: "string", description: "Tên đoạn, ngắn — dùng làm mốc chương YouTube" },
          loi_doc: { type: "string", description: "LỜI ĐỌC tiếng Việt, viết để NGHE không phải để đọc: câu ngắn, không gạch đầu dòng, không dấu ngoặc, không ký hiệu. Số viết thành chữ" },
          anh_prompt: { type: "string", description: "Prompt sinh ảnh cho đoạn này, TIẾNG ANH, ngang 16:9, kết thúc bằng đúng câu style lock" },
        },
      },
    },
  },
};

const S_YOUTUBE = {
  type: "object", additionalProperties: false, required: ["tieu_de_youtube", "mo_ta"],
  properties: {
    tieu_de_youtube: { type: "string", description: "Tiêu đề YouTube, tối đa 100 ký tự, tiếng Việt, không clickbait" },
    mo_ta: { type: "string", description: "Mô tả YouTube. Hai ba câu giới thiệu, rồi để nguyên dòng [MOC_CHUONG] để hệ thống chèn mốc chương, rồi dòng nhãn AI" },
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
      if (hs.loai === "podcast") {
        const c = N.cauHinh();
        const tong_chu = Math.round(hs.phut * c.chu_moi_phut);
        const so_doan = Math.min(8, Math.max(3, Math.round(hs.phut / 2.5)));
        return N.goiClaude({
          vai: vaiCua("bien_kich"), model: N.modelCua("bien_kich"),
          viec: `Viết kịch bản một tập PODCAST dài ${hs.phut} phút cho: "${y.tieu_de}" — ${y.mo_ta}\n`
            + `Trụ: ${y.tru}\n\n`
            + `NGÂN SÁCH CHỮ: tổng khoảng ${tong_chu} chữ, chia thành ${so_doan} đoạn `
            + `(mỗi đoạn ~${Math.round(tong_chu / so_doan)} chữ). Máy đọc ${c.chu_moi_phut} chữ/phút `
            + `nên viết đủ chữ mới đủ thời lượng — viết thiếu là tập bị ngắn.\n\n`
            + "LỜI ĐỌC phải viết ĐỂ NGHE, không phải để đọc bằng mắt:\n"
            + "· câu ngắn, một ý một câu\n"
            + "· không gạch đầu dòng, không dấu ngoặc, không ký hiệu, không emoji\n"
            + "· số viết thành chữ: \"hai giờ sáng\" không phải \"2h\"\n"
            + "· không nói \"như đã nói ở trên\" — người nghe không thấy phía trên\n\n"
            + `Mỗi anh_prompt là ảnh NGANG 16:9, kết thúc bằng đúng câu style lock:\n"${N.styleLock()}"\n\n`
            + (sua ? `LÀM LẠI — kiểm duyệt đã trả về:\n${sua}\n\n` : ""),
          schema: S_KICHBAN_PODCAST, ten_tool: "viet_kich_ban_podcast",
        });
      }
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
      const khung = hs.loai === "podcast" ? hs.dl.bien_kich.doan : hs.dl.bien_kich.canh;
      for (const canh of khung) {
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
    ma: "thu_am", ten: "Thu âm & dựng", claude: false, chi_loai: "podcast",
    doc: ["lời đọc từng đoạn", "ảnh từng đoạn"],
    ra: "mp4 1920×1080 có giọng đọc + waveform, kèm mốc chương",
    mo_ta: "edge-tts đọc từng đoạn, đo thời lượng thật, nhắm đúng số phút đặt hàng rồi dựng video",
    async chay(hs, { dir }) {
      const c = N.cauHinh();
      const doan = hs.dl.bien_kich.doan;
      const dich = hs.phut * 60;

      // Đọc một lượt ở tốc độ mặc định để biết thời lượng thật.
      const doc1 = (toc_do) => doan.map((d, i) => {
        const f = path.join(dir, `tieng-${d.thu_tu}.mp3`);
        const r = N.docThanhTieng(d.loi_doc, f, { giong: c.giong, toc_do });
        return { ...d, tieng: f, giay: r.giay, srt: r.srt, anh: hs.dl.hoa_si.keyframe.find((k) => k.thu_tu === d.thu_tu)?.file };
      });

      let ds = doc1(0);
      let tong = ds.reduce((t, d) => t + d.giay, 0);
      let toc_do = 0;

      // Lệch quá 15% thì đọc lại một lần với tốc độ đã chỉnh. Đọc lại miễn phí và
      // chạy cục bộ, nên rẻ hơn nhiều so với bắt Biên kịch viết lại.
      if (Math.abs(tong - dich) / dich > 0.15) {
        toc_do = Math.max(-20, Math.min(20, Math.round((tong / dich - 1) * 100)));
        if (toc_do !== 0) {
          ds = doc1(toc_do);
          tong = ds.reduce((t, d) => t + d.giay, 0);
        }
      }

      const tieng = N.noiTieng(ds.map((d) => d.tieng), path.join(dir, "tieng.mp3"));
      // Phụ đề nối theo thời lượng THẬT của từng đoạn -> khớp đúng file tiếng đã nối.
      const phu_de = N.noiPhuDe(ds, path.join(dir, "podcast.srt"));
      const video = N.dungPodcast({ doan: ds, tieng: tieng.file, out: path.join(dir, "podcast.mp4") });
      return {
        video: video.file, MB: video.MB, giay: video.giay,
        phu_de: phu_de.file, so_dong_phu_de: phu_de.so_dong,
        phut_that: +(video.giay / 60).toFixed(2), phut_dat_hang: hs.phut,
        lech_phan_tram: Math.round((video.giay - dich) / dich * 100),
        toc_do_da_chinh: toc_do, giong: c.giong,
        moc_chuong: N.mocChuong(ds),
        doan: ds.map((d) => ({ thu_tu: d.thu_tu, tieu_de_doan: d.tieu_de_doan, giay: d.giay,
          so_chu: d.loi_doc.trim().split(/\s+/).length })),
      };
    },
  },
  {
    ma: "copywriter", ten: "Copywriter", claude: true,
    mo_ta: "Viết caption đúng giọng, tự soi lint và tự sửa nếu vi phạm cứng",
    vai_goc: VAI.copywriter, doc: ["08-post-templates.md", "02-voice-and-tone.md", "kịch bản"], ra: "caption đã qua lint",
    async chay(hs) {
      const y = hs.dl.y_tuong.da_chon;
      if (hs.loai === "podcast") {
        const r = await N.goiClaude({
          vai: vaiCua("copywriter"), model: N.modelCua("copywriter"),
          viec: `Viết tiêu đề và mô tả YouTube cho tập podcast "${y.tieu_de}".\n\n`
            + `Các đoạn:\n${hs.dl.bien_kich.doan.map((d) => `${d.thu_tu}. ${d.tieu_de_doan}`).join("\n")}\n\n`
            + `Dài ${hs.dl.thu_am?.phut_that ?? hs.phut} phút.\n\n`
            + "Trong mô tả, để nguyên một dòng chỉ có [MOC_CHUONG] — hệ thống sẽ thay bằng mốc chương thật.\n"
            + "Kết mô tả bằng dòng nhãn AI (luật A1).\n"
            + (hs.sua?.copywriter ? `LÀM LẠI — kiểm duyệt trả về:\n${hs.sua.copywriter}\n` : ""),
          schema: S_YOUTUBE, ten_tool: "viet_youtube",
        });
        // Thay [MOC_CHUONG] bằng mốc tính từ thời lượng THẬT
        const moc = (hs.dl.thu_am?.moc_chuong || []).join("\n");
        const mo_ta = r.mo_ta.includes("[MOC_CHUONG]")
          ? r.mo_ta.replace("[MOC_CHUONG]", moc)
          : `${r.mo_ta}\n\n${moc}`;
        return { ...r, mo_ta, caption: `${r.tieu_de_youtube}\n\n${mo_ta}`, lint: [], sua_lan: 0 };
      }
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
      if (hs.loai === "podcast") {
        const t = hs.dl.thu_am;
        return N.goiClaude({
          vai: vaiCua("kiem_duyet"), model: N.modelCua("kiem_duyet"),
          viec: `Đây là ${anh_file.length} ảnh của tập podcast "${hs.dl.bien_kich.tieu_de}".\n\n`
            + `Thời lượng: ${t.phut_that} phút — đặt hàng ${t.phut_dat_hang} phút, lệch ${t.lech_phan_tram}%`
            + (t.toc_do_da_chinh ? ` (đã chỉnh tốc độ đọc ${t.toc_do_da_chinh}%)` : "") + "\n\n"
            + `Mốc chương:\n${t.moc_chuong.join("\n")}\n\n`
            + `Lời đọc từng đoạn:\n${hs.dl.bien_kich.doan.map((d) => `[${d.tieu_de_doan}]\n${d.loi_doc}`).join("\n\n")}\n\n`
            + "Soi đúng 6 thứ:\n"
            + "1. Lời đọc có viết ĐỂ NGHE không — câu dài quá, có dấu ngoặc, có ký hiệu, có số "
            + "viết bằng chữ số, có câu kiểu \"như đã nói ở trên\"? Những cái đó máy đọc ra sẽ dở.\n"
            + "2. Thời lượng có lệch quá xa đơn đặt hàng không (trên 20% là chưa đạt, thuộc bien_kich)?\n"
            + "3. Ảnh từng đoạn có khớp nội dung đoạn đó không? Có chữ méo trong hình không?\n"
            + "4. Có giọng AI trong lời đọc không (luật C17)? Mô tả có nhãn AI chưa (luật A1)?\n"
            + "5. **NGUYÊN BẢN (E33)** — tập này có chi tiết nào chỉ có ở nó, hay là khuôn chung?\n"
            + "6. Vi phạm luật nào khác của page? Đặc biệt E30, E34.\n"
            + LECH_DINH_HUONG(7) + "\n"
            + "Vấn đề thuộc mắt xích nào thì ghi rõ: bien_kich · hoa_si · copywriter.",
          schema: S_DUYET, ten_tool: "duyet", anh_file,
        });
      }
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
          + "một tiệm thật (E30)? Món đồ có gợi tự hại / ma tuý / bệnh nan y (E34)?\n"
          + LECH_DINH_HUONG(7) + "\n"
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

      if (hs.loai === "podcast") {
        ra.push(nhanUpload({
          ten_goc: `${kb.tieu_de}.mp4`, bytes: fs.readFileSync(hs.dl.thu_am.video),
          boi_canh: kb.tieu_de, nguon: "ai",
          ai_model: `${c.fal_anh} + edge-tts ${hs.dl.thu_am.giong}`, trong_khung: "khong_mat",
        }));
      } else if (hs.loai === "reel") {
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
      // Podcast: chép phụ đề nằm cạnh mp4 trong inbox để khách tải thẳng lên YouTube.
      // YouTube nhận .srt, và bản này là mốc THẬT từ edge-tts nên không phải sửa tay.
      if (hs.loai === "podcast" && hs.dl.thu_am.phu_de) {
        try { fs.copyFileSync(hs.dl.thu_am.phu_de, goc.replace(/\.[^.]+$/, ".srt")); }
        catch { /* thiếu phụ đề không đáng chặn bàn giao */ }
      }

      // .notes.md — bước 6 của quy trình đọc file này. ⚠ để dashboard hiện vàng.
      ghiFile(goc.replace(/\.[^.]+$/, ".notes.md"), [
        `# ${kb.tieu_de} — dây chuyền agent`, "",
        "⚠ CHƯA NGƯỜI NÀO XEM BẰNG MẮT. Luật D23: mở xem hết rồi mới được đăng.",
        "⚠ Luật A1: bật nhãn AI của Facebook trước khi đăng.", "",
        `Agent kiểm duyệt cho ${duyet.diem}/10 — ${duyet.dat ? "ĐẠT" : "CHƯA ĐẠT"}`,
        `Nhận xét: ${duyet.nhan_xet}`,
        ...(duyet.van_de || []).map((v) => `  · còn vướng [${v.buoc}]: ${v.mo_ta}`), "",
        "Video/ảnh ĐÁNG LẼ thể hiện các cảnh sau — đối chiếu lại:", "",
        ...(hs.loai === "podcast"
          ? [`Dài ${hs.dl.thu_am.phut_that} phút (đặt hàng ${hs.phut}, lệch ${hs.dl.thu_am.lech_phan_tram}%)`,
             `Giọng: ${hs.dl.thu_am.giong}`, "", ...hs.dl.thu_am.moc_chuong,
             "", "ĐĂNG LÊN YOUTUBE, không phải Facebook. Nhớ bật nhãn AI của YouTube."]
          : kb.canh.map((k) => `${k.thu_tu}. ${k.anh_prompt}\n   chuyển động: ${k.chuyen_dong}`)),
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
        hs.loai === "podcast" ? "## Đoạn" : "## Cảnh", "",
        ...(hs.loai === "podcast"
          ? hs.dl.bien_kich.doan.flatMap((d) => [
              `**${d.thu_tu}. ${d.tieu_de_doan}** — ${d.loi_doc.trim().split(/\s+/).length} chữ`,
              "", d.loi_doc, ""])
          : kb.canh.flatMap((k) => [`**${k.thu_tu}.** ${k.anh_prompt}`, `> ${k.chuyen_dong}`, ""])),
        "## Ý tưởng đã loại", "",
        ...hs.dl.y_tuong.y_tuong.filter((_, i) => i !== hs.dl.y_tuong.chon)
          .map((y) => `- ~~${y.tieu_de}~~ — ${y.mo_ta}`),
      ].join("\n") + "\n");

      return {
        file: ra.map((r) => ({ ten: r.ten, duong_dan: r.duong_dan, MB: r.MB })),
        phieu,
        khach_lam_gi: hs.loai === "podcast" ? [
          "Mở tab Quy trình — file mp4 đã nằm sẵn trong inbox",
          `Nghe hết ${hs.dl.thu_am.phut_that} phút, đối chiếu với .notes.md (luật D23)`,
          "Bấm \"Đăng lên YouTube\" (khối C) nếu đã kết nối kênh — tiêu đề, mốc chương, phụ đề .srt và nhãn AI tự gắn. Mặc định private để bạn xem lại trong Studio rồi mới công khai",
          "Chưa kết nối kênh thì làm tay: YouTube Studio, tải mp4, BẬT NHÃN AI, dán tiêu đề + mô tả, tải kèm file .srt cạnh mp4",
        ] : [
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

/**
 * Câu bắt agent kiểm duyệt soi LỆCH CHỦ ĐỀ. Chỉ chèn khi chủ page đã khai định hướng —
 * chưa khai thì không có hàng rào để đối chiếu, hỏi cũng chỉ tổ bịa.
 *
 * Đây là khoảng trống mà lint không lấp được: lint đọc câu chữ, không đọc chủ đề.
 * Bài "hướng dẫn bật kiếm tiền Facebook" ngày 21/08 lint 0 vi phạm trong khi page
 * là blog quán bar — không có bước này thì lần sau vẫn lọt y hệt.
 */
function LECH_DINH_HUONG(so) {
  if (!DH.daCo()) return "";
  return `${so}. **LỆCH ĐỊNH HƯỚNG — soi trước tất cả.** Đối chiếu bài với mục ĐỊNH HƯỚNG `
    + "PAGE ở đầu bộ luật. Bài có nằm trong \"chủ đề ĐƯỢC đăng\" không? Có chạm vào "
    + "\"chủ đề KHÔNG đăng\" không? Lệch định hướng là CHƯA ĐẠT ngay, kể cả khi câu chữ "
    + "sạch và không phạm luật nào khác — vấn đề thuộc y_tuong.\n";
}

const S_DINH_HUONG = {
  type: "object", additionalProperties: false,
  required: ["muc_dich", "nguoi_doc", "duoc_dang", "khong_dang"],
  properties: {
    muc_dich: { type: "string", description: "Một hai câu: page tồn tại để làm gì, người đọc được gì" },
    nguoi_doc: { type: "string", description: "Tuổi, nơi ở, mối quan tâm của người đọc mục tiêu" },
    duoc_dang: { type: "string", description: "Các chủ đề được đăng, mỗi dòng một chủ đề, không đánh số" },
    khong_dang: { type: "string", description: "Các chủ đề KHÔNG được đăng, mỗi dòng một chủ đề, không đánh số" },
    ghi_chu: { type: "string", description: "Ghi chú thêm, để rỗng nếu không có gì" },
  },
};

/**
 * Agent tự soạn một bản nháp định hướng từ các file luật đã có của không gian.
 * KHÔNG tự ghi đè: trả về nháp để chủ page xem và sửa rồi mới lưu — định hướng là
 * hàng rào chặn bài, để agent tự chốt hàng rào cho chính nó là ngược đời.
 */
export async function soanDinhHuong() {
  const dangCo = DH.doc();
  const daDang = (() => {
    try { return fs.readFileSync(path.join(rootDir(), "posts/_index.md"), "utf8").split("\n").slice(-40).join("\n"); }
    catch { return "(chưa có bài nào)"; }
  })();
  const r = await N.goiClaude({
    vai: "Bạn đọc bộ luật của một page rồi rút ra định hướng ngắn gọn cho nó. "
      + "Bạn viết để agent khác đọc và làm theo, nên viết thẳng, không văn hoa.",
    model: N.modelCua("y_tuong"),
    viec: "Đọc bộ luật của page ở system prompt rồi rút ra định hướng cho page này.\n\n"
      + `Bài đã đăng gần đây:\n${daDang}\n\n`
      + (Object.keys(dangCo).length
        ? `Chủ page đã khai sẵn phần dưới — GIỮ NGUYÊN ý, chỉ viết rõ thêm:\n${JSON.stringify(dangCo, null, 1)}\n\n`
        : "")
      + "Chỉ rút từ những gì bộ luật đã nói. Chỗ nào bộ luật không nói thì để câu ngắn "
      + "và chung chung, ĐỪNG bịa thêm ràng buộc — chủ page sẽ đọc lại và sửa.\n\n"
      + "Riêng \"khong_dang\" hãy nghĩ kỹ: chủ đề nào đúng giọng page, qua được lint câu chữ, "
      + "mà vẫn sai vì không phải việc của page này?",
    schema: S_DINH_HUONG, ten_tool: "soan_dinh_huong",
  });
  return { nhap: r, dang_co: dangCo, da_luu: false };
}

const TIM = (ma) => AGENTS.find((a) => a.ma === ma);
// làm lại mắt xích nào thì những mắt xích ăn theo cũng phải làm lại
const PHU_THUOC = { bien_kich: ["hoa_si", "dung_phim", "thu_am"], hoa_si: ["dung_phim", "thu_am"], copywriter: [] };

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

function taoHoSo({ loai, chu_de, so_shot, giay_moi_shot, phut }) {
  const c = N.cauHinh();
  const g = N.uocGia({ loai, so_shot, giay_moi_shot, phut });
  const d = new Date();
  const goc = `${d.toISOString().slice(0, 10)}-${String(d.getHours()).padStart(2, "0")}${String(d.getMinutes()).padStart(2, "0")}`;
  let id = goc, i = 2;
  while (fs.existsSync(path.join(XUONG(), id))) id = `${goc}-${i++}`;
  fs.mkdirSync(path.join(XUONG(), id), { recursive: true });
  const hs = {
    id, loai, chu_de: chu_de || null, so_shot: g.so_shot, giay_moi_shot: g.giay_moi_shot,
    phut: loai === "podcast" ? (+phut > 0 ? +phut : c.phut_mac_dinh) : null,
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
  if (ma === "thu_am") return 0;   // edge-tts + ffmpeg đều miễn phí, chạy cục bộ
  if (ma === "hoa_si") return (hs.loai === "podcast" ? (hs.dl.bien_kich?.doan?.length || 6) : hs.so_shot) * c.gia_anh;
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
export async function chayWorkflow({ loai = "reel", chu_de, so_shot, giay_moi_shot, phut, id, thu = false } = {}) {
  if (!["post", "reel", "podcast"].includes(loai))
    throw new Error(`loai phải là "post", "reel" hoặc "podcast", nhận "${loai}"`);
  const c = N.cauHinh();
  const g = N.uocGia({ loai, so_shot, giay_moi_shot, phut });
  if (loai === "podcast" && !c.co_tts)
    throw new Error("Podcast cần edge-tts — chạy `pip3 install --user edge-tts`. Miễn phí, hai giọng Việt neural, không cần key.");

  if (thu || !c.san_sang) {
    return {
      thu: true, loai, chu_de: chu_de || null, gia: g, thieu: c.thieu,
      day_chuyen: AGENTS.filter((a) => !a.chi_loai || a.chi_loai === loai).map((a) => {
        const chi = g.agent_chi_tiet.find((x) => x.ma === a.ma);
        return {
          ma: a.ma, ten: a.ten, mo_ta: a.mo_ta,
          dung: a.claude ? N.modelCua(a.ma)
            : a.ma === "hoa_si" ? (c.nha_anh === "cloudflare" ? "@cf/black-forest-labs/flux-1-schnell"
                : c.nha_anh === "pollinations" ? "pollinations (sana)" : c.fal_anh)
            : a.ma === "dung_phim" ? `${c.fal_video} + ffmpeg`
            : a.ma === "thu_am" ? `edge-tts ${c.giong} + ffmpeg (miễn phí)`
            : "cục bộ",
          chi_phi: chi ? chi.usd
            : a.ma === "hoa_si" ? +(g.so_shot * c.gia_anh).toFixed(4)
            : a.ma === "dung_phim" ? +g.chi_tiet.video.toFixed(3) : 0,
          dung_cache: chi?.dung_cache ?? null,
        };
      }),
      ghi_chu: c.san_sang ? "Chạy thử — chưa gọi API, chưa tiêu đồng nào."
        : "CHƯA CHẠY THẬT ĐƯỢC — còn thiếu cấu hình ở trên.",
    };
  }
  if (g.vuot_tran) throw new Error(`Ước $${g.tong_usd}, vượt trần $${g.tran_ngay}/ngày. Giảm số cảnh hoặc nâng SANGTAO_TRAN_NGAY.`);

  let hs = id ? docHoSo(id) : taoHoSo({ loai, chu_de, so_shot, giay_moi_shot, phut });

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
    phut: hs.phut, thu_am: hs.dl.thu_am ? {
      phut_that: hs.dl.thu_am.phut_that, lech_phan_tram: hs.dl.thu_am.lech_phan_tram,
      giong: hs.dl.thu_am.giong, moc_chuong: hs.dl.thu_am.moc_chuong, MB: hs.dl.thu_am.MB } : null,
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
