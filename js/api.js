/* taja market — api.js: الاتصال بـ Apps Script (مهلة، إعادة محاولة محدودة، منع تكرار الطلبات المتزامنة) */
import { config } from "./config.js";

export class ApiError extends Error {
  constructor(message, code) { super(message); this.code = code || "error"; this.auth = code === "auth"; }
}

async function parse(res) {
  const text = await res.text();
  let json;
  try { json = JSON.parse(text); }
  catch (e) { console.error("رد غير متوقع من الخادم:", res.status, text.slice(0, 300)); throw new ApiError("حدث خطأ في الاتصال بالخادم", "bad_response"); }
  if (!json.success) throw new ApiError(json.message || "حدث خطأ", json.code || (/انتهت الجلسة/.test(json.message || "") ? "auth" : "error"));
  return json.data;
}

function normalize(e) {
  if (e instanceof ApiError) return e;
  if (e && e.name === "AbortError") return new ApiError("انتهت مهلة الاتصال، تحقق من الإنترنت وحاول مرة أخرى", "timeout");
  if (e instanceof TypeError) return new ApiError("تعذر الاتصال بالخادم، تحقق من الإنترنت", "network");
  return e;
}

const wait = ms => new Promise(r => setTimeout(r, ms));
const retryable = e => e && (e.code === "timeout" || e.code === "network" || e.code === "bad_response");
const inflight = new Map();

async function once(url, init, timeoutMs) {
  const ctl = new AbortController(), timer = setTimeout(() => ctl.abort(), timeoutMs);
  try { return await parse(await fetch(url, Object.assign({ signal: ctl.signal }, init))); }
  catch (e) { throw normalize(e); }
  finally { clearTimeout(timer); }
}

/** GET عام. الطلبات المتطابقة المتزامنة تشترك في نتيجة واحدة. إعادة محاولة محدودة عند الأعطال المؤقتة فقط. */
export function apiGet(params, opts) {
  opts = opts || {};
  const url = config.apiUrl + "?" + new URLSearchParams(params);
  if (inflight.has(url)) return inflight.get(url);
  const retries = opts.retries != null ? opts.retries : config.sync.retries;
  const p = (async () => {
    for (let i = 0; ; i++) {
      try { return await once(url, {}, opts.timeoutMs || config.sync.timeoutMs); }
      catch (e) { if (i >= retries || !retryable(e)) throw e; await wait(config.sync.retryDelayMs * (i + 1)); }
    }
  })().finally(() => inflight.delete(url));
  inflight.set(url, p);
  return p;
}

/** POST (text/plain لتجنب preflight مع Apps Script). بلا إعادة محاولة تلقائية: قد تكون العملية كتابة. */
export function apiPost(body, timeoutMs) {
  return once(config.apiUrl, { method: "POST", headers: { "Content-Type": "text/plain;charset=utf-8" }, body: JSON.stringify(body) }, timeoutMs || config.sync.timeoutMs * 2);
}
