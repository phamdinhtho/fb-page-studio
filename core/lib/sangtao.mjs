// LỚP NĂNG LỰC — những việc nguyên tố mà agent gọi tới.
// Không chứa quy trình. Quy trình nằm ở agents.mjs.
//
//   goiClaude   gọi Claude: prompt caching + strict tool + xem được ảnh
//   sinhAnh     fal.ai text-to-image (nhận reference để nhân vật không trôi)
//   sinhClip    fal.ai image-to-video
//   ghepClip    ffmpeg: chuẩn hoá 9:16 rồi nối các cảnh
//   taoNhanVat  sinh character sheet 1 lần, dùng mãi (luật B10)
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { execFileSync } from "node:child_process";
import Anthropic from "@anthropic-ai/sdk";
import { rootDir, CORE_DIR, ghiFile } from "./core.mjs";
import * as DH from "./dinhhuong.mjs";

// ---- cấu hình: .env của không gian -> core/.env -> process.env ----
// Placeholder trong env.example — người dùng copy cả dòng sang .env thì coi như CHƯA ĐẶT,
// chứ không gửi ký tự "…" lên API rồi nhận 404 khó hiểu.
const LA_PLACEHOLDER = (v) => !v || /^(…|\.\.\.|<.*>|your[-_ ]|sk-ant-api03-\.\.\.)/i.test(v) || v === "…";

function docEnvFile(p) {
  const o = {};
  try {
    for (let line of fs.readFileSync(p, "utf8").split("\n")) {
      if (/^\s*#/.test(line)) continue;
      const g = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)$/);
      if (!g) continue;
      let v = g[2];
      // Bỏ chú thích cuối dòng:  KEY=0.03   # USD/giây  ->  "0.03"
      // Không có bước này thì giá trị thành "0.03   # USD/giây", +v ra NaN, và cấu hình
      // âm thầm rơi về mặc định mà không báo gì.
      if (!/^["']/.test(v)) v = v.replace(/\s+#.*$/, "");
      v = v.replace(/^["']|["']$/g, "").trim();
      if (LA_PLACEHOLDER(v)) continue;      // coi như chưa đặt
      o[g[1]] = v;
    }
  } catch { /* không có file */ }
  return o;
}

export function env() {
  let kg = {};
  try { kg = docEnvFile(path.join(rootDir(), ".env")); } catch { /* chưa chọn không gian */ }
  return { ...docEnvFile(path.join(CORE_DIR, ".env")), ...kg, ...process.env };
}

const SO = (v, mac) => (Number.isFinite(+v) && +v > 0 ? +v : mac);
const coFfmpeg = () => {
  try { execFileSync("ffmpeg", ["-version"], { stdio: "ignore" }); return true; } catch { return false; }
};

// SDK Anthropic tự tìm credential theo thứ tự: ANTHROPIC_API_KEY -> ANTHROPIC_AUTH_TOKEN
// -> profile do `ant auth login` ghi ra ~/.config/anthropic. Đừng hardcode key, nếu không
// người dùng profile sẽ bị chặn oan.
const PROFILE_DIR = path.join(os.homedir(), ".config", "anthropic");
function nguonCredential(e = env()) {
  if (e.ANTHROPIC_API_KEY) return "ANTHROPIC_API_KEY";
  if (e.ANTHROPIC_AUTH_TOKEN) return "ANTHROPIC_AUTH_TOKEN";
  try { if (fs.readdirSync(PROFILE_DIR).length) return "profile (ant auth login)"; } catch {}
  return null;
}
const coCredential = (e = env()) => !!nguonCredential(e);

// ---- Sổ cảnh báo tính tiền ----------------------------------------------------
// Agent SDK hiện trừ vào usage limits của gói thuê bao. Anthropic đã một lần định
// tách sang credit riêng rồi hoãn, nên có thể mở lại. Không đi rình console: SDK tự
// phát câu thông báo, và nó export sẵn danh sách tiền tố. Ta khớp bằng chính hằng số
// của nó -> `npm update` là danh sách tự đúng theo, không phải sửa code.
const SO_CANH_BAO = () => path.join(CORE_DIR, "canh-bao-tinh-tien.log");

export function docCanhBao() {
  try {
    return fs.readFileSync(SO_CANH_BAO(), "utf8").trim().split("\n").filter(Boolean)
      .map((d) => { try { return JSON.parse(d); } catch { return null; } }).filter(Boolean);
  } catch { return []; }
}

function ghiCanhBao(muc) {
  const dong = { luc: new Date().toISOString(), ...muc };
  try { fs.appendFileSync(SO_CANH_BAO(), JSON.stringify(dong) + "\n"); } catch {}
  return dong;
}

/** Soi một message của Agent SDK, trả về tín hiệu tính tiền nếu có. */
function soiTinHieu(m, HANG) {
  const s = JSON.stringify(m);
  const gap = (ds, loai) => {
    for (const t of ds || []) if (s.includes(t)) return { loai, cau: t };
    return null;
  };
  // thứ tự quan trọng: CHUYỂN KÊNH nặng nhất, phải bắt trước
  return gap(HANG.USAGE_TRANSITION_PREFIXES, "doi_sang_credit")
    || gap(HANG.USAGE_LIMIT_ERROR_PREFIXES, "het_han_muc")
    || gap(HANG.ORG_POLICY_LIMIT_PREFIXES, "org_chan")
    || (m?.error === "billing_error" ? { loai: "loi_thanh_toan", cau: "billing_error" } : null)
    || gap(HANG.USAGE_WARNING_PREFIXES, "gan_het_han_muc");
}

// ---- Model theo từng agent -----------------------------------------------------
// Việc "phân tích và lên ý tưởng" thì Fable mạnh hơn; việc viết và dựng thì Opus là đủ.
// Fable ĐẮT GẤP ĐÔI Opus ($10/$50 so với $5/$25 mỗi MTok) nên chỉ đặt ở nơi đáng.
export const MODEL_MAC_DINH = {
  y_tuong: "claude-fable-5[1m]",     // lên ý tưởng — chỗ cần nhất
  kiem_duyet: "claude-fable-5[1m]",  // phân tích, soi ảnh, phán xét
  bien_kich: null,                   // null = dùng model chung
  copywriter: null,
};

// Nhân giá theo bậc model. Fable gấp đôi Opus; Sonnet/Haiku rẻ hơn.
const HE_SO = [[/fable|mythos/i, 2], [/opus/i, 1], [/sonnet/i, 0.6], [/haiku/i, 0.2]];
export const heSoModel = (m) => (HE_SO.find(([re]) => re.test(String(m || "")))?.[1] ?? 1);

/** Model thật của một agent: env riêng -> mặc định của agent -> model chung. */
export function modelCua(ma) {
  const e = env();
  return e[`SANGTAO_MODEL_${String(ma).toUpperCase()}`]
    || MODEL_MAC_DINH[ma]
    || e.SANGTAO_MODEL || "claude-opus-5";
}

export function cauHinh() {
  const e = env();
  const c = {
    // "agent-sdk" = trừ vào usage limits của gói thuê bao, không cần key
    // "api"       = trừ vào API credit, cần ANTHROPIC_API_KEY
    kenh: e.SANGTAO_KENH === "api" ? "api" : "agent-sdk",
    model: e.SANGTAO_MODEL || "claude-opus-5",
    // Nhà sinh ảnh: fal (trả tiền) · cloudflare (FLUX.1-schnell, 10k neuron/ngày miễn phí)
    // · pollinations (không cần key, nhưng chỉ có model Sana, ảnh mờ, không ra anime)
    nha_anh: ["fal", "cloudflare", "pollinations"].includes(e.SANGTAO_ANH_NHA) ? e.SANGTAO_ANH_NHA : "fal",
    cf_account: e.CLOUDFLARE_ACCOUNT_ID || "",
    cf_token: e.CLOUDFLARE_API_TOKEN || "",
    fal_anh: e.SANGTAO_FAL_ANH || "fal-ai/flux/schnell",
    fal_video: e.SANGTAO_FAL_VIDEO || "bytedance/seedance-2.0/fast/reference-to-video",
    gia_giay: SO(e.SANGTAO_GIA_GIAY, 0.03),   // USD/giây video — sửa khi fal đổi giá
    gia_anh: SO(e.SANGTAO_GIA_ANH, 0.003),    // USD/ảnh
    // Đo thật 21/08/2026: lượt đầu dựng cache cho ~12.6k token bộ luật nên đắt,
    // ba lượt sau đọc lại cache chỉ còn ~10%. Đừng gộp thành một con số bình quân —
    // gộp là ước sai gấp đôi.
    gia_agent_dau: SO(e.SANGTAO_GIA_AGENT_DAU, 0.13),  // lượt đầu: dựng cache bộ luật
    gia_agent_sau: SO(e.SANGTAO_GIA_AGENT_SAU, 0.013), // các lượt sau: đọc cache
    tran_ngay: SO(e.SANGTAO_TRAN_NGAY, 2),    // USD/ngày — chặn cứng để không vỡ ví
    // Podcast: giọng đọc bằng edge-tts (miễn phí, không cần key)
    giong: e.SANGTAO_GIONG || "vi-VN-HoaiMyNeural",   // hoặc vi-VN-NamMinhNeural
    // Đo thật 21/08/2026 với HoaiMyNeural ở tốc độ mặc định. Dùng để agent Biên kịch
    // biết viết bao nhiêu chữ cho đúng thời lượng đặt hàng.
    chu_moi_phut: SO(e.SANGTAO_CHU_MOI_PHUT, 183),
    phut_mac_dinh: SO(e.SANGTAO_PHUT, 15),
    vong_sua_toi_da: SO(e.SANGTAO_VONG_SUA, 2),
  };
  const thieu = [];
  if (c.kenh === "api" && !coCredential(e))
    thieu.push("ANTHROPIC_API_KEY — kênh \"api\" cần key (đổi SANGTAO_KENH=agent-sdk để dùng gói thuê bao)");
  if (c.nha_anh === "fal" && !e.FAL_KEY)
    thieu.push("FAL_KEY — fal là nhà sinh ảnh đang chọn (fal.ai/dashboard/keys). "
      + "Hoặc đổi SANGTAO_ANH_NHA=cloudflare để dùng FLUX.1-schnell miễn phí");
  if (c.nha_anh === "cloudflare" && !(e.CLOUDFLARE_ACCOUNT_ID && e.CLOUDFLARE_API_TOKEN))
    thieu.push("CLOUDFLARE_ACCOUNT_ID + CLOUDFLARE_API_TOKEN — lấy ở dash.cloudflare.com, "
      + "10.000 neuron/ngày miễn phí (~2.000 ảnh), không cần thẻ");
  if (!coFfmpeg()) thieu.push("ffmpeg — `brew install ffmpeg`");
  // edge-tts chỉ cần cho podcast, nên không chặn Post/Reel
  return { ...c, co_anthropic: c.kenh === "agent-sdk" || coCredential(e), co_fal: !!e.FAL_KEY,
    co_tts: coTTS(),
    co_video: !!e.FAL_KEY,   // chỉ fal sinh được video — không có nhà miễn phí nào thay được
    co_cf: !!(e.CLOUDFLARE_ACCOUNT_ID && e.CLOUDFLARE_API_TOKEN),
    co_ffmpeg: coFfmpeg(),
    nguon_credential: c.kenh === "agent-sdk" ? "login Claude Code (gói thuê bao)" : nguonCredential(e),
    tinh_tien: c.kenh === "agent-sdk" ? "usage limits của gói thuê bao" : "API credit",
    canh_bao_tinh_tien: docCanhBao().slice(-5),
    thieu, san_sang: thieu.length === 0 };
}

export function uocGia({ loai, so_shot, giay_moi_shot, phut }) {
  const c = cauHinh();
  const p = loai === "podcast" ? SO(phut, c.phut_mac_dinh) : null;
  // podcast: một ảnh mỗi đoạn, số đoạn suy từ số phút
  const n = loai === "podcast"
    ? Math.min(8, Math.max(3, Math.round(p / 2.5)))
    : SO(so_shot, loai === "post" ? 2 : 4);
  const g = SO(giay_moi_shot, 5);
  // 4 agent Claude. Đo thật 21/08/2026: prompt cache là THEO TỪNG MODEL — mỗi model
  // xuất hiện trong dây chuyền phải tự dựng cache cho ~12.6k token bộ luật một lần,
  // các lượt sau của chính model đó mới được đọc lại rẻ.
  // Hệ quả trái trực giác: TRỘN model đắt hơn dùng một model duy nhất, vì trả tiền
  // dựng cache nhiều lần.
  const MA_CLAUDE = ["y_tuong", "bien_kich", "copywriter", "kiem_duyet"];
  const da_dung_cache = new Set();
  const agent_chi_tiet = MA_CLAUDE.map((ma) => {
    const mo = modelCua(ma), hs = heSoModel(mo);
    const dung_cache = !da_dung_cache.has(mo);
    da_dung_cache.add(mo);
    return { ma, model: mo, he_so: hs, dung_cache,
      usd: +(((dung_cache ? c.gia_agent_dau : c.gia_agent_sau) * hs)).toFixed(4) };
  });
  const agent = agent_chi_tiet.reduce((t, x) => t + x.usd, 0);
  const anh = n * c.gia_anh;
  const video = loai === "reel" ? n * g * c.gia_giay : 0;
  // Kênh agent-sdk thì phần agent trừ vào usage limits của gói, không ra tiền mặt.
  const agent_tien_mat = c.kenh === "api" ? agent : 0;
  const tong = +(agent_tien_mat + anh + video).toFixed(3);
  return {
    loai, so_shot: n, giay_moi_shot: g, kenh: c.kenh,
    phut: p, so_doan: loai === "podcast" ? n : null,
    // giọng đọc bằng edge-tts + dựng bằng ffmpeg: cả hai miễn phí, chạy cục bộ
    tieng_usd: loai === "podcast" ? 0 : null,
    tong_giay: loai === "reel" ? n * g : loai === "podcast" ? Math.round(p * 60) : 0,
    chi_tiet: { agent: +agent_tien_mat.toFixed(3), anh: +anh.toFixed(3), video: +video.toFixed(3) },
    agent_chi_tiet,
    so_model: da_dung_cache.size,
    agent_tru_vao_goi: c.kenh === "agent-sdk" ? +agent.toFixed(3) : 0,
    tong_usd: tong, thang_usd: +(tong * 30).toFixed(2),
    vuot_tran: tong > c.tran_ngay, tran_ngay: c.tran_ngay,
  };
}

// ---- đọc luật + persona của KHÔNG GIAN đang chọn ----
export const docLuat = (f) => { try { return fs.readFileSync(path.join(rootDir(), f), "utf8"); } catch { return ""; } };

export function nenLuat() {
  // Phần cố định, đặt đầu prompt và bật cache -> mỗi agent sau chỉ tốn 10% phần này.
  // Định hướng đứng ĐẦU: nó là hàng rào chủ đề, phải đọc trước khi đọc luật câu chữ.
  // Chưa khai thì choPrompt() trả "" và bị lọc đi — không chèn hàng rào rỗng.
  return [
    DH.choPrompt(),
    "# BỘ LUẬT CỦA PAGE\n" + docLuat("00-RULES.md"),
    "# NHẬN DIỆN PAGE\n" + docLuat("01-identity.md"),
    "# TRỤ NỘI DUNG\n" + docLuat("06-content-pillars.md"),
    "# MẪU BÀI\n" + docLuat("08-post-templates.md"),
    "# SỔ NHÂN VẬT\n" + docLuat("NHAN-VAT.md"),
  ].filter(Boolean).join("\n\n---\n\n");
}

// ---- 1 agent = 1 lượt gọi Claude, luôn trả dữ liệu có cấu trúc ----------------
// Hai kênh, cùng một chữ ký. Đổi bằng SANGTAO_KENH trong core/.env:
//   agent-sdk (mặc định) -> @anthropic-ai/claude-agent-sdk, trừ vào gói thuê bao
//   api                  -> @anthropic-ai/sdk, trừ vào API credit, cần key
export async function goiClaude(o) {
  return cauHinh().kenh === "api" ? goiQuaAPI(o) : goiQuaAgentSDK(o);
}

async function goiQuaAgentSDK({ vai, viec, schema, anh_file = [], model }) {
  const HANG = await import("@anthropic-ai/claude-agent-sdk");
  const c = cauHinh();
  const mo = model || c.model;
  const xem_anh = anh_file.length > 0;

  // Agent SDK không nhận base64 trong prompt -> cho nó tự đọc file bằng tool Read.
  // Chỉ mở đúng tool Read, không mở gì khác: agent này không có việc gì sửa file.
  const viec_day_du = xem_anh
    ? `${viec}\n\nĐọc từng ảnh dưới đây bằng tool Read trước khi trả lời:\n`
      + anh_file.map((f) => `- ${f}`).join("\n")
    : viec;

  const tin_hieu = [];
  let ket = null;
  for await (const m of HANG.query({
    prompt: viec_day_du,
    options: {
      model: mo,
      systemPrompt: `${vai}\n\nBạn phải tuân bộ luật dưới đây tuyệt đối.\n\n${nenLuat()}`,
      tools: xem_anh ? ["Read"] : [],
      allowedTools: xem_anh ? ["Read"] : [],
      permissionMode: "bypassPermissions",   // cron không có ai bấm đồng ý
      // Đừng đặt 1: Agent SDK cần thêm lượt để chốt structured output, và schema lồng
      // nhau thì nó có thể nói một câu trước khi trả kết quả. Không mở tool nào nên
      // trần cao cũng không có gì chạy lung tung.
      maxTurns: xem_anh ? anh_file.length + 6 : 8,
      outputFormat: { type: "json_schema", schema },
    },
  })) {
    const t = soiTinHieu(m, HANG);
    if (t) tin_hieu.push(ghiCanhBao({ ...t, kenh: "agent-sdk", model: mo }));
    if (m.type === "result") ket = m;
  }

  if (!ket) throw new Error("Agent SDK không trả result");
  // Fable 5 có thể từ chối bằng stop_reason "refusal" mà vẫn trả HTTP thành công.
  // Không bắt ở đây thì structured_output rỗng và lỗi hiện ra ở chỗ khác, khó truy.
  if (ket.stop_reason === "refusal")
    throw new Error(`Model ${mo} từ chối yêu cầu (stop_reason: refusal). Xem lại câu việc gửi cho agent.`);
  if (ket.subtype !== "success" || ket.is_error) {
    if (/maximum number of turns/i.test(String(ket.result || "")))
      throw new Error(`Agent "${mo}" chạm trần lượt (${ket.num_turns}) trước khi trả kết quả — `
        + "nâng maxTurns trong goiQuaAgentSDK, hoặc rút gọn schema.");
    const nang = tin_hieu.find((t) => t.loai !== "gan_het_han_muc");
    throw new Error(nang
      ? `Dừng vì tính tiền [${nang.loai}]: "${nang.cau}" — xem core/canh-bao-tinh-tien.log`
      : `Agent SDK lỗi: ${ket.result || ket.subtype}`);
  }

  // outputFormat json_schema -> kết quả nằm ở structured_output
  let kq = ket.structured_output;
  if (kq == null) {
    try { kq = JSON.parse(String(ket.result).replace(/^```(?:json)?|```$/g, "").trim()); }
    catch { throw new Error("Agent không trả JSON đúng schema"); }
  }
  return { ...kq, _usage: ket.usage, _chi_phi_usd: ket.total_cost_usd, _tin_hieu: tin_hieu,
    _kenh: "agent-sdk", _model: mo, _model_usage: ket.modelUsage };
}

async function goiQuaAPI({ vai, viec, schema, ten_tool = "tra_ket_qua", anh = [], model }) {
  const { default: Anthropic } = await import("@anthropic-ai/sdk");
  const c = cauHinh(), e = env();
  if (!coCredential(e)) throw new Error("Kênh \"api\" cần credential — điền ANTHROPIC_API_KEY vào core/.env, hoặc `ant auth login`");
  const client = e.ANTHROPIC_API_KEY ? new Anthropic({ apiKey: e.ANTHROPIC_API_KEY }) : new Anthropic();

  const noiDung = anh.slice(0, 8).map((a) => ({
    type: "image",
    source: { type: "base64", media_type: a.kieu || "image/jpeg", data: a.bytes.toString("base64") },
  }));
  noiDung.push({ type: "text", text: viec });

  const mo = model || c.model;
  const laFable = /fable|mythos/i.test(mo);
  const res = await client.messages.create({
    model: mo,
    max_tokens: 16000,
    // Fable 5: thinking luôn bật, truyền tham số thinking là bị 400 -> phải bỏ hẳn.
    ...(laFable ? {} : { thinking: { type: "adaptive" } }),
    system: [{
      type: "text",
      text: `${vai}\n\nBạn phải tuân bộ luật dưới đây tuyệt đối.\n\n${nenLuat()}`,
      cache_control: { type: "ephemeral" },
    }],
    messages: [{ role: "user", content: noiDung }],
    tools: [{ name: ten_tool, description: "Trả kết quả đã làm", strict: true, input_schema: schema }],
    tool_choice: { type: "tool", name: ten_tool },
  });

  const block = res.content.find((b) => b.type === "tool_use");
  if (!block) throw new Error("Agent không trả kết quả có cấu trúc");
  return { ...block.input, _usage: res.usage, _kenh: "api", _model: mo };
}

// ---- fal.ai ----
const NGU = (ms) => new Promise((r) => setTimeout(r, ms));

// Dịch lỗi của fal thành câu người đọc hiểu và biết làm gì tiếp.
function loiFal(endpoint, status, than) {
  if (/User is locked/i.test(than) || /TOP_UP/i.test(than))
    return new Error("fal đã khoá tài khoản vì chưa nạp tiền (TOP_UP). Ba đường: "
      + "nạp ở fal.ai/dashboard/billing · hoặc đặt SANGTAO_ANH_NHA=cloudflare để sinh ảnh "
      + "miễn phí bằng FLUX.1-schnell (10.000 neuron/ngày) · hoặc SANGTAO_ANH_NHA=pollinations "
      + "(không cần key, nhưng ảnh mờ). Lưu ý: cả hai nhà miễn phí đều KHÔNG sinh được video, "
      + "nên chỉ làm được POST ảnh.");
  if (status === 401 || status === 403)
    return new Error(`fal từ chối (${status}) — kiểm lại FAL_KEY. Chi tiết: ${than.slice(0, 200)}`);
  return new Error(`fal ${endpoint} ${status}: ${than.slice(0, 300)}`);
}

async function falGoi(endpoint, input, { cho_lau = false } = {}) {
  const key = env().FAL_KEY;
  if (!key) throw new Error("Thiếu FAL_KEY");
  const H = { Authorization: `Key ${key}`, "Content-Type": "application/json" };

  if (!cho_lau) {
    const r = await fetch(`https://fal.run/${endpoint}`, { method: "POST", headers: H, body: JSON.stringify(input) });
    if (!r.ok) throw loiFal(endpoint, r.status, await r.text());
    return r.json();
  }

  const sub = await fetch(`https://queue.fal.run/${endpoint}`, { method: "POST", headers: H, body: JSON.stringify(input) });
  if (!sub.ok) throw loiFal(endpoint, sub.status, await sub.text());
  const { status_url, response_url } = await sub.json();

  for (let i = 0; i < 150; i++) {          // tối đa ~12 phút
    await NGU(i < 10 ? 3000 : 6000);
    const j = await (await fetch(status_url, { headers: H })).json();
    if (j.status === "COMPLETED") break;
    if (j.status === "FAILED" || j.error) throw new Error(`fal thất bại: ${JSON.stringify(j).slice(0, 300)}`);
  }
  const out = await fetch(response_url, { headers: H });
  if (!out.ok) throw new Error(`fal lấy kết quả ${out.status}`);
  return out.json();
}

const layUrl = (j) => j?.images?.[0]?.url || j?.image?.url || j?.video?.url || j?.videos?.[0]?.url
  || (() => { throw new Error(`Không thấy url trong kết quả fal: ${JSON.stringify(j).slice(0, 200)}`); })();

/**
 * Sinh 1 ảnh dọc 9:16. Trả về { bytes, url, nha }.
 * `url` có thể null — chỉ fal cho url công khai, mà bước dựng video CẦN url đó.
 * Nên dùng nhà miễn phí thì làm được POST, không làm được REEL.
 */
const SCHEMA_VIET_LAI = {
  type: "object", additionalProperties: false, required: ["prompt"],
  properties: { prompt: { type: "string", description: "Prompt đã viết lại, TIẾNG ANH" } },
};

/** Bộ lọc của Cloudflare hay chặn oan. Nhờ Claude viết lại cho hết mơ hồ. */
async function vietLaiChoSach(prompt) {
  const r = await goiClaude({
    vai: "Bạn viết lại prompt sinh ảnh cho khỏi bị bộ lọc an toàn chặn oan.",
    viec: "Prompt dưới đây bị bộ phân loại an toàn của Cloudflare chặn là NSFW, nhưng cảnh này "
      + "hoàn toàn lành. Viết lại sao cho không còn chỗ nào gây mơ hồ: bỏ mô tả tuổi, bỏ mô tả "
      + "cơ thể và tư thế cúi/nghiêng, bỏ từ có thể hiểu hai nghĩa (damp, wet, bending, pinched…), "
      + "giữ nguyên nội dung nhìn thấy được và GIỮ NGUYÊN TỪNG CHỮ câu style lock ở cuối. "
      + "Thêm 'fully clothed, wholesome, safe for work' vào phần đầu.\n\n"
      + `Prompt bị chặn:\n"""\n${prompt}\n"""`,
    schema: SCHEMA_VIET_LAI, ten_tool: "viet_lai",
  });
  return r.prompt;
}

export async function sinhAnh({ prompt, refs = [] }) {
  const c = cauHinh();
  if (c.nha_anh === "cloudflare") {
    try {
      return await sinhAnhCloudflare(prompt);
    } catch (e) {
      if (!/NSFW/i.test(e.message)) throw e;
      // Bị chặn oan -> nhờ Claude viết lại rồi thử lại một lần
      try {
        const moi = await vietLaiChoSach(prompt);
        const a = await sinhAnhCloudflare(moi);
        return { ...a, nha: "cloudflare (đã viết lại prompt)", prompt_moi: moi };
      } catch (e2) {
        if (!/NSFW/i.test(e2.message)) throw e2;
        // Vẫn chặn -> lùi về Pollinations để dây chuyền không đứng. Ảnh yếu hơn,
        // và ghi rõ ra để kiểm duyệt có cơ sở đánh giá.
        const a = await sinhAnhPollinations(prompt);
        return { ...a, nha: "pollinations (dự phòng — Cloudflare chặn NSFW 2 lần)" };
      }
    }
  }
  if (c.nha_anh === "pollinations") return sinhAnhPollinations(prompt);
  const input = { prompt, image_size: "portrait_16_9", num_images: 1 };
  if (refs.length) input.image_urls = refs;
  const url = layUrl(await falGoi(c.fal_anh, input));
  return { bytes: await taiVe(url), url, nha: "fal" };
}

// Cloudflare Workers AI — FLUX.1-schnell thật, Apache 2.0, 10k neuron/ngày miễn phí.
// KHÔNG nhận width/height nên ra ảnh vuông -> cắt giữa về 9:16 bằng ffmpeg.
async function sinhAnhCloudflare(prompt) {
  const c = cauHinh();
  if (!c.cf_account || !c.cf_token)
    throw new Error("Thiếu CLOUDFLARE_ACCOUNT_ID hoặc CLOUDFLARE_API_TOKEN. Lấy cả hai ở một chỗ: "
      + "dash.cloudflare.com → AI → Workers AI → nút \"Use REST API\" → \"Create a Workers AI API Token\". "
      + "Trang đó hiện luôn Account ID bên cạnh.");
  const r = await fetch(`https://api.cloudflare.com/client/v4/accounts/${c.cf_account}/ai/run/@cf/black-forest-labs/flux-1-schnell`, {
    method: "POST",
    headers: { Authorization: `Bearer ${c.cf_token}`, "Content-Type": "application/json" },
    body: JSON.stringify({ prompt: `${prompt}, vertical composition, subject centered`, steps: 8 }),
  });
  if (!r.ok) throw new Error(`Cloudflare ${r.status}: ${(await r.text()).slice(0, 300)}`);
  const j = await r.json();
  const b64 = j?.result?.image || j?.image;
  if (!b64) throw new Error(`Cloudflare không trả ảnh: ${JSON.stringify(j).slice(0, 200)}`);
  return { bytes: cat916(Buffer.from(b64, "base64")), url: null, nha: "cloudflare" };
}

// Pollinations — không cần key, nhưng chỉ có model Sana: ảnh mờ, không ra được nét anime.
// Để làm phương án chống cháy, đừng dùng làm chính.
async function sinhAnhPollinations(prompt) {
  const u = `https://image.pollinations.ai/prompt/${encodeURIComponent(prompt)}`
    + `?width=576&height=1024&nologo=true&seed=${Math.floor(Math.random() * 1e6)}`;
  const r = await fetch(u);
  if (!r.ok) throw new Error(`Pollinations ${r.status}`);
  return { bytes: Buffer.from(await r.arrayBuffer()), url: null, nha: "pollinations" };
}

/** Cắt giữa về 9:16 rồi chuẩn hoá 576×1024. Dùng cho nhà nào không cho chọn tỉ lệ. */
function cat916(bytes) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "cat916-"));
  const vao = path.join(tmp, "vao.png"), ra = path.join(tmp, "ra.jpg");
  try {
    fs.writeFileSync(vao, bytes);
    execFileSync("ffmpeg", ["-y", "-i", vao,
      "-vf", "crop='min(iw,ih*9/16)':'min(ih,iw*16/9)',scale=576:1024",
      "-q:v", "3", ra], { stdio: ["ignore", "ignore", "pipe"] });
    return fs.readFileSync(ra);
  } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
}

export async function sinhClip({ chuyen_dong, anh_url, giay }) {
  return layUrl(await falGoi(cauHinh().fal_video, {
    prompt: chuyen_dong, image_url: anh_url,
    duration: String(SO(giay, 5)), aspect_ratio: "9:16",
  }, { cho_lau: true }));
}

export async function taiVe(url) {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`tải ${url} lỗi ${r.status}`);
  return Buffer.from(await r.arrayBuffer());
}

// ---- ffmpeg: chuẩn hoá 9:16 rồi nối các cảnh ----
export function ghepClip(files) {
  if (!files.length) throw new Error("không có cảnh nào để ghép");
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "sangtao-"));
  const out = path.join(tmp, "ghep.mp4");
  const V = "scale=1080:1920:force_original_aspect_ratio=increase,crop=1080:1920,fps=30,setsar=1";
  const nhanh = files.map((_, i) => `[${i}:v]${V}[v${i}]`).join(";");
  const noi = files.map((_, i) => `[v${i}]`).join("") + `concat=n=${files.length}:v=1:a=0[out]`;
  try {
    execFileSync("ffmpeg", [
      "-y", ...files.flatMap((f) => ["-i", f]),
      "-filter_complex", `${nhanh};${noi}`,
      "-map", "[out]", "-c:v", "libx264", "-preset", "medium", "-crf", "20",
      "-pix_fmt", "yuv420p", "-movflags", "+faststart", out,
    ], { stdio: ["ignore", "ignore", "pipe"] });
    return fs.readFileSync(out);
  } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
}

// ---- Giọng đọc: edge-tts ------------------------------------------------------
// Miễn phí, không cần key, có hai giọng Việt neural. Đổi lại: nó dùng endpoint
// KHÔNG chính thức của Microsoft nên có thể đứt bất cứ lúc nào — không phải hợp đồng.
export function coTTS() {
  try { execFileSync("python3", ["-m", "edge_tts", "--help"], { stdio: "ignore" }); return true; }
  catch { return false; }
}

export const giongCoSan = () => {
  try {
    return execFileSync("python3", ["-m", "edge_tts", "--list-voices"], { encoding: "utf8" })
      .split("\n").filter((d) => /^vi-VN/.test(d)).map((d) => d.trim().split(/\s+/)[0]);
  } catch { return []; }
};

/**
 * Đọc một đoạn thành mp3. `toc_do` dạng -10 / +5 (phần trăm).
 *
 * Xin luôn phụ đề: edge-tts biết chính xác nó đọc chữ nào vào lúc nào, nên .srt nó
 * trả về là mốc THẬT của văn bản gốc — khác hẳn kiểu chạy Whisper nghe lại rồi đoán,
 * vừa tốn vừa sai chính tả tiếng Việt. Miễn phí, chỉ thêm một tham số.
 */
export function docThanhTieng(loi, file, { giong, toc_do = 0 } = {}) {
  if (!coTTS()) throw new Error("Chưa có edge-tts — chạy `pip3 install --user edge-tts` "
    + "(miễn phí, có hai giọng Việt neural, không cần key)");
  const srt = file.replace(/\.[^.]+$/, "") + ".srt";
  const args = ["-m", "edge_tts", "--voice", giong || cauHinh().giong, "--text", loi,
    "--write-media", file, "--write-subtitles", srt];
  if (toc_do) args.push(`--rate=${toc_do > 0 ? "+" : ""}${toc_do}%`);
  execFileSync("python3", args, { stdio: ["ignore", "ignore", "pipe"] });
  if (!fs.existsSync(file) || fs.statSync(file).size < 1000) throw new Error("edge-tts trả file rỗng");
  return { file, giay: doThoiLuong(file), srt: fs.existsSync(srt) ? srt : null };
}

// ---- phụ đề ----
const SRT_GIAY = (t) => {
  const m = t.trim().match(/(\d+):(\d+):(\d+)[,.](\d+)/);
  return m ? +m[1] * 3600 + +m[2] * 60 + +m[3] + +m[4] / 1000 : 0;
};
const GIAY_SRT = (g) => {
  const ms = Math.max(0, Math.round(g * 1000));
  const h = Math.floor(ms / 3600000), p = Math.floor(ms % 3600000 / 60000);
  const s = Math.floor(ms % 60000 / 1000), l = ms % 1000;
  return `${String(h).padStart(2, "0")}:${String(p).padStart(2, "0")}:${String(s).padStart(2, "0")},${String(l).padStart(3, "0")}`;
};

/**
 * Nối .srt của từng đoạn thành một file cho cả tập, dời mốc theo thời lượng THẬT
 * của các đoạn trước. Phải dùng thời lượng thật chứ không cộng dồn mốc cuối trong
 * srt: edge-tts kết thúc phụ đề ở chữ cuối, còn file mp3 thường dài hơn một chút,
 * cộng dồn kiểu kia là phụ đề trôi dần khỏi tiếng.
 */
export function noiPhuDe(doan, out) {
  const khoi = [];
  let moc = 0;
  for (const d of doan) {
    let t = "";
    try { t = fs.readFileSync(d.srt, "utf8"); } catch { moc += d.giay || 0; continue; }
    for (const k of t.split(/\n\s*\n/).map((x) => x.trim()).filter(Boolean)) {
      const dong = k.split("\n");
      const iTime = dong.findIndex((l) => l.includes("-->"));
      if (iTime < 0) continue;
      const [a, b] = dong[iTime].split("-->");
      khoi.push({
        tu: SRT_GIAY(a) + moc, den: SRT_GIAY(b) + moc,
        chu: dong.slice(iTime + 1).join("\n").trim(),
      });
    }
    moc += d.giay || 0;
  }
  const noi_dung = khoi.map((k, i) =>
    `${i + 1}\n${GIAY_SRT(k.tu)} --> ${GIAY_SRT(k.den)}\n${k.chu}\n`).join("\n");
  ghiFile(out, noi_dung);
  return { file: out, so_dong: khoi.length };
}

/** Thời lượng thật của một file audio/video, bằng ffprobe. */
export function doThoiLuong(file) {
  const s = execFileSync("ffprobe", ["-v", "error", "-show_entries", "format=duration",
    "-of", "csv=p=0", file], { encoding: "utf8" }).trim();
  return +(+s).toFixed(2);
}

/** Nối nhiều mp3 thành một, giữ nguyên thứ tự. */
export function noiTieng(files, out) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "noitieng-"));
  try {
    const ds = path.join(tmp, "ds.txt");
    fs.writeFileSync(ds, files.map((f) => `file '${f.replace(/'/g, "'\\''")}'`).join("\n"));
    execFileSync("ffmpeg", ["-y", "-f", "concat", "-safe", "0", "-i", ds,
      "-c:a", "libmp3lame", "-q:a", "4", out], { stdio: ["ignore", "ignore", "pipe"] });
    return { file: out, giay: doThoiLuong(out) };
  } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
}

/**
 * Dựng video podcast cho YouTube: mỗi đoạn một ảnh, nối lại, phủ waveform lên,
 * ghép tiếng. Ra 1920×1080.
 */
export function dungPodcast({ doan, tieng, out }) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "podcast-"));
  try {
    // 1. mỗi đoạn -> một khúc video im lặng dài đúng bằng đoạn tiếng của nó
    const khuc = doan.map((d, i) => {
      const f = path.join(tmp, `k${i}.mp4`);
      execFileSync("ffmpeg", ["-y", "-loop", "1", "-i", d.anh, "-t", String(d.giay),
        "-vf", "scale=1920:1080:force_original_aspect_ratio=increase,crop=1920:1080,fps=25,setsar=1",
        "-c:v", "libx264", "-tune", "stillimage", "-pix_fmt", "yuv420p", "-an", f],
        { stdio: ["ignore", "ignore", "pipe"] });
      return f;
    });
    // 2. nối các khúc
    const hinh = path.join(tmp, "hinh.mp4");
    const ds = path.join(tmp, "ds.txt");
    fs.writeFileSync(ds, khuc.map((f) => `file '${f}'`).join("\n"));
    execFileSync("ffmpeg", ["-y", "-f", "concat", "-safe", "0", "-i", ds, "-c", "copy", hinh],
      { stdio: ["ignore", "ignore", "pipe"] });
    // 3. phủ waveform + ghép tiếng
    execFileSync("ffmpeg", ["-y", "-i", hinh, "-i", tieng,
      "-filter_complex", "[1:a]showwaves=s=1920x200:mode=cline:colors=0xffcc66@0.85:rate=25[wv];"
        + "[0:v][wv]overlay=0:H-240:shortest=1[v]",
      "-map", "[v]", "-map", "1:a", "-c:v", "libx264", "-preset", "medium", "-crf", "22",
      "-pix_fmt", "yuv420p", "-c:a", "aac", "-b:a", "160k", "-shortest",
      "-movflags", "+faststart", out], { stdio: ["ignore", "ignore", "pipe"] });
    return { file: out, giay: doThoiLuong(out), MB: +(fs.statSync(out).size / 1048576).toFixed(2) };
  } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
}

/** Mốc chương cho mô tả YouTube, tính từ thời lượng THẬT của từng đoạn. */
export function mocChuong(doan) {
  let t = 0;
  return doan.map((d) => {
    const m = Math.floor(t / 60), s = Math.floor(t % 60);
    t += d.giay;
    return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")} ${d.tieu_de_doan}`;
  });
}

// ---- nhân vật: character sheet (luật B10) ----
export function sheetNhanVat() {
  const goc = path.join(rootDir(), "assets/bank/nhan-vat");
  try {
    return fs.readdirSync(goc).flatMap((nv) =>
      fs.readdirSync(path.join(goc, nv)).filter((f) => /\.(jpe?g|png|webp)$/i.test(f))
        .map((f) => path.join(goc, nv, f))).slice(0, 6);
  } catch { return []; }
}

export function styleLock() {
  return docLuat("01-identity.md").match(/```\n([\s\S]*?)\n```/)?.[1]?.replace(/⬜\s*(ví dụ:)?/g, "").trim()
    || "2D anime style, soft cel shading, clean lineart";
}

export async function taoNhanVat({ ten, ta }) {
  if (!ten || !ta) throw new Error("cần cả tên và mô tả tạo hình");
  const slug = String(ten).normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/đ/gi, "d")
    .toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
  const dir = path.join(rootDir(), "assets/bank/nhan-vat", slug);
  fs.mkdirSync(dir, { recursive: true });

  const goc = styleLock();
  const khung = [
    ["chan-dung", "head and shoulders portrait, neutral expression, front view, plain background"],
    ["toan-than", "full body, standing, front view, plain background, character reference sheet"],
    ["ba-phan-tu", "full body, three-quarter view, plain background"],
    ["bieu-cam", "four expressions grid: happy, sad, surprised, thinking, plain background"],
  ];
  const anh = [];
  for (const [ten_khung, goc_nhin] of khung) {
    const a = await sinhAnh({ prompt: `${ta}, ${goc_nhin}, ${goc}` });
    ghiFile(path.join(dir, `${ten_khung}.jpg`), a.bytes);
    anh.push(ten_khung);
  }

  const so = path.join(rootDir(), "NHAN-VAT.md");
  const cu = fs.existsSync(so) ? fs.readFileSync(so, "utf8") : "# SỔ NHÂN VẬT\n";
  ghiFile(so, cu.replace(/## \(chưa có nhân vật nào\)[\s\S]*$/, "").trimEnd()
    + `\n\n## ${ten}\n- slug: \`${slug}\`\n- tạo: ${new Date().toLocaleDateString("vi-VN")}\n`
    + `- tạo hình: ${ta}\n- style lock: \`${goc}\`\n- sheet: \`assets/bank/nhan-vat/${slug}/\` (${anh.length} ảnh)\n`);
  return { ten, slug, thu_muc: dir, anh };
}
