/* taja market — sync.js: مزامنة المتجر مع Google Sheets
   1) عرض النسخة المحلية فوراً  2) إن كانت أقدم من ttl نسأل الخادم عن النسخة (v) فقط
   3) إن لم تتغير: رد صغير notModified  4) إن تغيّرت: نستلم الكتالوج الجديد ونحدّث الواجهة دون إعادة تحميل
   لا نستبدل بيانات سليمة ببيانات فارغة عند فشل الطلب. */
import { config } from "./config.js";
import { apiGet } from "./api.js";
import { cacheGet, cacheSet, cacheTouch, isFresh } from "./cache.js";

const CATALOG = "catalog";
const listeners = new Set();
let running = null, autoTimer = null;

export const onCatalog = fn => { listeners.add(fn); return () => listeners.delete(fn); };
const emit = (catalog, source) => listeners.forEach(fn => { try { fn(catalog, source); } catch (e) { console.error(e); } });

const valid = d => d && Array.isArray(d.products) && Array.isArray(d.categories);

export function cachedCatalog() { const c = cacheGet(CATALOG); return c && valid(c.value) ? c : null; }

/** يرجع {catalog, source: 'cache'|'network'|'revalidated', stale?:true, error?} */
export function syncCatalog({ force = false } = {}) {
  if (running) return running;
  running = (async () => {
    const cached = cachedCatalog();
    if (cached && !force && isFresh(cached)) return { catalog: cached.value, source: "cache" };
    try {
      const params = { action: "catalog" };
      if (cached && !force) params.v = cached.value.version;
      const data = await apiGet(params);
      if (data && data.notModified && cached) { cacheTouch(CATALOG); return { catalog: cached.value, source: "revalidated" }; }
      if (!valid(data)) throw new Error("بيانات الكتالوج غير صالحة");
      cacheSet(CATALOG, data);
      const changed = !cached || cached.value.version !== data.version;
      if (changed) emit(data, "network");
      return { catalog: data, source: "network", changed };
    } catch (error) {
      if (cached) return { catalog: cached.value, source: "cache", stale: true, error };
      throw error;
    }
  })().finally(() => { running = null; });
  return running;
}

export const forceSync = () => syncCatalog({ force: true });

/** مزامنة تلقائية خفيفة: فقط والتبويب ظاهر، بفاصل من الإعدادات، وعند العودة للتبويب أو عودة الإنترنت.
    كل فحص طلب صغير (v) لا يحمّل الكتالوج إلا إذا تغيّر فعلاً. */
export function startAutoSync() {
  if (!config.sync.autoSync || autoTimer) return;
  const tick = () => { if (!document.hidden && navigator.onLine !== false) syncCatalog({ force: false }).catch(() => {}); };
  autoTimer = setInterval(() => {
    const c = cachedCatalog();
    if (!c || c.age >= Math.min(config.sync.interval, config.cache.ttl * 1000)) tick();
  }, Math.max(config.sync.interval, 30000));
  document.addEventListener("visibilitychange", () => { if (!document.hidden) tick(); });
  window.addEventListener("online", tick);
}

/** تفاصيل منتج واحد (الوصف الكامل): كاش مرتبط بنسخة الكتالوج + stale-while-revalidate */
export async function loadProduct(id, onUpdate) {
  const key = "p:" + id, c0 = cacheGet(key), c = c0 && c0.value ? c0 : null, cat = cachedCatalog();
  const sameVersion = c && cat && c.meta === cat.value.version;
  if (c) onUpdate(c.value, "cache");
  if (sameVersion && isFresh(c)) return c.value;
  try {
    const p = await apiGet({ action: "product", id });
    cacheSet(key, p, p.version || null);
    if (!c || JSON.stringify(c.value) !== JSON.stringify(p)) onUpdate(p, "network");
    return p;
  } catch (err) {
    if (err.code === "not_found") { cacheSet(key, null); throw err; }
    if (c && c.value) return c.value;           // انقطاع: نكتفي بالنسخة المحفوظة
    const light = cat && cat.value.products.find(x => String(x.id) === String(id));
    if (light) { onUpdate(light, "catalog"); return light; }   // بدون الوصف
    throw err;
  }
}
