/* taja market — pages/page.js: الصفحات الثابتة (من تبويب Pages في الشيت) */
import { config } from "../config.js";
import { $, esc, waLink } from "../utils.js";
import { cachedCatalog, syncCatalog } from "../sync.js";
import { initStoreUi } from "../ui.js";
import { apiGet } from "../api.js";
import { cacheGet, cacheSet } from "../cache.js";
initStoreUi();

const slug = new URLSearchParams(location.search).get("slug");
const box = $("pageBox");
function render(p) {
  document.title = p.title + " | " + config.siteName;
  $("pageTitle").textContent = p.title;
  $("pageBody").innerHTML = String(p.content || "").split(/\n{2,}/).map(b => "<p>" + b.split("\n").map(esc).join("<br>") + "</p>").join("");
  $("pageState").hidden = true; box.hidden = false;
  if (slug === "contact") setupWhatsApp();
}

async function settings() {
  let c = cachedCatalog();
  if (!c) { try { await syncCatalog(); c = cachedCatalog(); } catch (e) { /* بدون إعدادات */ } }
  return (c && c.value.settings) || {};
}
async function setupWhatsApp() {
  const s = await settings(), intro = s.whatsappMessage || "السلام عليكم";
  const link = waLink(s.whatsapp, intro);
  $("waCard").hidden = !link; $("waMissing").hidden = !!link;
  if (!link) return;
  $("waBtn").href = link;
  $("waForm").onsubmit = e => {
    e.preventDefault();
    const name = $("waName").value.trim(), text = $("waText").value.trim();
    if (!text) { $("waText").focus(); return; }
    window.open(waLink(s.whatsapp, (name ? "الاسم: " + name + "\n" : "") + text), "_blank", "noopener");
  };
}
async function load() {
  if (!slug) return fail("الصفحة غير موجودة");
  const c = cacheGet("page:" + slug);
  if (c && c.value) render(c.value);
  try { const p = await apiGet({ action: "page", slug }); cacheSet("page:" + slug, p); render(p); }
  catch (e) { if (!(c && c.value)) fail(e.code === "not_found" ? "الصفحة غير موجودة" : e.message); }
}
function fail(msg) { box.hidden = true; $("pageState").hidden = false; $("pageState").innerHTML = esc(msg) + '<br><a class="btn btn-main" href="index.html">العودة للمتجر</a>'; }
load();
