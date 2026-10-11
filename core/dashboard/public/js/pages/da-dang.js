/* Trang Đã đăng: sổ các bài đã đăng của nơi đăng đang chọn (posts/luu/). */

const NHAN_LOAI = { REEL: "Facebook Reels", YOUTUBE: "YouTube", ẢNH: "Facebook ảnh", ALBUM: "Facebook album", CHỮ: "Facebook" };

async function init() {
  await bootLayout("da-dang");
  const box = $("#list");
  let bai;
  try { bai = (await api("/api/luu_tru")).bai || []; }
  catch (e) { box.replaceChildren(h("div", { class: "note bad", text: e.message })); return; }
  if (!bai.length) {
    box.replaceChildren(h("div", { class: "card empty" }, h("p", { text: "Chưa có bài nào được đăng ở nơi đăng này." })));
    return;
  }
  box.replaceChildren(...bai.map((b) => {
    const loai = String(b.loai || "");
    const nhan = Object.entries(NHAN_LOAI).find(([k]) => loai.toUpperCase().startsWith(k))?.[1] || (loai || "Bài đăng");
    const link = safeHref(b.link);
    const tieuDe = (b.caption || "").split("\n").map((l) => l.trim()).find(Boolean) || b.id;
    return h("article", { class: "card" },
      h("div", { class: "row" },
        h("span", { class: "chip", text: nhan }),
        h("span", { class: "muted small", text: fmtDate(b.ngay) })),
      h("h3", { text: tieuDe }),
      link ? h("a", { href: link, target: "_blank", rel: "noreferrer", text: link }) : h("span", { class: "muted", text: "Chưa có link" }));
  }));
}

init();
