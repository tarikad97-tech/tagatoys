/* taja market — pages/index.js: الصفحة الرئيسية (منتجات + تصنيفات + بحث + فلاتر + سلايدر) */
import { config } from "../config.js";
import { $, esc, norm, discountPercent, debounce } from "../utils.js";
import { initStoreUi } from "../ui.js";
import { syncCatalog, forceSync, cachedCatalog, onCatalog, startAutoSync } from "../sync.js";
import { productCardHtml, skeletonCards, bindBrokenImages } from "../card.js";

initStoreUi();

const grid = $("shopGrid"), PAGE = config.products.pageSize;
const state = { products: [], categories: [], settings: {}, list: [], shown: 0, q: "", cat: "all", filter: "all", sort: "default" };
const lowStock = () => Number(state.settings.lowStockThreshold) || config.products.lowStock;
const setState = (html) => { $("shopState").innerHTML = html; $("shopState").hidden = !html; };
const setNote = (t) => { const n = $("syncNote"); n.textContent = t || ""; n.hidden = !t; };

function chipsHtml() {
  const mk = (kind, val, label, on) => '<button type="button" class="chip" data-kind="' + kind + '" data-val="' + esc(val) + '" aria-pressed="' + on + '">' + esc(label) + "</button>";
  let h = "";
  if (config.features.categories && state.categories.length) {
    h += mk("cat", "all", "الكل", state.cat === "all") + state.categories.map(c => mk("cat", c.slug, c.name, state.cat === c.slug)).join("") + '<span class="chips-sep" aria-hidden="true"></span>';
  }
  if (config.features.offersFilter) {
    h += mk("filter", "offers", "العروض", state.filter === "offers") + mk("filter", "stock", "المتوفر", state.filter === "stock");
    if (state.products.some(p => p.featured)) h += mk("filter", "featured", "المميّزة", state.filter === "featured");
  }
  return h;
}
function renderChips() { const c = $("chips"); const h = chipsHtml(); c.innerHTML = h; c.hidden = !h; }

function apply() {
  const q = norm(state.q);
  const catId = (state.categories.find(c => c.slug === state.cat) || {}).id;
  state.list = state.products.filter(p =>
    (!q || norm(p.name).indexOf(q) >= 0) &&
    (state.cat === "all" || String(p.category) === String(catId)) &&
    (state.filter === "all" || (state.filter === "offers" && discountPercent(p) > 0) || (state.filter === "stock" && Number(p.stock) > 0) || (state.filter === "featured" && p.featured)));
  if (state.sort === "low") state.list.sort((a, b) => a.price - b.price);
  else if (state.sort === "high") state.list.sort((a, b) => b.price - a.price);
  state.shown = Math.min(PAGE, state.list.length);
  grid.innerHTML = state.list.slice(0, state.shown).map((p, i) => productCardHtml(p, i, lowStock())).join("");
  $("shopCount").textContent = state.products.length ? state.list.length + " منتج" : "";
  $("shopMore").hidden = state.shown >= state.list.length;
  renderChips();
  if (!state.products.length) setState("لا توجد منتجات حاليًا، عُد قريبًا.");
  else if (!state.list.length) setState('لا توجد نتائج مطابقة.<br><button type="button" class="btn btn-blue" id="resetBtn">عرض كل المنتجات</button>');
  else setState("");
}

function more() {
  if (state.shown >= state.list.length) return;
  const start = state.shown, next = Math.min(start + PAGE, state.list.length);
  grid.insertAdjacentHTML("beforeend", state.list.slice(start, next).map((p, i) => productCardHtml(p, start + i, lowStock())).join(""));
  state.shown = next;
  $("shopMore").hidden = next >= state.list.length;
}

function setCatalog(c) {
  state.products = c.products; state.categories = c.categories; state.settings = c.settings || {};
  if (state.cat !== "all" && !state.categories.some(x => x.slug === state.cat)) state.cat = "all";
  apply();
}

$("moreBtn").addEventListener("click", more);
if ("IntersectionObserver" in window) new IntersectionObserver(en => { if (en.some(e => e.isIntersecting)) more(); }, { rootMargin: "600px" }).observe($("shopMore"));
bindBrokenImages(grid);

$("chips").addEventListener("click", e => {
  const b = e.target.closest(".chip"); if (!b) return;
  if (b.dataset.kind === "cat") state.cat = b.dataset.val;
  else state.filter = state.filter === b.dataset.val ? "all" : b.dataset.val;
  apply();
});
$("shopState").addEventListener("click", e => {
  if (e.target.id === "retryBtn") load(true);
  if (e.target.id === "resetBtn") { state.q = ""; state.cat = "all"; state.filter = "all"; $("searchInput").value = ""; apply(); }
});
$("sortSel").addEventListener("change", e => { state.sort = e.target.value; apply(); });
const doSearch = debounce(q => { state.q = q; apply(); }, 150);
window.onStoreSearch = (q, now) => { if (now) { state.q = q; apply(); } else doSearch(q); };

async function load(force) {
  const cached = cachedCatalog();
  if (cached) setCatalog(cached.value);
  else { setState(""); grid.innerHTML = skeletonCards(8); $("shopMore").hidden = true; }
  try {
    const r = await syncCatalog({ force });
    if (!cached) setCatalog(r.catalog);          // أول زيارة
    setNote(r.stale ? "تعذر التحديث الآن، نعرض آخر نسخة محفوظة من المنتجات." : "");
  } catch (err) {
    grid.innerHTML = ""; $("shopMore").hidden = true;
    setState(esc(err.message || "حدث خطأ أثناء تحميل المنتجات") + '<br><button type="button" class="btn btn-blue" id="retryBtn">إعادة المحاولة</button>');
  }
}
// تحديث حي عند وصول نسخة جديدة (من المزامنة التلقائية) دون إعادة تحميل الصفحة
onCatalog(c => { setCatalog(c); setNote(""); });

const params = new URLSearchParams(location.search);
if (params.get("q")) { state.q = params.get("q"); $("searchInput").value = state.q; }
if (params.get("filter")) state.filter = params.get("filter");
if (params.get("cat")) state.cat = params.get("cat");
load(params.get("sync") === "1");                // ?sync=1 يجبر المزامنة
startAutoSync();
window.tajaSync = () => forceSync().then(r => { setCatalog(r.catalog); return r.catalog.version; });

// ----- السلايدر -----
const root = $("heroSlider");
const slides = [].slice.call(root.querySelectorAll(".slide")), dots = root.querySelector(".s-dots");
const DUR = 6000;
let i = 0, timer = null;
const dotEls = slides.map((_, n) => { const b = document.createElement("button"); b.type = "button"; b.setAttribute("aria-label", "الشريحة " + (n + 1)); b.onclick = () => go(n); dots.appendChild(b); return b; });
const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
function restart() { clearTimeout(timer); if (!reduce) timer = setTimeout(() => go(i + 1), DUR); }
function go(n) {
  slides[i].classList.remove("on"); slides[i].setAttribute("aria-hidden", "true");
  i = (n + slides.length) % slides.length;
  slides[i].classList.add("on"); slides[i].removeAttribute("aria-hidden");
  dotEls.forEach((d, k) => d.classList.toggle("on", k === i)); restart();
}
root.querySelector(".s-next").onclick = () => go(i + 1);
root.querySelector(".s-prev").onclick = () => go(i - 1);
root.addEventListener("mouseenter", () => clearTimeout(timer)); root.addEventListener("mouseleave", restart);
let x0 = null;
root.addEventListener("touchstart", e => { x0 = e.touches[0].clientX; clearTimeout(timer); }, { passive: true });
root.addEventListener("touchend", e => { if (x0 !== null) { const dx = e.changedTouches[0].clientX - x0; Math.abs(dx) > 40 ? go(i + (dx < 0 ? 1 : -1)) : restart(); } x0 = null; });
document.addEventListener("visibilitychange", () => document.hidden ? clearTimeout(timer) : restart());
go(0);
