/* Trang Đăng bài: hàng chờ video trong inbox của nơi đăng đang chọn.
   Mỗi nền tảng một khối riêng vì nội dung cần nhập khác nhau:
   Facebook là một caption + kiểu (Reels / video / ảnh); YouTube là tiêu đề (≤ 100 ký tự) + mô tả + quyền xem. */

const studio = { dests: [], current: null, dryRun: true, yt: null };

const YT_CHE_DO = [["private", "Riêng tư (chỉ bạn xem)"], ["unlisted", "Không công khai (có link mới xem)"], ["public", "Công khai"]];
const YT_TIEU_DE_MAX = 100;
const GIO_HEN_TOI_THIEU = 15 * 60_000;   // Facebook cần ≥ 10 phút, YouTube ≥ 15 phút: dùng chung 15

async function init() {
  const st = await bootLayout("dang");
  Object.assign(studio, st);
  try { studio.yt = await api("/api/youtube"); } catch { studio.yt = null; }
  $("#btn-reload").addEventListener("click", taiHangCho);
  $("#btn-upload").addEventListener("click", () => $("#upload").click());
  $("#upload").addEventListener("change", themThuCong);
  document.addEventListener("studio:mode", (e) => { studio.dryRun = e.detail; taiHangCho(); });
  await taiHangCho();
}

/** Nơi đăng nào dùng được ngay: Facebook cần page id + token trong .env của nơi đăng, YouTube cần đã kết nối kênh. */
function sanSang() {
  const c = studio.current;
  return {
    facebook: !!(c && c.page_id && c.co_token),
    youtube: !!(studio.yt && studio.yt.ket_noi_san_sang),
  };
}

async function taiHangCho() {
  const box = $("#queue");
  box.replaceChildren(h("p", { class: "muted", text: "Đang tải…" }));
  let r;
  try { r = await api("/api/pipeline"); }
  catch (e) { box.replaceChildren(h("div", { class: "note bad", text: e.message })); return; }
  studio.dryRun = !!r.DRY_RUN;

  const san = sanSang();
  const thieu = [];
  if (!san.facebook) thieu.push("Facebook");
  if (!san.youtube) thieu.push("YouTube");
  $("#notice").replaceChildren(!thieu.length ? "" : h("div", { class: "note " + (thieu.length === 2 ? "warn" : "") },
    thieu.length === 2 ? "Nơi đăng này chưa kết nối nền tảng nào. " : `Chưa kết nối ${thieu.join(", ")} cho nơi đăng này. `,
    h("a", { href: "ket-noi.html", text: "Kết nối" })));

  const files = r.files || [];
  $("#count").textContent = files.length ? `${files.length} video chờ đăng` : "";
  if (!files.length) {
    box.replaceChildren(h("div", { class: "card empty" },
      h("p", { text: "Chưa có video nào chờ đăng." }),
      h("p", { class: "small", text: "ClipNest sẽ gửi sang đây khi quy trình chạy xong, hoặc bấm Thêm video thủ công." })));
    return;
  }
  box.replaceChildren(...files.map(veThe));
}

/** Tách caption ClipNest gửi: dòng đầu là tiêu đề, phần sau là mô tả (cùng quy ước với youtube.mjs: tachCaption). */
function tachCaption(text) {
  const dong = String(text || "").replace(/\r/g, "").split("\n");
  const i = dong.findIndex((l) => l.trim());
  if (i < 0) return { tieu_de: "", mo_ta: "" };
  return { tieu_de: dong[i].replace(/^#+\s*/, "").trim(), mo_ta: dong.slice(i + 1).join("\n").trim() };
}

const demKyTu = (s) => [...s].length;

/** Khối chọn thời điểm: đăng ngay / hẹn giờ (/ lưu nháp nếu cho phép). Trả { el, gio() , thoiDiem() }. */
function chonThoiDiem(ten, { choNhap }) {
  const hen = h("input", { type: "datetime-local", "aria-label": "Giờ hẹn" });
  const radio = (v, nhan, checked) => h("label", {}, h("input", { type: "radio", name: ten, value: v, checked }), nhan);
  const nhap = choNhap ? radio("nhap", "Lưu nháp (chỉ quản trị viên thấy)", false) : null;
  const el = h("div", { class: "when" }, radio("ngay", "Đăng ngay", true), radio("hen", "Hẹn giờ", false), hen, nhap);
  const gio = () => el.querySelector("input[type=radio]:checked").value;
  const ve = () => { hen.hidden = gio() !== "hen"; };
  el.addEventListener("change", ve);
  ve();
  return {
    el, gio, nhapEl: nhap,
    thoiDiem: () => (hen.value ? new Date(hen.value).getTime() : NaN),
  };
}

/** Khung một nền tảng: ô bật/tắt ở đầu, phần thân chỉ hiện khi bật. */
function khungNenTang(tenNenTang, { bat, khoa, lyDoKhoa }, than) {
  const cb = h("input", { type: "checkbox", checked: bat && !khoa, disabled: khoa });
  const body = h("div", { class: "pbody" }, than);
  const ve = () => { body.hidden = !cb.checked; };
  cb.addEventListener("change", ve);
  ve();
  const el = h("section", { class: "platform" + (khoa ? " off" : "") },
    h("label", { class: "phead" }, cb, h("b", { text: tenNenTang }), khoa && lyDoKhoa ? h("span", { class: "muted small", text: ` — ${lyDoKhoa}` }) : null),
    body);
  return { el, cb };
}

function veThe(f) {
  const san = sanSang();
  const cn = f.clipnest;
  const dich = (cn && cn.dich) || [];
  const media = f.la_video
    ? h("video", { controls: true, preload: "metadata", src: "/media?path=" + encodeURIComponent(f.duong_dan) })
    : h("img", { alt: "", src: "/media?path=" + encodeURIComponent(f.duong_dan) });
  const goc = tachCaption(f.caption);

  // ---- duyệt nguồn (video từ ClipNest là của người khác) ----
  const duyet = f.can_duyet
    ? h("label", { class: "check" }, h("input", { type: "checkbox" }), h("span", {}, "Tôi đã xem clip và nguồn, đồng ý đăng lại video này"))
    : null;

  // ---- Facebook: một caption + kiểu đăng ----
  const fbCap = h("textarea", { rows: 5, value: f.caption || "", placeholder: "Nội dung bài đăng Facebook" });
  const fbKieu = [];
  const kieuRadio = (v, nhan, ok, lyDo, checked) => {
    const input = h("input", { type: "radio", name: "kieu-" + f.ten, value: v, checked: checked && ok, disabled: !ok });
    fbKieu.push(input);
    return h("label", { class: "check" + (ok ? "" : " off") }, input, h("span", {}, nhan, !ok && lyDo ? h("span", { class: "muted small", text: ` — ${lyDo}` }) : null));
  };
  const kieuEl = f.la_video
    ? h("div", { class: "row" },
        kieuRadio("reel", "Reels", f.dich.facebook_reel.ok, f.dich.facebook_reel.ly_do, true),
        kieuRadio("video", "Video thường", f.dich.facebook_video.ok, f.dich.facebook_video.ly_do, !f.dich.facebook_reel.ok))
    : h("div", { class: "row" }, kieuRadio("photos", "Ảnh", true, null, true));
  const fbGio = chonThoiDiem("fbgio-" + f.ten, { choNhap: f.la_video });
  const fbThan = [h("label", { class: "field" }, "Caption", fbCap), h("div", { class: "field-row" }, h("span", { class: "flabel", text: "Kiểu đăng" }), kieuEl), fbGio.el];
  // Nơi đăng chỉ dùng YouTube thì không bày khối Facebook bị khoá ra làm rối
  const anFb = !san.facebook && !dich.includes("facebook");
  const fb = anFb ? null : khungNenTang("Facebook", {
    bat: !dich.length || dich.includes("facebook"), khoa: !san.facebook,
    lyDoKhoa: "chưa kết nối Facebook cho nơi đăng này",
  }, fbThan);

  // ---- YouTube: tiêu đề + mô tả + quyền xem ----
  let yt = null;
  let ytTieu, ytMoTa, ytChe, ytNhan, ytGio;
  if (f.la_video) {
    ytTieu = h("input", { type: "text", value: goc.tieu_de, placeholder: "Tiêu đề video (tối đa 100 ký tự)" });
    const dem = h("span", { class: "small" });
    const veDem = () => {
      const n = demKyTu(ytTieu.value);
      dem.textContent = `${n}/${YT_TIEU_DE_MAX}`;
      dem.className = "small " + (n > YT_TIEU_DE_MAX ? "bad-text" : "muted");
    };
    ytTieu.addEventListener("input", veDem);
    veDem();
    ytMoTa = h("textarea", { rows: 4, value: goc.mo_ta, placeholder: "Mô tả video (tối đa 5000 byte)" });
    const macDinh = (studio.yt && studio.yt.mac_dinh && studio.yt.mac_dinh.che_do) || "private";
    ytChe = h("select", { "aria-label": "Quyền xem trên YouTube" },
      YT_CHE_DO.map(([v, t]) => h("option", { value: v, text: t, selected: v === macDinh })));
    ytNhan = h("input", { type: "checkbox", checked: true });
    ytGio = chonThoiDiem("ytgio-" + f.ten, { choNhap: false });
    yt = khungNenTang("YouTube", {
      bat: dich.includes("youtube"), khoa: !san.youtube || !f.dich.youtube.ok,
      lyDoKhoa: !san.youtube ? "chưa kết nối YouTube" : f.dich.youtube.ly_do,
    }, [
      h("label", { class: "field" }, h("span", { class: "row" }, "Tiêu đề", dem), ytTieu),
      h("label", { class: "field" }, "Mô tả", ytMoTa),
      h("div", { class: "field-row" }, h("span", { class: "flabel", text: "Quyền xem" }), ytChe),
      ytGio.el,
      h("label", { class: "check" }, ytNhan, h("span", {}, "Gắn nhãn nội dung tổng hợp (giọng lồng tiếng)")),
      f.co_srt ? h("p", { class: "muted small", text: "Có file .srt cạnh video: tự gắn phụ đề tiếng Việt." }) : null,
    ]);
  }

  // ---- cảnh báo từ các bước kiểm ----
  const ghiChu = f.buoc
    .filter((b) => b.trang_thai === "loi" || b.trang_thai === "canh_bao" || (b.trang_thai === "cho" && b.ma !== "caption"))
    .map((b) => h("div", { class: "note " + (b.trang_thai === "loi" ? "bad" : "warn") }, `${b.ten}: ${b.thong_diep}${b.chi_tiet ? " — " + b.chi_tiet : ""}`));
  const biChan = f.buoc.some((b) => (b.ma === "trung_lap" || b.ma === "ky_thuat") && b.trang_thai === "loi");

  const ketQua = h("div", { class: "result" });
  const nut = h("button", { class: "btn primary", type: "button", text: studio.dryRun ? "Đăng thử (chế độ thử)" : "Đăng", disabled: biChan });
  nut.addEventListener("click", () => dang({ f, duyet, fb, fbCap, fbKieu, fbGio, yt, ytTieu, ytMoTa, ytChe, ytNhan, ytGio, nut, ketQua }));

  const nguon = cn
    ? h("div", { class: "meta" }, "Nguồn: ", [cn.nen_tang, cn.kenh].filter(Boolean).join(" · ") || "ClipNest", " — ",
        safeHref(cn.nguon_url) ? h("a", { href: safeHref(cn.nguon_url), target: "_blank", rel: "noreferrer", text: cn.nguon_url }) : (cn.nguon_url || "không có link"))
    : null;

  return h("article", { class: "card item" },
    h("div", { class: "preview" }, media),
    h("div", {},
      h("h3", { text: goc.tieu_de || f.ten }),
      h("div", { class: "meta", text: [f.W && f.H ? `${f.W}×${f.H}` : null, f.giay != null ? `${f.giay}s` : null, `${f.MB} MB`, f.co_srt ? "có phụ đề .srt" : null].filter(Boolean).join(" · ") }),
      nguon,
      h("div", { class: "chips" },
        h("span", { class: "chip" + (f.can_duyet ? " warn" : " ok"), text: f.can_duyet ? "Chờ duyệt" : (cn ? "Đã duyệt" : "Tự thêm") }),
        f.nguon === "bank" ? h("span", { class: "chip", text: "Dự trữ" }) : null),
      ghiChu,
      duyet,
      fb ? fb.el : null,
      yt ? yt.el : null,
      h("div", { class: "actions" }, nut, h("span", { class: "muted small", text: studio.dryRun ? "Chế độ thử: không đăng thật." : "ĐĂNG THẬT lên nền tảng." })),
      ketQua));
}

function dongKetQua(nhan, r) {
  if (r.da_dang) {
    const link = safeHref(r.link);
    return h("div", { class: "note ok" }, `✓ ${nhan}: đã ${r.hen_gio ? "hẹn giờ" : "đăng"}`, link ? [" — ", h("a", { href: link, target: "_blank", rel: "noreferrer", text: link })] : null,
      (r.canh_bao || []).map((w) => h("div", { class: "small", text: w })));
  }
  if (r.DRY_RUN) return h("div", { class: "note warn", text: `${nhan}: chế độ thử, chưa đăng gì.` });
  return h("div", { class: "note bad", text: `✕ ${nhan}: ${r.ly_do || "không đăng được"}${r.loi ? " — " + [].concat(r.loi).join("; ") : ""}` });
}

/** Kiểm giờ hẹn của một khối; trả thông báo lỗi hoặc null. */
function kiemGioHen(g) {
  if (g.gio() !== "hen") return null;
  const ts = g.thoiDiem();
  if (!Number.isFinite(ts)) return "Hãy chọn giờ hẹn.";
  if (ts < Date.now() + GIO_HEN_TOI_THIEU) return "Giờ hẹn phải cách bây giờ ít nhất 15 phút.";
  return null;
}

async function dang(c) {
  const { f, duyet, fb, fbCap, fbKieu, fbGio, yt, ytTieu, ytMoTa, ytChe, ytNhan, ytGio, nut, ketQua } = c;
  const dangFb = !!fb && fb.cb.checked && !fb.cb.disabled;
  const dangYt = !!yt && yt.cb.checked && !yt.cb.disabled;
  if (!dangFb && !dangYt) return toast("Hãy bật ít nhất một nền tảng để đăng.");
  if (duyet && !duyet.querySelector("input").checked) return toast("Hãy xem clip và nguồn rồi tích ô đồng ý đăng lại.");

  let kieu = null;
  if (dangFb) {
    if (!fbCap.value.trim()) return toast("Facebook: chưa có caption.");
    kieu = (fbKieu.find((r) => r.checked) || {}).value;
    if (!kieu) return toast("Facebook: hãy chọn kiểu đăng.");
    const gio = fbGio.gio();
    const loi = kiemGioHen(fbGio);
    if (loi) return toast("Facebook: " + loi);
    if (gio === "hen" && kieu === "video") return toast("Facebook: video thường không hẹn giờ được. Dùng Reels hoặc đăng ngay.");
    if (gio === "nhap" && kieu !== "reel") return toast("Facebook: lưu nháp chỉ dùng cho Reels.");
  }
  if (dangYt) {
    const tieu = ytTieu.value.trim();
    if (!tieu) return toast("YouTube: chưa có tiêu đề.");
    if (demKyTu(tieu) > YT_TIEU_DE_MAX) return toast(`YouTube: tiêu đề ${demKyTu(tieu)} ký tự, tối đa ${YT_TIEU_DE_MAX}.`);
    const loi = kiemGioHen(ytGio);
    if (loi) return toast("YouTube: " + loi);
  }

  const dong = [];
  if (dangFb) dong.push(`Facebook ${{ reel: "Reels", video: "video thường", photos: "ảnh" }[kieu]} · ${{ ngay: "đăng ngay", hen: "hẹn " + new Date(fbGio.thoiDiem()).toLocaleString("vi-VN"), nhap: "lưu nháp" }[fbGio.gio()]}`);
  if (dangYt) dong.push(`YouTube · ${ytChe.value} · ${ytGio.gio() === "hen" ? "hẹn " + new Date(ytGio.thoiDiem()).toLocaleString("vi-VN") : "đăng ngay"}`);
  if (!studio.dryRun && !confirm(`ĐĂNG THẬT?\n\n${dong.join("\n")}\n\nVideo: ${f.ten}`)) return;

  nut.disabled = true;
  ketQua.replaceChildren(h("div", { class: "muted", text: "Đang đăng… video lớn lên YouTube có thể mất vài phút." }));
  const kq = [];
  const hienKq = () => ketQua.replaceChildren(...kq);
  try {
    // Lưu caption (bản Facebook nếu đăng Facebook, không thì ghép từ tiêu đề + mô tả YouTube) để sổ đã đăng ghi đúng
    await api("/api/caption", { path: f.duong_dan, text: dangFb ? fbCap.value.trim() : `${ytTieu.value.trim()}\n\n${ytMoTa.value.trim()}`.trim() });
    if (f.can_duyet) await api("/api/ownership", { path: f.duong_dan, note: "duyệt từ bảng điều khiển" });

    const viec = [];
    if (dangFb) viec.push("facebook");
    if (dangYt) viec.push("youtube");
    for (const [i, nenTang] of viec.entries()) {
      const xong = i === viec.length - 1;   // nơi cuối: đăng xong thì chuyển file khỏi hàng chờ
      try {
        let r, nhan;
        if (nenTang === "facebook") {
          nhan = { reel: "Facebook Reels", video: "Facebook video thường", photos: "Facebook ảnh" }[kieu];
          const gio = fbGio.gio();
          const body = { type: kieu, message: fbCap.value.trim(), ghi_so: { xong } };
          if (kieu === "photos") body.image_paths = [f.duong_dan]; else body.video_path = f.duong_dan;
          if (kieu === "reel") body.video_state = gio === "hen" ? "SCHEDULED" : gio === "nhap" ? "DRAFT" : "PUBLISHED";
          if (gio === "hen") body.scheduled_publish_time = Math.floor(fbGio.thoiDiem() / 1000);
          r = await api("/api/publish", body);
        } else {
          nhan = "YouTube";
          r = await api("/api/youtube_publish", {
            video_path: f.duong_dan, tieu_de: ytTieu.value.trim(), mo_ta: ytMoTa.value.trim(), che_do: ytChe.value, nhan_ai: ytNhan.checked,
            publish_at: ytGio.gio() === "hen" ? new Date(ytGio.thoiDiem()).toISOString() : undefined, ghi_so: { xong },
          });
        }
        kq.push(dongKetQua(nhan, r));
      } catch (e) {
        kq.push(h("div", { class: "note bad", text: `✕ ${nenTang === "facebook" ? "Facebook" : "YouTube"}: ${e.message}` }));
      }
      hienKq();
    }
  } catch (e) {
    kq.push(h("div", { class: "note bad", text: e.message }));
    hienKq();
  }
  nut.disabled = false;
  toast("Xong. Xem kết quả ở dưới thẻ video.");
}

async function themThuCong() {
  const input = $("#upload");
  const file = input.files && input.files[0];
  if (!file) return;
  try {
    const q = new URLSearchParams({ name: file.name, boi_canh: file.name.replace(/\.[^.]+$/, ""), thoi_diem: String(file.lastModified) });
    const res = await fetch("/api/upload?" + q, { method: "POST", headers: { "Content-Type": "application/octet-stream" }, body: file });
    const d = await res.json();
    if (!res.ok) throw new Error(d.loi || `Lỗi ${res.status}`);
    toast("Đã thêm video. Nhập caption rồi đăng.");
    await taiHangCho();
  } catch (e) { toast(e.message); }
  input.value = "";
}

init();
