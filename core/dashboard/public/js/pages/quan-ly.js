/* Trang Quản lý: bài đã đăng của nơi đăng đang chọn, đọc trực tiếp từ Facebook và YouTube.
   Mỗi bài xem được link, sửa caption (Facebook) hoặc tiêu đề + mô tả + quyền xem + giờ hẹn (YouTube), và xoá. */

const TABS = ["facebook", "hen-gio", "youtube"];
const NHAN_CHE_DO = { public: "Công khai", unlisted: "Không công khai", private: "Riêng tư" };
const NHAN_LOAI_FB = { video: "Video / Reels", photo: "Ảnh", album: "Album", text: "Chữ", link: "Link" };
const YT_TIEU_DE_MAX = 100;

const trang = { tab: "facebook", dryRun: true };

async function init() {
  const st = await bootLayout("quan-ly");
  trang.dryRun = st.dryRun;
  trang.tab = TABS.includes(location.hash.slice(1)) ? location.hash.slice(1) : "facebook";
  for (const b of document.querySelectorAll(".tab")) {
    b.addEventListener("click", () => chonTab(b.dataset.tab));
  }
  $("#btn-reload").addEventListener("click", tai);
  window.addEventListener("hashchange", () => {   // nút lùi/tiến của trình duyệt
    const t = location.hash.slice(1);
    if (TABS.includes(t) && t !== trang.tab) chonTab(t);
  });
  document.addEventListener("studio:mode", (e) => { trang.dryRun = e.detail; veGhiChuCheDo(); });
  chonTab(trang.tab);
}

function chonTab(ten) {
  trang.tab = ten;
  history.replaceState(null, "", "#" + ten);
  for (const b of document.querySelectorAll(".tab")) b.setAttribute("aria-selected", String(b.dataset.tab === ten));
  veGhiChuCheDo();
  tai();
}

function veGhiChuCheDo() {
  $("#notice").replaceChildren(trang.dryRun
    ? h("div", { class: "note warn", text: "Chế độ thử: danh sách vẫn đọc thật, nhưng sửa và xoá chưa thực hiện lên nền tảng." })
    : "");
}

async function tai() {
  const box = $("#list");
  box.replaceChildren(h("p", { class: "muted", text: "Đang tải từ nền tảng…" }));
  try {
    let the;
    if (trang.tab === "facebook") {
      const r = await api("/api/fb_bai?limit=25");
      the = (r.bai_viet || []).map((p) => theFacebook(p, false));   // không map(theFacebook): chỉ số mảng sẽ thành henGio
    } else if (trang.tab === "hen-gio") {
      const r = await api("/api/fb_hen_gio");
      the = (r.bai_hen_gio || []).map((p) => theFacebook(p, true));
    } else {
      const r = await api("/api/yt_video?limit=25");
      the = (r.video || []).map(theYouTube);
    }
    box.replaceChildren(...(the.length ? the : [h("div", { class: "card empty" }, h("p", { text: "Chưa có bài nào." }))]));
  } catch (e) {
    box.replaceChildren(h("div", { class: "note bad" }, e.message + " ", h("a", { href: "ket-noi.html", text: "Kiểm tra kết nối" })));
  }
}

/** Sau khi gỡ một thẻ: hết thẻ thì hiện trạng thái trống thay vì để khoảng trắng. */
function kiemTrong() {
  const box = $("#list");
  if (!box.querySelector("article")) box.replaceChildren(h("div", { class: "card empty" }, h("p", { text: "Chưa có bài nào." })));
}

function ketQuaThuoc(r) {
  if (r.DRY_RUN) return { loai: "warn", text: "Chế độ thử: chưa thực hiện gì lên nền tảng." };
  return null;
}

// ---------------------------------------------------------------- Facebook
function theFacebook(p, henGio = false) {
  const caption = h("p", { class: "text", text: p.caption || "(không có caption)" });
  const vung = h("div", {});
  const the = h("article", { class: "card post no-thumb" });
  const nut = (nhan, cls, fn) => h("button", { class: "btn " + cls, type: "button", text: nhan, onclick: fn });

  const sua = nut("Sửa caption", "", () => {
    const ta = h("textarea", { rows: 5, value: p.caption || "" });
    const ghi = nut("Lưu", "primary", async () => {
      if (!ta.value.trim()) return toast("Caption không được để trống.");
      ghi.disabled = true;
      try {
        const r = await api("/api/fb_sua", { post_id: p.id, message: ta.value.trim() });
        const kq = ketQuaThuoc(r);
        if (kq) { vung.replaceChildren(h("div", { class: "note " + kq.loai, text: kq.text })); }
        else if (r.da_sua) { p.caption = ta.value.trim(); caption.textContent = p.caption; vung.replaceChildren(); toast("Đã sửa caption."); }
        else vung.replaceChildren(h("div", { class: "note bad", text: r.loi || r.ly_do || "Không sửa được." }));
      } catch (e) { vung.replaceChildren(h("div", { class: "note bad", text: e.message })); }
      ghi.disabled = false;
    });
    vung.replaceChildren(h("div", { class: "edit" }, ta, h("div", { class: "actions" }, ghi, nut("Đóng", "", () => vung.replaceChildren()))));
  });

  const xoa = nut(henGio ? "Huỷ bài hẹn giờ" : "Xoá bài", "danger", async () => {
    if (!confirm(`${henGio ? "Huỷ bài hẹn giờ" : "Xoá bài"} này khỏi Facebook?\n\n${(p.caption || "").slice(0, 160)}\n\nKhông hoàn tác được.`)) return;
    xoa.disabled = true;
    try {
      const r = await api("/api/fb_xoa", { post_id: p.id, confirm: true });
      const kq = ketQuaThuoc(r);
      if (kq) vung.replaceChildren(h("div", { class: "note " + kq.loai, text: kq.text }));
      else if (r.da_xoa) { the.remove(); kiemTrong(); toast("Đã xoá."); }
      else vung.replaceChildren(h("div", { class: "note bad", text: r.ly_do || "Không xoá được." }));
    } catch (e) { vung.replaceChildren(h("div", { class: "note bad", text: e.message })); }
    xoa.disabled = false;
  });

  const link = safeHref(p.link);
  const dem = [p.like != null ? `${p.like} thích` : null, p.comment != null ? `${p.comment} bình luận` : null, p.share ? `${p.share} chia sẻ` : null].filter(Boolean);
  the.append(h("div", {},
    h("div", { class: "row" },
      henGio ? h("span", { class: "chip warn", text: "Hẹn giờ" }) : h("span", { class: "chip", text: NHAN_LOAI_FB[p.loai] || p.loai || "Bài đăng" }),
      h("span", { class: "muted small", text: henGio ? `Lên lúc ${fmtDate(p.hen_luc)}` : fmtDate(p.ngay) })),
    caption,
    dem.length ? h("div", { class: "meta" }, dem.join(" · ")) : null,
    h("div", { class: "actions" },
      link ? h("a", { class: "btn", href: link, target: "_blank", rel: "noreferrer", text: "Mở trên Facebook" }) : null,
      sua, xoa),
    vung));
  return the;
}

// ---------------------------------------------------------------- YouTube
const demKyTu = (s) => [...s].length;
/** ISO -> giá trị cho input datetime-local theo giờ máy. */
function sangGioMay(iso) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const p = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
}

function theYouTube(v) {
  const vung = h("div", {});
  const tieuDe = h("h3", { text: v.tieu_de || "(không tiêu đề)" });
  const moTa = h("p", { class: "text", text: v.mo_ta ? (v.mo_ta.length > 300 ? v.mo_ta.slice(0, 300) + "…" : v.mo_ta) : "" });
  const chipChe = h("span", { class: "chip " + (v.che_do === "public" ? "ok" : "warn"), text: NHAN_CHE_DO[v.che_do] || v.che_do || "" });
  const chipHen = h("span", { class: "chip warn", text: v.hen_gio ? `Hẹn công khai ${fmtDate(v.hen_gio)}` : "" });
  chipHen.hidden = !v.hen_gio;
  const anh = safeHref(v.anh);   // chỉ dùng ảnh bìa khi hiển thị được: cột ảnh và nội dung phải khớp với việc có <img>
  const the = h("article", { class: "card post" + (anh ? "" : " no-thumb") });
  const nut = (nhan, cls, fn) => h("button", { class: "btn " + cls, type: "button", text: nhan, onclick: fn });

  const veLai = () => {
    tieuDe.textContent = v.tieu_de || "(không tiêu đề)";
    moTa.textContent = v.mo_ta ? (v.mo_ta.length > 300 ? v.mo_ta.slice(0, 300) + "…" : v.mo_ta) : "";
    chipChe.textContent = NHAN_CHE_DO[v.che_do] || v.che_do || "";
    chipChe.className = "chip " + (v.che_do === "public" ? "ok" : "warn");
    chipHen.textContent = v.hen_gio ? `Hẹn công khai ${fmtDate(v.hen_gio)}` : "";
    chipHen.hidden = !v.hen_gio;
  };

  const sua = nut("Sửa", "", () => {
    const tieu = h("input", { type: "text", value: v.tieu_de || "" });
    const dem = h("span", { class: "small" });
    const veDem = () => { const n = demKyTu(tieu.value); dem.textContent = `${n}/${YT_TIEU_DE_MAX}`; dem.className = "small " + (n > YT_TIEU_DE_MAX ? "bad-text" : "muted"); };
    tieu.addEventListener("input", veDem);
    veDem();
    const mo = h("textarea", { rows: 6, value: v.mo_ta || "" });
    const che = h("select", { "aria-label": "Quyền xem" },
      Object.entries(NHAN_CHE_DO).map(([k, t]) => h("option", { value: k, text: t, selected: k === v.che_do })));
    const hen = h("input", { type: "datetime-local", value: v.hen_gio ? sangGioMay(v.hen_gio) : "" });
    const coHen = h("input", { type: "checkbox", checked: !!v.hen_gio });
    const veHen = () => { hen.hidden = !coHen.checked; che.disabled = coHen.checked; };
    coHen.addEventListener("change", veHen);
    veHen();
    const ghi = nut("Lưu", "primary", async () => {
      const t = tieu.value.trim();
      if (!t) return toast("Tiêu đề không được để trống.");
      if (demKyTu(t) > YT_TIEU_DE_MAX) return toast(`Tiêu đề ${demKyTu(t)} ký tự, tối đa ${YT_TIEU_DE_MAX}.`);
      let publish_at;   // không gửi = giữ nguyên; "" = gỡ giờ hẹn
      if (coHen.checked) {
        const ts = hen.value ? new Date(hen.value).getTime() : NaN;
        if (!Number.isFinite(ts)) return toast("Hãy chọn giờ hẹn.");
        if (ts < Date.now() + 15 * 60_000) return toast("Giờ hẹn phải cách bây giờ ít nhất 15 phút.");
        publish_at = new Date(ts).toISOString();
      } else if (v.hen_gio) publish_at = "";
      ghi.disabled = true;
      try {
        const r = await api("/api/yt_sua", { video_id: v.id, tieu_de: t, mo_ta: mo.value.trim(), che_do: che.value, publish_at });
        const kq = ketQuaThuoc(r);
        if (kq) vung.replaceChildren(h("div", { class: "note " + kq.loai, text: kq.text }));
        else if (r.da_sua) {
          v.tieu_de = t; v.mo_ta = mo.value.trim(); v.che_do = r.che_do || che.value; v.hen_gio = r.hen_gio || null;
          veLai(); vung.replaceChildren(); toast("Đã cập nhật video.");
        } else vung.replaceChildren(h("div", { class: "note bad", text: [r.ly_do, ...(r.loi || [])].filter(Boolean).join(": ") || "Không sửa được." }));
      } catch (e) { vung.replaceChildren(h("div", { class: "note bad", text: e.message })); }
      ghi.disabled = false;
    });
    vung.replaceChildren(h("div", { class: "edit" },
      h("label", { class: "field" }, h("span", { class: "row" }, "Tiêu đề", dem), tieu),
      h("label", { class: "field" }, "Mô tả", mo),
      h("div", { class: "field-row" }, h("span", { class: "flabel", text: "Quyền xem" }), che),
      h("label", { class: "check" }, coHen, h("span", {}, "Hẹn giờ công khai (video để riêng tư tới giờ đó)")), hen,
      h("div", { class: "actions" }, ghi, nut("Đóng", "", () => vung.replaceChildren()))));
  });

  const xoa = nut("Xoá video", "danger", async () => {
    if (!confirm(`Xoá video này khỏi kênh YouTube?\n\n${v.tieu_de}\n\nKhông hoàn tác được.`)) return;
    xoa.disabled = true;
    try {
      const r = await api("/api/yt_xoa", { video_id: v.id, confirm: true });
      const kq = ketQuaThuoc(r);
      if (kq) vung.replaceChildren(h("div", { class: "note " + kq.loai, text: kq.text }));
      else if (r.da_xoa) { the.remove(); kiemTrong(); toast("Đã xoá video."); }
      else vung.replaceChildren(h("div", { class: "note bad", text: r.ly_do || "Không xoá được." }));
    } catch (e) { vung.replaceChildren(h("div", { class: "note bad", text: e.message })); }
    xoa.disabled = false;
  });

  const link = safeHref(v.link), studioLink = safeHref(v.studio);
  if (anh) the.append(h("img", { src: anh, alt: "" }));
  the.append(h("div", {},
    tieuDe,
    h("div", { class: "row" }, chipChe, chipHen,
      h("span", { class: "muted small", text: [fmtDate(v.dang_luc), v.luot_xem != null ? `${v.luot_xem} lượt xem` : null].filter(Boolean).join(" · ") })),
    moTa,
    h("div", { class: "actions" },
      link ? h("a", { class: "btn", href: link, target: "_blank", rel: "noreferrer", text: "Mở trên YouTube" }) : null,
      studioLink ? h("a", { class: "btn", href: studioLink, target: "_blank", rel: "noreferrer", text: "YouTube Studio" }) : null,
      sua, xoa),
    vung));
  return the;
}

init();
