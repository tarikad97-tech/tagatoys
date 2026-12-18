/* taja market — utils.js: دوال مساعدة بلا اعتماد على الشبكة */
import { config } from "./config.js";

export const $ = id => document.getElementById(id);

export function esc(v) {
  return String(v == null ? "" : v).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}

export const formatMoney = n => (Number(n) || 0).toLocaleString("en-US") + " " + config.currency;

/** رابط صورة Google Drive بحجم مصغّر */
export function imgUrl(url, width) {
  url = String(url || "");
  if (url.indexOf("lh3.googleusercontent.com/d/") > -1 && !/=[whs]\d/i.test(url)) return url + "=w" + width;
  return url;
}

/** GIF داخل الوصف بصيغة [[gif:الرابط]] */
export function splitDescription(desc) {
  const gifs = [];
  const text = String(desc || "").replace(/\[\[gif:(https?:\/\/[^\]\s]+)\]\]/g, (m, u) => { gifs.push(u); return ""; }).trim();
  return { text, gifs };
}

export function discountPercent(p) {
  const price = Number(p.price), old = Number(p.oldPrice);
  if (!(old > price) || !(price > 0)) return 0;
  return Math.round((1 - price / old) * 100);
}

export function cardSummary(p) {
  if (p.summary) return String(p.summary);
  return splitDescription(p.description).text.replace(/\s+/g, " ").slice(0, 110);
}

/** توحيد النص العربي للبحث (تشكيل، همزات، ياء/ألف مقصورة، تاء مربوطة) */
export function norm(s) {
  return String(s || "").toLowerCase().replace(/[\u064B-\u065F\u0670\u0640]/g, "").replace(/[أإآٱ]/g, "ا").replace(/ى/g, "ي").replace(/ة/g, "ه").trim();
}

export function debounce(fn, ms) { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; }

export const isImgUrl = u => /^https?:\/\//i.test(u || "");

/** حالة تحميل على زر */
export function setLoading(btn, on, label) {
  btn.classList.toggle("is-loading", on);
  btn.disabled = on;
  if (label != null) btn.textContent = label;
}

/** رابط واتساب من رقم دولي (2126XXXXXXXX) أو رابط wa.me كامل. يرجع "" إن لم يكن صالحًا. */
export function waLink(raw, text) {
  raw = String(raw || "").trim();
  let base = "";
  if (/^https:\/\/(wa\.me|api\.whatsapp\.com|web\.whatsapp\.com)\//i.test(raw)) base = raw.split("?")[0];
  else { const d = raw.replace(/[^\d]/g, ""); if (d.length >= 9 && d.length <= 15) base = "https://wa.me/" + d; }
  return base ? base + (text ? "?text=" + encodeURIComponent(text) : "") : "";
}
