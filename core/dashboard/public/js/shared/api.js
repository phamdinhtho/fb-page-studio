/* Hàm dùng chung cho mọi trang: gọi API, dựng DOM, thông báo. Dữ liệu từ server luôn gán bằng textContent. */

const $ = (sel, root = document) => root.querySelector(sel);

/** Gọi API JSON của Studio. Lỗi HTTP hoặc {loi} đều ném Error với thông báo tiếng Việt. */
async function api(path, body, method) {
  const res = await fetch(path, body === undefined ? {} : {
    method: method || "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
  });
  let data = {};
  try { data = await res.json(); } catch { /* thân rỗng */ }
  if (!res.ok || (data && data.loi && !res.ok)) throw new Error(data.loi || `Lỗi ${res.status}`);
  return data;
}

/** Dựng phần tử: h("div", { class: "card", onclick: fn }, "chữ", otherNode). Chuỗi con luôn thành text, không bao giờ là HTML. */
function h(tag, props, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v == null || v === false) continue;
    if (k === "class") el.className = v;
    else if (k === "text") el.textContent = v;
    else if (k.startsWith("on") && typeof v === "function") el.addEventListener(k.slice(2), v);
    else if (k in el && typeof v !== "object") el[k] = v;
    else el.setAttribute(k, v === true ? "" : v);
  }
  for (const kid of kids.flat()) {
    if (kid == null || kid === false) continue;
    el.append(kid.nodeType ? kid : document.createTextNode(String(kid)));
  }
  return el;
}

let _toastTimer = null;
function toast(msg, ms = 4200) {
  let t = $("#toast");
  if (!t) { t = h("div", { id: "toast", class: "toast", role: "status" }); document.body.append(t); }
  t.textContent = msg;
  t.classList.add("on");
  clearTimeout(_toastTimer);
  _toastTimer = setTimeout(() => t.classList.remove("on"), ms);
}

function fmtDate(iso) {
  if (!iso) return "";
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "" : d.toLocaleString("vi-VN", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" });
}

/** Chỉ cho phép http(s) làm href: link đến từ dữ liệu bên ngoài (ClipNest, nền tảng). */
function safeHref(url) {
  return /^https?:\/\//i.test(url || "") ? url : null;
}
