/* taja market — pages/product.js: صفحة المنتج + إرسال الطلب */
import { config } from "../config.js";
import { $, esc, formatMoney, imgUrl, splitDescription, discountPercent, isImgUrl, setLoading, waLink } from "../utils.js";
import { initStoreUi } from "../ui.js";
import { apiPost } from "../api.js";
import { loadProduct, syncCatalog, cachedCatalog, onCatalog } from "../sync.js";
import { productCardHtml, bindBrokenImages } from "../card.js";

initStoreUi();

const id = new URLSearchParams(location.search).get("id");
const state = $("pState"), view = $("productView"), form = $("orderForm"), bar = $("stickyCta");
let product = null, maxQty = 99, canOrder = false, shownId = null;

const fail = (msg, retry) => {
  view.hidden = true; state.hidden = false; canOrder = false; updateBar();
  state.innerHTML = esc(msg) + (retry ? '<br><button type="button" class="btn btn-blue" id="retry">إعادة المحاولة</button>' : '<br><a class="btn btn-main" href="index.html">العودة للمتجر</a>');
  const r = $("retry"); if (r) r.onclick = load;
};

function skeleton() {
  state.hidden = false;
  state.innerHTML = '<div class="pskel" aria-hidden="true"><div class="skel-box"></div><div><div class="skel-box"></div></div></div><span class="sr-only">جاري تحميل المنتج...</span>';
}

async function load() {
  if (!id) return fail("المنتج غير موجود");
  if (!shownId) skeleton();
  try {
    const p = await loadProduct(id, (data) => {
      if (data && (!data.status || data.status === "active")) show(data);
    });
    if (!p || (p.status && p.status !== "active")) return fail("هذا المنتج غير متوفر حاليًا");
    if (!shownId) show(p);
  } catch (err) {
    if (err.code === "not_found") return fail("هذا المنتج غير متوفر حاليًا");
    if (!shownId) fail(err.message, true);
  }
}

// وصف: فقرات + قوائم نقطية
const BULLET = /^\s*(?:[-•*·▪●✔✓✅☑️⭐]+)\s*/;
function renderDescription(text) {
  const out = [];
  text.split(/\n{2,}/).forEach(block => {
    let list = [], para = [];
    const flushList = () => { if (list.length) out.push("<ul>" + list.map(t => "<li>" + esc(t) + "</li>").join("") + "</ul>"); list = []; };
    const flushPara = () => { if (para.length) out.push("<p>" + para.map(esc).join("<br>") + "</p>"); para = []; };
    block.split("\n").forEach(line => {
      if (!line.trim()) return;
      if (BULLET.test(line)) { flushPara(); list.push(line.replace(BULLET, "")); } else { flushList(); para.push(line.trim()); }
    });
    flushList(); flushPara();
  });
  return out.join("");
}

function setMeta(p) {
  document.title = p.name + " | " + config.siteName;
  const desc = (p.summary || splitDescription(p.description).text.replace(/\s+/g, " ").slice(0, 150) || config.description);
  let m = document.querySelector('meta[name="description"]'); if (!m) { m = document.createElement("meta"); m.name = "description"; document.head.appendChild(m); } m.content = desc;
  const og = (k, v) => { let t = document.querySelector('meta[property="' + k + '"]'); if (!t) { t = document.createElement("meta"); t.setAttribute("property", k); document.head.appendChild(t); } t.content = v; };
  og("og:title", p.name); og("og:description", desc); og("og:type", "product");
  if (isImgUrl(p.image1)) og("og:image", imgUrl(p.image1, 800));
  // بيانات منظمة (Product) لمحركات البحث
  let ld = $("ld"); if (!ld) { ld = document.createElement("script"); ld.type = "application/ld+json"; ld.id = "ld"; document.head.appendChild(ld); }
  ld.textContent = JSON.stringify({
    "@context": "https://schema.org", "@type": "Product", name: p.name, description: desc,
    image: [p.image1, p.image2, p.image3, p.image4].filter(isImgUrl).map(u => imgUrl(u, 900)),
    offers: { "@type": "Offer", priceCurrency: "MAD", price: Number(p.price), url: location.href, availability: Number(p.stock) > 0 ? "https://schema.org/InStock" : "https://schema.org/OutOfStock" }
  });
}

function show(p) {
  const first = shownId !== p.id;
  product = p; shownId = p.id; setMeta(p);
  $("crumbName").textContent = p.name;
  $("pTitle").textContent = p.name;
  $("pSubtitle").textContent = p.subtitle || ""; $("pSubtitle").hidden = !p.subtitle;
  $("oSumName").textContent = p.name; $("oSumPrice").textContent = formatMoney(p.price);
  const sumImg = $("oSumImg"); sumImg.hidden = !isImgUrl(p.image1); if (isImgUrl(p.image1)) { sumImg.src = imgUrl(p.image1, 150); sumImg.alt = p.name; }
  $("pPrice").textContent = $("sPrice").textContent = formatMoney(p.price);

  const off = discountPercent(p);
  $("pOld").hidden = $("pOff").hidden = $("pSave").hidden = !off;
  if (off) { $("pOld").textContent = formatMoney(p.oldPrice); $("pOff").textContent = "-" + off + "%"; $("pSave").textContent = "وفّرت " + formatMoney(Number(p.oldPrice) - Number(p.price)); }

  const stock = Number(p.stock) || 0, inStock = stock > 0, low = Number((((cachedCatalog() || {}).value || {}).settings || {}).lowStockThreshold) || config.products.lowStock;
  $("pStatus").textContent = inStock ? "متوفر" : "نفد المخزون";
  $("pStatus").className = "pill " + (inStock ? "in" : "no");
  $("pStock").textContent = inStock && stock <= low ? "باقي " + stock + " قطع فقط" : "";
  maxQty = inStock ? Math.min(stock, 99) : 0;
  $("pRibbon").innerHTML = (off ? '<span class="rb-off">خصم <bdi>' + off + "%</bdi></span>" : "") + (inStock && stock <= low ? '<span class="rb-low">الكمية محدودة</span>' : "") + (p.featured ? '<span class="rb-feat">⭐ مميّز</span>' : "");
  $("pRibbon").hidden = !$("pRibbon").innerHTML;

  const imgs = ["image1", "image2", "image3", "image4"].map(k => p[k]).filter(isImgUrl);
  if (first || $("gTrack").dataset.sig !== imgs.join("|")) {
    $("gTrack").dataset.sig = imgs.join("|");
    $("gTrack").innerHTML = imgs.length
      ? imgs.map((u, i) => '<div class="gslide"><img src="' + esc(imgUrl(u, 900)) + '" alt="' + esc(p.name) + (imgs.length > 1 ? " - صورة " + (i + 1) : "") + '" width="900" height="900"' + (i ? ' loading="lazy"' : ' fetchpriority="high"') + ' decoding="async"></div>').join("")
      : '<div class="gslide" style="font-size:4rem;background:var(--color-bg)" role="img" aria-label="لا توجد صورة">🧸</div>';
    $("gDots").innerHTML = imgs.length > 1 ? imgs.map((_, i) => "<i" + (i ? "" : ' class="on"') + "></i>").join("") : "";
    $("gThumbs").innerHTML = imgs.length > 1 ? imgs.map((u, i) => '<button type="button" class="gthumb' + (i ? "" : " on") + '" data-i="' + i + '" aria-label="صورة ' + (i + 1) + '"><img src="' + esc(imgUrl(u, 150)) + '" alt="" width="64" height="64"></button>').join("") : "";
  }

  const d = splitDescription(p.description);
  const text = d.text ? renderDescription(d.text) : "";
  const gifs = d.gifs.map(u => '<img src="' + esc(u) + '" alt="عرض توضيحي للمنتج" loading="lazy" decoding="async" width="560" height="560">').join("");
  $("pDesc").hidden = !(text || gifs);
  $("pDescBody").innerHTML = text + gifs;

  // مميزات: من عمود features (سطر لكل ميزة)، وإلا من النقاط الموجودة في الوصف
  let feats = String(p.features || "").split(/\n|\|/).map(x => x.replace(BULLET, "").trim()).filter(Boolean);
  if (!feats.length) feats = d.text.split("\n").filter(l => BULLET.test(l)).map(l => l.replace(BULLET, "").trim()).filter(Boolean);
  feats = feats.slice(0, 8);
  $("featSec").hidden = !feats.length;
  $("featList").innerHTML = feats.map(f => "<li>" + esc(f) + "</li>").join("");
  updateWa();

  [].forEach.call(form.querySelectorAll("input,textarea,button"), el => { el.disabled = !inStock; });
  $("oBtn").textContent = inStock ? "تأكيد الطلب" : "نفد المخزون";
  if (first) $("qtyInput").value = 1;
  total();
  document.querySelectorAll("[data-go-order]").forEach(a => { a.hidden = !inStock; });
  canOrder = inStock;
  if (navigator.share) { $("shareBtn").hidden = false; $("shareBtn").onclick = () => navigator.share({ title: p.name, url: location.href }).catch(() => {}); }

  state.hidden = true; view.hidden = false;
  updateBar();
  if (first) related();
}

function updateWa() {
  if (!product) return;
  const st = (((cachedCatalog() || {}).value || {}).settings) || {};
  const link = waLink(st.whatsapp, (st.whatsappMessage || "السلام عليكم، أريد الاستفسار عن") + " " + product.name + "\n" + location.href);
  $("pWa").hidden = !link; if (link) $("pWa").href = link;
}
onCatalog(updateWa);

const track = $("gTrack");
track.onscroll = () => { const i = Math.round(Math.abs(track.scrollLeft) / (track.clientWidth || 1)); [].forEach.call($("gDots").children, (d, k) => d.classList.toggle("on", k === i)); [].forEach.call($("gThumbs").children, (d, k) => d.classList.toggle("on", k === i)); };
$("gThumbs").onclick = e => { const b = e.target.closest(".gthumb"); if (b) track.children[Number(b.dataset.i)].scrollIntoView({ behavior: "smooth", inline: "center", block: "nearest" }); };

function goOrder(e) {
  if (e) e.preventDefault();
  const box = $("orderBox");
  box.scrollIntoView({ behavior: "smooth", block: "start" });
  if (history.replaceState) history.replaceState(null, "", "#orderBox");
  box.classList.remove("flash"); void box.offsetWidth; box.classList.add("flash");
  if (matchMedia("(pointer:fine)").matches) setTimeout(() => $("oName").focus({ preventScroll: true }), 600);
}
document.querySelectorAll("[data-go-order]").forEach(a => a.addEventListener("click", goOrder));

let orderVisible = false, footerVisible = false;
function updateBar() { if (bar) { const on = canOrder && !orderVisible && !footerVisible; bar.classList.toggle("show", on); bar.setAttribute("aria-hidden", String(!on)); } }
if (bar && "IntersectionObserver" in window) {
  const io = new IntersectionObserver(entries => { entries.forEach(en => { if (en.target.id === "orderBox") orderVisible = en.isIntersecting; else footerVisible = en.isIntersecting; }); updateBar(); });
  io.observe($("orderBox")); io.observe($("contact"));
}

const qtyVal = () => { const n = parseInt($("qtyInput").value, 10); return n >= 1 ? Math.min(n, maxQty || 99) : 1; };
function total() { if (product) $("oTotal").textContent = formatMoney(Number(product.price) * qtyVal()); }
$("qtyMinus").onclick = () => { $("qtyInput").value = Math.max(1, qtyVal() - 1); total(); };
$("qtyPlus").onclick = () => { $("qtyInput").value = Math.min(maxQty || 99, qtyVal() + 1); total(); };
$("qtyInput").addEventListener("input", e => { e.target.value = e.target.value.replace(/\D/g, ""); total(); });
$("qtyInput").addEventListener("blur", () => { $("qtyInput").value = qtyVal(); total(); });

const setErr = (name, msg) => {
  const el = form.elements[name], box = form.querySelector('[data-for="' + name + '"]');
  if (box) box.textContent = msg || "";
  if (el) { el.classList.toggle("bad", !!msg); if (msg) el.setAttribute("aria-invalid", "true"); else el.removeAttribute("aria-invalid"); }
  return !msg;
};
form.addEventListener("input", e => { if (e.target.name) setErr(e.target.name, ""); });

// يوحّد الصيغة إلى 0XXXXXXXXX (null إن كان غير صحيح) — نفس قاعدة Code.gs
function normalizePhone(raw) {
  let p = String(raw).replace(/[٠-٩]/g, d => "٠١٢٣٤٥٦٧٨٩".indexOf(d)).replace(/[\s.\-()]/g, "");
  p = p.replace(/^(\+212|00212|212)/, "0");
  if (/^[5-7]\d{8}$/.test(p)) p = "0" + p;
  return /^0[5-7]\d{8}$/.test(p) ? p : null;
}

function validate() {
  const v = n => form.elements[n].value.trim();
  const phone = normalizePhone(v("phone"));
  let ok = true;
  ok = setErr("customerName", v("customerName").length < 3 ? "يرجى إدخال الاسم الكامل" : "") && ok;
  ok = setErr("phone", phone ? "" : "رقم الهاتف غير صحيح (مثال: 06XXXXXXXX)") && ok;
  ok = setErr("city", v("city").length < 2 ? "يرجى إدخال المدينة" : "") && ok;
  ok = setErr("address", v("address").length < 6 ? "يرجى إدخال العنوان بوضوح" : "") && ok;
  const q = parseInt(v("quantity"), 10);
  ok = setErr("quantity", q >= 1 && q <= (maxQty || 99) ? "" : "الكمية المتاحة: " + maxQty) && ok;
  return ok ? { phone, quantity: q } : null;
}

let sending = false;
form.addEventListener("submit", async e => {
  e.preventDefault();
  if (sending || !product) return;
  $("oMsg").hidden = true;
  const ok = validate();
  if (!ok) { const bad = form.querySelector(".bad"); if (bad) bad.focus(); return; }
  sending = true; setLoading($("oBtn"), true);
  try {
    const res = await apiPost({
      action: config.order.action, productId: product.id, productName: product.name, price: Number(product.price),
      quantity: ok.quantity, customerName: form.elements.customerName.value.trim(), phone: ok.phone,
      city: form.elements.city.value.trim(), address: form.elements.address.value.trim()
    }, config.order.timeoutMs);
    const sum = { id: (res && res.id) || "", product: product.name, quantity: ok.quantity, total: Number(product.price) * ok.quantity };
    try { sessionStorage.setItem("taja_last_order", JSON.stringify(sum)); } catch (x) { /* تجاهل */ }
    location.href = "thanks.html";
  } catch (err) {
    $("oMsg").textContent = err.message || "تعذر إرسال الطلب، حاول مرة أخرى";
    $("oMsg").hidden = false;
    setLoading($("oBtn"), false, "تأكيد الطلب");
    sending = false;
  }
});

async function related() {
  let cat = cachedCatalog();
  if (!cat) { try { await syncCatalog(); cat = cachedCatalog(); } catch (e) { return; } }
  if (!cat) return;
  const me = cat.value.products.find(p => String(p.id) === String(id));
  const pool = cat.value.products.filter(p => String(p.id) !== String(id) && Number(p.stock) > 0);
  const same = me && me.category ? pool.filter(p => p.category === me.category) : [];
  const others = same.concat(pool.filter(p => same.indexOf(p) < 0)).slice(0, config.products.relatedCount);
  if (!others.length) return;
  $("relatedGrid").innerHTML = others.map((p, i) => productCardHtml(p, 9 + i)).join("");
  $("related").hidden = false;
}
bindBrokenImages($("relatedGrid"));

load();
