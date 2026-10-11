/* Trang Kết nối: token Facebook, kênh YouTube của nơi đăng đang chọn, và thêm nơi đăng mới. */

let nhan = null;   // trạng thái từ bootLayout

async function init() {
  nhan = await bootLayout("ket-noi");
  if (!nhan.current) {
    $("#fb").replaceChildren(h("p", { class: "muted", text: "Chưa có nơi đăng nào. Thêm một nơi ở bên dưới." }));
  } else {
    await veFacebook();
    await veYouTube();
  }
  veThemMoi();
}

const kv = (...cap) => h("dl", { class: "kv" }, cap.flatMap(([k, v]) => [h("dt", { text: k }), h("dd", {}, v)]));
const truong = (nhanTruong, input) => h("label", { class: "field" }, nhanTruong, input);

// ---------------------------------------------------------------- Facebook
async function veFacebook() {
  const box = $("#fb");
  let c;
  try { c = await api("/api/cau_hinh"); } catch (e) { box.replaceChildren(h("div", { class: "note bad", text: e.message })); return; }

  const pageId = h("input", { type: "text", value: c.FB_PAGE_ID || "", placeholder: "Dãy số, lấy ở Facebook → Page → About" });
  const token = h("input", { type: "password", placeholder: c.co_token ? "Đã có token (" + (c.token_che || "đã ẩn") + "). Dán token mới để thay" : "Page access token", autocomplete: "off" });
  const ketQua = h("div", {});

  const luu = h("button", { class: "btn primary", type: "button", text: "Lưu và kiểm tra" });
  luu.addEventListener("click", async () => {
    luu.disabled = true;
    try {
      const r = await api("/api/cau_hinh", { page_id: pageId.value.trim(), token: token.value.trim() });
      toast("Đã lưu. Page: " + ((r.page && r.page.name) || "đã kết nối"));
      await veFacebook();
    } catch (e) { ketQua.replaceChildren(h("div", { class: "note bad", text: e.message })); }
    luu.disabled = false;
  });

  const kiem = h("button", { class: "btn", type: "button", text: "Kiểm tra token" });
  kiem.addEventListener("click", async () => {
    kiem.disabled = true;
    try {
      const t = await api("/api/token_trangthai");
      ketQua.replaceChildren(h("div", { class: "note " + (t.song ? "ok" : "bad") },
        t.song ? `Token còn dùng được${t.chu_the ? " · " + t.chu_the : ""}${t.la_page ? "" : " · lưu ý: đây là user token, sẽ tự đổi sang page token khi đăng"}`
               : `Token không dùng được: ${t.ly_do || "không rõ lý do"}`));
    } catch (e) { ketQua.replaceChildren(h("div", { class: "note bad", text: e.message })); }
    kiem.disabled = false;
  });

  const appId = h("input", { type: "text", placeholder: "App ID (developers.facebook.com → Settings → Basic)" });
  const appSecret = h("input", { type: "password", placeholder: "App Secret", autocomplete: "off" });
  const ngan = h("input", { type: "password", placeholder: "User token ngắn hạn từ Graph API Explorer", autocomplete: "off" });
  const doi = h("button", { class: "btn", type: "button", text: "Đổi sang token vĩnh viễn" });
  doi.addEventListener("click", async () => {
    doi.disabled = true;
    try {
      await api("/api/doi_token", { app_id: appId.value.trim(), app_secret: appSecret.value.trim(), token_ngan_han: ngan.value.trim(), page_id: pageId.value.trim() });
      toast("Đã đổi sang token vĩnh viễn và lưu.");
      await veFacebook();
    } catch (e) { ketQua.replaceChildren(h("div", { class: "note bad", text: e.message })); }
    doi.disabled = false;
  });

  box.replaceChildren(
    h("h2", { text: "Facebook" }),
    h("p", { class: "muted small", text: "Dùng để đăng Reels, video và ảnh lên Page." }),
    kv(["Page ID", c.FB_PAGE_ID || "chưa có"], ["Token", c.co_token ? h("span", { class: "chip ok", text: "đã có" }) : h("span", { class: "chip bad", text: "chưa có" })]),
    truong("Page ID", pageId), truong("Page access token", token),
    h("div", { class: "actions" }, luu, kiem),
    ketQua,
    h("details", { class: "more" },
      h("summary", { text: "Đổi token ngắn hạn thành token vĩnh viễn" }),
      truong("App ID", appId), truong("App Secret", appSecret), truong("User token ngắn hạn", ngan),
      h("div", { class: "actions" }, doi)));
}

// ---------------------------------------------------------------- YouTube
const HUONG_DAN_YT = [
  ["Tạo project", "Vào console.cloud.google.com, tạo một project (hoặc dùng project có sẵn)."],
  ["Bật API", "APIs & Services → Library → tìm YouTube Data API v3 → Enable."],
  ["Màn hình đồng ý OAuth", "APIs & Services → OAuth consent screen → loại External, điền tên app và email. Thêm tài khoản Google của bạn vào Test users."],
  ["Tạo OAuth client", "Credentials → Create credentials → OAuth client ID → loại Desktop app. Copy Client ID và Client secret, dán vào ô bên dưới rồi bấm Lưu Client."],
  ["Kết nối kênh", "Bấm Kết nối YouTube, chọn đúng tài khoản/kênh, tick đủ các ô quyền, bấm Cho phép."],
  ["Chuyển sang In production", "Quay lại OAuth consent screen, bấm Publish app. Nếu để Testing thì token chỉ sống 7 ngày và tự mất kết nối. Google sẽ hiện cảnh báo 'app chưa xác minh' khi bạn cho phép: bấm Advanced → Continue vì đây là app của chính bạn."],
  ["Thử đăng", "Bấm Kiểm tra sẵn sàng, rồi Thử đăng thật để biết chắc video lên được và quyền xem có được tôn trọng."],
];

function veKetQuaKiemTra(r) {
  return h("div", { class: "checks" },
    r.buoc.map((b) => h("div", { class: "note " + (b.ok ? "ok" : "bad") },
      h("b", { text: (b.ok ? "✓ " : "✕ ") + b.ten }), " — ", b.thong_diep,
      !b.ok && b.huong_dan ? h("div", { class: "small", text: "Cách sửa: " + b.huong_dan }) : null)),
    h("div", { class: "note " + (r.san_sang ? "ok" : "warn"), text: r.san_sang ? `Sẵn sàng đăng${r.kenh ? " lên kênh " + r.kenh.ten : ""}.` : "Chưa sẵn sàng: sửa các bước ✕ ở trên rồi kiểm tra lại." }));
}

function veKetQuaThu(r) {
  if (!r.chay) return h("div", { class: "note warn", text: r.ly_do });
  const tot = r.upload_ok && !r.bi_khoa_private;
  return h("div", {},
    h("div", { class: "note " + (tot ? "ok" : r.upload_ok ? "warn" : "bad") }, r.ket_luan),
    h("dl", { class: "kv" },
      h("dt", { text: "Tải lên" }), h("dd", { text: r.upload_ok ? "thành công" : "thất bại" }),
      h("dt", { text: "Yêu cầu quyền xem" }), h("dd", { text: r.che_do_yeu_cau }),
      h("dt", { text: "YouTube áp dụng" }), h("dd", { text: r.che_do_that || "—" }),
      h("dt", { text: "Video thử" }), h("dd", { text: r.da_xoa ? "đã xoá" : (r.video_id ? "còn trên kênh, cần xoá tay" : "không có") })));
}

async function veYouTube() {
  const box = $("#yt");
  let c;
  try { c = await api("/api/youtube"); } catch (e) { box.replaceChildren(h("div", { class: "note bad", text: e.message })); return; }

  const id = h("input", { type: "text", placeholder: c.co_client ? "Đã có (" + c.client_id_che + "). Dán Client ID mới để thay" : "123456789-abc….apps.googleusercontent.com" });
  const secret = h("input", { type: "password", placeholder: "Client secret", autocomplete: "off" });
  const ketQua = h("div", {});

  const luu = h("button", { class: "btn primary", type: "button", text: "Lưu Client" });
  luu.addEventListener("click", async () => {
    try { await api("/api/youtube_cau_hinh", { client_id: id.value.trim(), client_secret: secret.value.trim() }); toast("Đã lưu."); await veYouTube(); }
    catch (e) { ketQua.replaceChildren(h("div", { class: "note bad", text: e.message })); }
  });

  const noi = h("button", { class: "btn primary", type: "button", text: c.co_refresh_token ? "Kết nối lại YouTube" : "Kết nối YouTube", disabled: !c.co_client });
  noi.addEventListener("click", async () => {
    try {
      const r = await api("/api/youtube_auth_url");
      window.open(r.url, "_blank", "noopener");
      ketQua.replaceChildren(h("div", { class: "note" }, "Đã mở trang Google. Cho phép xong thì quay lại đây và bấm Kiểm tra sẵn sàng."));
    } catch (e) { ketQua.replaceChildren(h("div", { class: "note bad", text: e.message })); }
  });

  const kiem = h("button", { class: "btn", type: "button", text: "Kiểm tra sẵn sàng", disabled: !c.co_client });
  kiem.addEventListener("click", async () => {
    kiem.disabled = true;
    ketQua.replaceChildren(h("div", { class: "muted", text: "Đang kiểm tra…" }));
    try { ketQua.replaceChildren(veKetQuaKiemTra(await api("/api/youtube_san_sang"))); }
    catch (e) { ketQua.replaceChildren(h("div", { class: "note bad", text: e.message })); }
    kiem.disabled = false;
  });

  const thu = h("button", { class: "btn", type: "button", text: "Thử đăng thật (video thử, tự xoá)", disabled: !c.co_refresh_token });
  thu.addEventListener("click", async () => {
    if (!confirm("Tải một video thử 1 giây lên kênh YouTube ở chế độ 'không công khai', kiểm tra rồi XOÁ ngay?\n\n"
      + "Tốn 1 lượt upload trong hạn mức ngày. Cần đang ở chế độ ĐĂNG THẬT.")) return;
    thu.disabled = true;
    ketQua.replaceChildren(h("div", { class: "muted", text: "Đang tải video thử lên YouTube…" }));
    try { ketQua.replaceChildren(veKetQuaThu(await api("/api/youtube_thu_dang", {}))); }
    catch (e) { ketQua.replaceChildren(h("div", { class: "note bad", text: e.message })); }
    thu.disabled = false;
  });

  const ngat = h("button", { class: "btn danger", type: "button", text: "Ngắt kết nối", disabled: !c.co_refresh_token });
  ngat.addEventListener("click", async () => {
    if (!confirm("Ngắt kết nối kênh YouTube của nơi đăng này?")) return;
    try { await api("/api/youtube_ngat", {}); toast("Đã ngắt kết nối."); await veYouTube(); }
    catch (e) { ketQua.replaceChildren(h("div", { class: "note bad", text: e.message })); }
  });

  box.replaceChildren(
    h("h2", { text: "YouTube" }),
    h("p", { class: "muted small", text: "Dùng để đăng và quản lý video trên kênh, kèm phụ đề .srt nếu có." }),
    kv(["Client", c.co_client ? h("span", { class: "chip ok", text: "đã có" }) : h("span", { class: "chip bad", text: "chưa có" })],
       ["Kênh", c.co_refresh_token ? h("span", { class: "chip ok", text: "đã kết nối" }) : h("span", { class: "chip bad", text: "chưa kết nối" })],
       ["Redirect URI", c.redirect_uri || ""]),
    h("details", { class: "more", open: !c.co_client },
      h("summary", { text: "Hướng dẫn thiết lập từ đầu (7 bước)" }),
      h("ol", { class: "steps" }, HUONG_DAN_YT.map(([t, d]) => h("li", {}, h("b", { text: t + ". " }), d))),
      h("p", { class: "muted small" },
        "Giới hạn cần biết: mỗi project mặc định được 100 lượt đăng video mỗi ngày và 10.000 đơn vị cho các thao tác khác (sửa, xoá, liệt kê). ",
        "Nếu YouTube ép video về riêng tư, project cần qua audit của Google: phép Thử đăng thật sẽ cho biết bạn có bị không.")),
    truong("Client ID", id), truong("Client secret", secret),
    h("div", { class: "actions" }, luu, noi, kiem, thu, ngat),
    ketQua);
}

// ---------------------------------------------------------------- Thêm nơi đăng
function veThemMoi() {
  const slug = h("input", { type: "text", placeholder: "vd: reup-am-thuc (chữ thường, số, gạch ngang)" });
  const ten = h("input", { type: "text", placeholder: "Tên hiển thị" });
  const pid = h("input", { type: "text", placeholder: "Page ID Facebook (có thể điền sau)" });
  const cn = h("input", { type: "checkbox", checked: true });
  const ketQua = h("div", {});
  const tao = h("button", { class: "btn primary", type: "button", text: "Thêm nơi đăng" });
  tao.addEventListener("click", async () => {
    tao.disabled = true;
    try {
      await api("/api/tao_khong_gian", { slug: slug.value.trim(), ten: ten.value.trim() || slug.value.trim(), page_id: pid.value.trim() || undefined, che_do: cn.checked ? "reup" : undefined });
      await api("/api/chon_khong_gian", { slug: slug.value.trim() });
      location.reload();
    } catch (e) { ketQua.replaceChildren(h("div", { class: "note bad", text: e.message })); }
    tao.disabled = false;
  });
  $("#moi").replaceChildren(
    h("h2", { text: "Thêm nơi đăng" }),
    h("p", { class: "muted small", text: "Mỗi Page Facebook hoặc kênh YouTube là một nơi đăng riêng, có token riêng." }),
    truong("Mã (slug)", slug), truong("Tên", ten), truong("Page ID Facebook", pid),
    h("label", { class: "check" }, cn, h("span", {}, "Nhận video từ ClipNest (ClipNest chỉ gửi vào nơi đăng bật mục này)")),
    h("div", { class: "actions" }, tao), ketQua);
}

init();
