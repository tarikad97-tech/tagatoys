/* taja market — cache.js: تخزين محلي آمن (localStorage مع بديل بالذاكرة) */
import { config } from "./config.js";

const mem = new Map();
const key = k => config.cache.keyPrefix + k;

export function cacheSet(k, value, meta) {
  if (!config.cache.enabled) return;
  const entry = JSON.stringify({ t: Date.now(), v: value, m: meta || null });
  mem.set(key(k), entry);
  try { localStorage.setItem(key(k), entry); }
  catch (e) { try { clearOld(); localStorage.setItem(key(k), entry); } catch (x) { /* الذاكرة تكفي لهذه الجلسة */ } }
}

/** يرجع {value, age, meta} أو null */
export function cacheGet(k) {
  if (!config.cache.enabled) return null;
  // localStorage أولًا (يشارك التبويبات المفتوحة نفس النسخة)، والذاكرة بديل إن تعذر التخزين
  let raw = null;
  try { raw = localStorage.getItem(key(k)); } catch (e) { raw = null; }
  if (!raw) raw = mem.get(key(k)) || null;
  if (!raw) return null;
  try { const o = JSON.parse(raw); return { value: o.v, age: Date.now() - o.t, meta: o.m }; } catch (e) { return null; }
}

/** يجدد وقت النسخة دون تغيير محتواها (بعد التأكد أنها ما زالت الأحدث) */
export function cacheTouch(k) { const c = cacheGet(k); if (c) cacheSet(k, c.value, c.meta); }

export function cacheClear() {
  mem.clear();
  try { Object.keys(localStorage).filter(x => x.indexOf(config.cache.keyPrefix) === 0).forEach(x => localStorage.removeItem(x)); } catch (e) {}
}

/** يحذف تفاصيل المنتجات القديمة عند امتلاء التخزين */
function clearOld() {
  Object.keys(localStorage).filter(x => x.indexOf(key("p:")) === 0).forEach(x => localStorage.removeItem(x));
}

export const isFresh = c => !!c && c.age < config.cache.ttl * 1000;
