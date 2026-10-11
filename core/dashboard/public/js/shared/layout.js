/* Thanh trên dùng chung: tên, điều hướng, chọn nơi đăng (page/kênh) và công tắc chế độ thử / đăng thật. */

const PAGES = [
  { href: "index.html", ten: "Đăng bài", ma: "dang" },
  { href: "quan-ly.html", ten: "Quản lý", ma: "quan-ly" },
  { href: "ket-noi.html", ten: "Kết nối", ma: "ket-noi" },
];

/** Dựng thanh trên rồi trả về { dests, current, dryRun } để trang dùng tiếp. */
async function bootLayout(active) {
  const bar = h("header", { class: "topbar" });
  document.body.prepend(bar);
  bar.append(
    h("span", { class: "brand" }, "Studio"),
    h("nav", { class: "nav", "aria-label": "Các trang" },
      PAGES.map((p) => h("a", { href: p.href, text: p.ten, "aria-current": p.ma === active ? "page" : null }))),
    h("span", { class: "spacer" }),
  );

  const state = { dests: [], current: null, dryRun: true };
  try {
    const kg = await api("/api/khong_gian");
    state.dests = kg.danh_sach || [];
    state.current = state.dests.find((d) => d.dang_chon) || null;
  } catch (e) {
    bar.append(h("span", { class: "chip bad", text: "Không đọc được danh sách nơi đăng: " + e.message }));
    return state;
  }

  if (state.dests.length) {
    const sel = h("select", { "aria-label": "Nơi đăng" },
      state.dests.map((d) => h("option", { value: d.slug, text: d.ten || d.slug, selected: d.dang_chon })));
    sel.addEventListener("change", async () => {
      try { await api("/api/chon_khong_gian", { slug: sel.value }); location.reload(); }
      catch (e) { toast(e.message); }
    });
    bar.append(h("label", { class: "dest" }, h("span", { class: "muted small", text: "Đăng vào" }), sel));
  }

  try {
    const cfg = await api("/api/cau_hinh");
    state.dryRun = !!cfg.DRY_RUN;
  } catch { /* chưa có .env: coi như chế độ thử */ }
  const mode = h("button", { class: "mode", type: "button" });
  const veMode = () => {
    mode.className = "mode " + (state.dryRun ? "test" : "live");
    mode.textContent = state.dryRun ? "Chế độ thử: chưa đăng thật" : "ĐĂNG THẬT";
    mode.title = "Bấm để đổi giữa chế độ thử và đăng thật";
  };
  mode.addEventListener("click", async () => {
    const sang = !state.dryRun;   // true = bật chế độ thử
    if (!sang && !confirm("Bật ĐĂNG THẬT? Từ giờ bấm Đăng sẽ lên Facebook / YouTube thật.")) return;
    try {
      const r = await api("/api/dryrun", { on: sang });
      state.dryRun = !!r.DRY_RUN;
      veMode();
      document.dispatchEvent(new CustomEvent("studio:mode", { detail: state.dryRun }));
    } catch (e) { toast(e.message); }
  });
  veMode();
  bar.append(mode);
  return state;
}
