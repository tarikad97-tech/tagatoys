/* محاكي بسيط لبيئة Google Apps Script يشغّل apps-script/Code.gs فعليًا في الذاكرة.
   للاختبار فقط: لا يتصل بأي خدمة حقيقية ولا يضيف بيانات للموقع. */
const vm = require("vm"), fs = require("fs"), path = require("path"), crypto = require("crypto");

function signed(buf) { return Array.from(buf, b => (b > 127 ? b - 256 : b)); }
function toBuf(v) { return Array.isArray(v) ? Buffer.from(v.map(b => b & 255)) : Buffer.from(String(v), "utf8"); }
const websafe = b => b.toString("base64").replace(/\+/g, "-").replace(/\//g, "_");

function createRuntime(opts = {}) {
  const props = Object.assign({}, opts.props || {});
  const cacheStore = new Map(), sheets = new Map(), triggers = [], drive = { files: new Map(), folders: new Map() };
  const fetched = [];
  let now = opts.now || Date.now();
  const stats = { sheetReads: 0 };

  class Range {
    constructor(sh, r, c, nr, nc) { Object.assign(this, { sh, r, c, nr, nc }); }
    getValues() { stats.sheetReads++; const out = []; for (let i = 0; i < this.nr; i++) { const row = []; for (let j = 0; j < this.nc; j++) { const v = (this.sh.data[this.r - 1 + i] || [])[this.c - 1 + j]; row.push(v === undefined ? "" : v); } out.push(row); } return out; }
    setValues(vals) { vals.forEach((row, i) => row.forEach((v, j) => { const R = this.r - 1 + i; this.sh.data[R] = this.sh.data[R] || []; this.sh.data[R][this.c - 1 + j] = v; })); return this; }
    setNumberFormat() { return this; } setFontWeight() { return this; } setBackground() { return this; }
  }
  class Sheet {
    constructor(name) { this.name = name; this.data = []; this.frozen = 0; }
    getName() { return this.name; }
    getLastRow() { let n = 0; this.data.forEach((r, i) => { if (r && r.some(v => v !== "" && v !== undefined)) n = i + 1; }); return n; }
    getLastColumn() { let n = 0; this.data.forEach(r => { (r || []).forEach((v, j) => { if (v !== "" && v !== undefined) n = Math.max(n, j + 1); }); }); return n; }
    getMaxRows() { return Math.max(this.data.length, 1000); }
    getRange(r, c, nr, nc) { return new Range(this, r, c, nr || 1, nc || 1); }
    setFrozenRows(n) { this.frozen = n; }
    deleteRow(n) { this.data.splice(n - 1, 1); }
  }
  const ss = {
    getSheetByName: n => sheets.get(n) || null,
    insertSheet: n => { const s = new Sheet(n); sheets.set(n, s); return s; },
    getSpreadsheetTimeZone: () => "UTC"
  };

  class Blob { constructor(bytes, mime, name) { this.bytes = bytes; this.mime = mime; this.name = name; } getDataAsString() { return toBuf(this.bytes).toString("utf8"); } getBytes() { return this.bytes; } }
  let uuid = 0;
  const sandbox = {
    console: { log() {}, error: (...a) => { if (opts.verbose) console.error(...a); } },
    Date: class extends Date { constructor(...a) { if (a.length === 0) super(now); else super(...a); } static now() { return now; } },
    SpreadsheetApp: { getActiveSpreadsheet: () => ss, openById: () => ss },
    PropertiesService: { getScriptProperties: () => ({ getProperty: k => (k in props ? props[k] : null), setProperty: (k, v) => { props[k] = String(v); }, deleteProperty: k => { delete props[k]; } }) },
    CacheService: { getScriptCache: () => ({
      get: k => { const e = cacheStore.get(k); return e && e.exp > now ? e.v : null; },
      put: (k, v, s) => { cacheStore.set(k, { v: String(v), exp: now + (s || 600) * 1000 }); },
      remove: k => cacheStore.delete(k),
      getAll: ks => { const o = {}; ks.forEach(k => { const e = cacheStore.get(k); if (e && e.exp > now) o[k] = e.v; }); return o; },
      putAll: (m, s) => Object.keys(m).forEach(k => cacheStore.set(k, { v: m[k], exp: now + (s || 600) * 1000 }))
    }) },
    UrlFetchApp: { fetch: (url, o) => { fetched.push({ url, o }); return { getResponseCode: () => opts.hookCode || 200 }; } },
    LockService: { getScriptLock: () => ({ tryLock: () => true, releaseLock() {} }) },
    ContentService: { MimeType: { JSON: "json" }, createTextOutput: t => ({ text: t, setMimeType() { return this; }, getContent() { return t; } }) },
    ScriptApp: { getProjectTriggers: () => triggers, newTrigger: fn => ({ forSpreadsheet() { return this; }, onEdit() { return this; }, timeBased() { return this; }, everyMinutes() { return this; }, create() { triggers.push({ getHandlerFunction: () => fn }); } }) },
    DriveApp: {
      Access: { ANYONE_WITH_LINK: 1 }, Permission: { VIEW: 1 },
      getFolderById: id => { const f = drive.folders.get(id); if (!f) throw new Error("no folder"); return f; },
      getFoldersByName: n => { const l = [...drive.folders.values()].filter(f => f.name === n); let i = 0; return { hasNext: () => i < l.length, next: () => l[i++] }; },
      createFolder: n => { const id = "folder" + (++uuid); const f = { id, name: n, getId: () => id, createFile: blob => { const fid = "file" + (++uuid); const file = { id: fid, blob, trashed: false, getId: () => fid, setSharing() {}, setTrashed(v) { file.trashed = v; }, getParents() { let d = false; return { hasNext: () => !d, next: () => { d = true; return f; } }; } }; drive.files.set(fid, file); return file; } }; drive.folders.set(id, f); return f; },
      getFileById: id => { const f = drive.files.get(id); if (!f) throw new Error("no file"); return f; }
    },
    Utilities: {
      DigestAlgorithm: { SHA_256: "sha256" }, Charset: { UTF_8: "utf8" },
      computeDigest: (alg, s) => signed(crypto.createHash("sha256").update(toBuf(s)).digest()),
      computeHmacSha256Signature: (v, k) => signed(crypto.createHmac("sha256", toBuf(k)).update(toBuf(v)).digest()),
      base64EncodeWebSafe: v => websafe(toBuf(v)),
      base64DecodeWebSafe: s => signed(Buffer.from(String(s).replace(/-/g, "+").replace(/_/g, "/"), "base64")),
      base64Decode: s => signed(Buffer.from(String(s), "base64")),
      newBlob: (bytes, mime, name) => new Blob(bytes, mime, name),
      getUuid: () => crypto.randomUUID(),
      formatDate: (d, tz, fmt) => { const p = n => String(n).padStart(2, "0"); return fmt.replace("yyyy", d.getUTCFullYear()).replace("MM", p(d.getUTCMonth() + 1)).replace("dd", p(d.getUTCDate())).replace("HH", p(d.getUTCHours())).replace("mm", p(d.getUTCMinutes())); }
    }
  };
  sandbox.Logger = sandbox.console;
  vm.createContext(sandbox);
  vm.runInContext(fs.readFileSync(path.join(__dirname, "../apps-script/Code.gs"), "utf8"), sandbox, { filename: "Code.gs" });

  const call = (method, payload) => {
    const e = method === "GET" ? { parameter: payload } : { postData: { contents: typeof payload === "string" ? payload : JSON.stringify(payload) } };
    const out = vm.runInContext(method === "GET" ? "doGet" : "doPost", sandbox)(e);
    return JSON.parse(out.getContent());
  };
  return {
    sandbox, props, fetched, sheets, cacheStore, drive, stats,
    get: p => call("GET", p), post: b => call("POST", b), raw: (m, p) => call(m, p),
    run: fn => vm.runInContext(fn, sandbox),
    setNow: t => { now = t; }, advance: ms => { now += ms; },
    sheetRows: name => { const sh = sheets.get(name); return sh ? sh.data.filter(r => r && r.some(v => v !== "")) : []; }
  };
}
module.exports = { createRuntime };
