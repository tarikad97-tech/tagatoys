/* taja market — config.js: يقرأ site.config.json مرة واحدة ويصدّره للجميع.
   لا توجد قيم ثابتة للإعدادات في أي ملف JS آخر. */
const url = new URL("../site.config.json", import.meta.url);

async function load() {
  const res = await fetch(url, { cache: "no-cache" });
  if (!res.ok) throw new Error("تعذر تحميل site.config.json (" + res.status + ")");
  const cfg = await res.json();
  if (!cfg.apiUrl || /GOOGLE_APPS_SCRIPT/.test(cfg.apiUrl)) throw new Error("apiUrl غير مضبوط في site.config.json");
  return cfg;
}

export const config = await load();

/** يطبّق تجاوزات الألوان من الإعدادات (إن وُجدت) فوق css/tokens.css */
export function applyBrand() {
  const root = document.documentElement.style;
  const map = { primary: "--color-primary", primaryDark: "--color-primary-dark", secondary: "--color-secondary", accent: "--color-accent", ink: "--color-ink", bg: "--color-bg" };
  Object.keys(config.brand.colors || {}).forEach(k => { if (map[k]) root.setProperty(map[k], config.brand.colors[k]); });
  let meta = document.querySelector('meta[name="theme-color"]');
  if (!meta) { meta = document.createElement("meta"); meta.name = "theme-color"; document.head.appendChild(meta); }
  meta.content = config.brand.themeColor;
}
