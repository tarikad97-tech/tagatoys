/* taja market — ui.js: واجهة المتجر المشتركة (هيدر، بحث، قائمة، فوتر، إعدادات الشيت) */
import { config, applyBrand } from "./config.js";
import { $, esc, waLink } from "./utils.js";
import { onCatalog, cachedCatalog } from "./sync.js";

let waMessage = "السلام عليكم";
const SOCIAL_LABELS = { facebook: "فيسبوك", tiktok: "تيك توك", instagram: "إنستغرام", whatsapp: "واتساب" };
let socials = Object.assign({}, config.socials);

/** إعدادات الشيت تتفوق على site.config.json (يمكن للمدير تعديلها من الورقة دون نشر) */
function applySettings(catalog) {
  const s = (catalog && catalog.settings) || {};
  const promo = document.querySelector(".promo");
  if (promo && s.promoText) promo.textContent = s.promoText;
  Object.keys(SOCIAL_LABELS).forEach(k => { if (s[k]) socials[k] = s[k]; });
  if (s.whatsappMessage) waMessage = s.whatsappMessage;
  renderSocials();
  renderFooterPages(catalog);
}

const safeUrl = u => /^https?:\/\//i.test(u || "") ? u : "";

function renderSocials() {
  let visible = 0;
  document.querySelectorAll("[data-social]").forEach(a => {
    const u = a.dataset.social === "whatsapp" ? waLink(socials.whatsapp, waMessage) : safeUrl(socials[a.dataset.social]);
    if (u) { a.href = u; a.target = "_blank"; a.rel = "noopener"; a.hidden = false; visible++; } else a.hidden = true;
  });
  const bar = document.querySelector(".socials");
  if (bar && bar.parentElement) bar.parentElement.hidden = !visible;
  const wa = document.querySelector(".fab .wa");
  const waUrl = waLink(socials.whatsapp, waMessage);
  if (waUrl && !wa) {
    const fab = document.querySelector(".fab");
    if (fab) fab.insertAdjacentHTML("afterbegin", '<a class="wa" href="' + esc(waUrl) + '" target="_blank" rel="noopener" aria-label="واتساب">💬</a>');
  } else if (wa) { if (waUrl) wa.href = waUrl; else wa.remove(); }
}

function renderFooterPages(catalog) {
  const box = $("footLinks");
  if (!box) return;
  const pages = (catalog && catalog.pages) || [];
  box.hidden = !pages.length;
  box.innerHTML = pages.map(p => '<a href="page.html?slug=' + encodeURIComponent(p.slug) + '">' + esc(p.title) + "</a>").join("");
}

export function initStoreUi() {
  applyBrand();
  const header = $("siteHeader");
  if (header) {
    const onScroll = () => header.classList.toggle("scrolled", window.scrollY > 8);
    window.addEventListener("scroll", onScroll, { passive: true }); onScroll();
  }

  const toggle = $("menuToggle"), nav = $("mainNav");
  if (toggle && nav) {
    const set = open => { nav.classList.toggle("open", open); toggle.setAttribute("aria-expanded", String(open)); toggle.textContent = open ? "✕" : "☰"; };
    toggle.addEventListener("click", e => { e.stopPropagation(); set(!nav.classList.contains("open")); });
    nav.addEventListener("click", e => { if (e.target.closest("a")) set(false); });
    document.addEventListener("click", e => { if (!nav.contains(e.target)) set(false); });
    document.addEventListener("keydown", e => { if (e.key === "Escape") set(false); });
  }

  // البحث: في الرئيسية يفلتر مباشرة، وفي بقية الصفحات يحوّل للرئيسية
  const form = $("searchForm"), input = $("searchInput");
  if (form && input) {
    input.addEventListener("input", () => { if (typeof window.onStoreSearch === "function") window.onStoreSearch(input.value); });
    form.addEventListener("submit", e => {
      e.preventDefault();
      const q = input.value.trim();
      if (typeof window.onStoreSearch === "function") { window.onStoreSearch(q, true); const s = $("products"); if (s) s.scrollIntoView({ behavior: "smooth" }); input.blur(); }
      else location.href = "index.html" + (q ? "?q=" + encodeURIComponent(q) : "") + "#products";
    });
  }

  const year = $("year"); if (year) year.textContent = new Date().getFullYear();

  const fab = document.createElement("div");
  fab.className = "fab";
  fab.innerHTML = '<button type="button" class="up" aria-label="للأعلى">↑</button>';
  document.body.appendChild(fab);
  const up = fab.querySelector(".up");
  up.addEventListener("click", () => window.scrollTo({ top: 0, behavior: "smooth" }));
  window.addEventListener("scroll", () => up.classList.toggle("show", window.scrollY > 600), { passive: true });

  applySettings(cachedCatalog() && cachedCatalog().value);
  onCatalog(applySettings);
}
