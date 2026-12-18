/**
 * taja market — Code.gs  (Google Apps Script Web App)
 * ------------------------------------------------------------------
 * Google Sheets هو المصدر الوحيد لبيانات الموقع: المنتجات، التصنيفات،
 * المقالات، الصفحات، الإعدادات، والطلبات.
 *
 * طريقة الإعداد (مرة واحدة) — انظر apps-script/README.md:
 *   1) Project Settings ▸ Script Properties، أضف:
 *        ADMIN_USERNAME   اسم مستخدم المدير
 *        ADMIN_PASSWORD   كلمة المرور (أو ADMIN_PASSWORD_HASH بدلاً منها)
 *        ADMIN_TOKEN      سلسلة سرية طويلة عشوائية (شغّل generateAdminToken() لإنشائها)
 *   2) شغّل setup() مرة واحدة: ينشئ التبويبات ولا يحذف أي بيانات موجودة.
 *   3) Deploy ▸ Web app ▸ Execute as: Me ▸ Who has access: Anyone.
 *
 * لا توجد أسرار في هذا الملف. كل شيء سري يُقرأ من Script Properties.
 * ------------------------------------------------------------------
 */

// =====================================================================
// 1) الإعدادات والمخطط (Schema)
// =====================================================================

var CFG = {
  TZ_FALLBACK: 'Africa/Casablanca',
  SESSION_HOURS: 6,               // يجب أن تطابق admin.sessionHours في site.config.json
  LOGIN_MAX_FAILS: 8,             // محاولات دخول فاشلة قبل القفل المؤقت
  LOGIN_LOCK_SECONDS: 900,
  LOCK_WAIT_MS: 20000,
  CATALOG_CACHE_SECONDS: 21600,   // أقصى مدة لـ CacheService
  CACHE_CHUNK: 30000,             // حروف في كل جزء (حد CacheService 100KB)
  MAX_IMAGE_BYTES: 6 * 1024 * 1024,
  IMAGE_MIME: ['image/jpeg', 'image/png', 'image/webp', 'image/gif'],
  DRIVE_FOLDER_NAME: 'taja-market-images',
  PHONE_REGEX: /^0[5-7]\d{8}$/,   // أرقام مغربية: 06XXXXXXXX / 07XXXXXXXX / 05XXXXXXXX
  SUMMARY_LENGTH: 110,
  PRODUCT_STATUS: ['active', 'inactive'],
  ORDER_STATUS: ['new', 'confirmed', 'shipped', 'delivered', 'cancelled'],
  BUILD_GAP_DEFAULT: 90,
  PUBLIC_SETTINGS: ['siteName', 'promoText', 'phone', 'whatsapp', 'whatsappMessage', 'facebook', 'instagram', 'tiktok', 'lowStockThreshold']
};

// أعمدة كل تبويب. type: text | number | int | bool | date
// يمكنك إضافة أعمدة أخرى في الورقة بحرية؛ الكود يقرأ بأسماء الأعمدة ولا يلمس ما لا يعرفه.
var SCHEMA = {
  Products: [
    ['id', 'text'], ['name', 'text'], ['category', 'text'], ['price', 'number'], ['oldPrice', 'number'],
    ['image1', 'text'], ['image2', 'text'], ['image3', 'text'], ['image4', 'text'],
    ['description', 'text'], ['stock', 'int'], ['status', 'text'], ['featured', 'bool'],
    ['sortOrder', 'int'], ['createdAt', 'date'], ['updatedAt', 'date'],
    ['subtitle', 'text'], ['features', 'text']
  ],
  Categories: [
    ['id', 'text'], ['name', 'text'], ['slug', 'text'], ['order', 'int'], ['status', 'text'], ['image', 'text']
  ],
  Articles: [
    ['id', 'text'], ['title', 'text'], ['slug', 'text'], ['excerpt', 'text'], ['content', 'text'],
    ['image', 'text'], ['status', 'text'], ['publishedAt', 'date'], ['updatedAt', 'date']
  ],
  Pages: [
    ['slug', 'text'], ['title', 'text'], ['content', 'text'], ['status', 'text'], ['order', 'int'], ['updatedAt', 'date']
  ],
  Settings: [
    ['key', 'text'], ['value', 'text'], ['description', 'text']
  ],
  Orders: [
    ['id', 'text'], ['date', 'date'], ['productId', 'text'], ['productName', 'text'], ['customerName', 'text'],
    ['phone', 'text'], ['city', 'text'], ['address', 'text'], ['quantity', 'int'], ['price', 'number'],
    ['total', 'number'], ['status', 'text']
  ]
};

// قيم Settings الابتدائية: نصوص الموقع الحالية فقط، وتُضاف إذا لم يكن المفتاح موجودًا.
var DEFAULT_SETTINGS = [
  ['siteName', 'taja market', 'اسم المتجر'],
  ['promoText', '🚚 توصيل لجميع المدن · الدفع عند الاستلام · نؤكد طلبك بالهاتف', 'نص الشريط العلوي'],
  ['phone', '', 'هاتف التواصل (اختياري)'],
  ['whatsapp', '', 'رقم واتساب بالصيغة الدولية بدون + مثل 2126XXXXXXXX (أو رابط wa.me كامل). الفارغ = تُخفى أزرار واتساب'],
  ['whatsappMessage', 'السلام عليكم، أريد الاستفسار عن', 'بداية رسالة واتساب الجاهزة'],
  ['facebook', '', 'رابط فيسبوك (الفارغ يُخفى)'],
  ['instagram', '', 'رابط إنستغرام (الفارغ يُخفى)'],
  ['tiktok', '', 'رابط تيك توك (الفارغ يُخفى)'],
  ['lowStockThreshold', '5', 'عند هذا العدد أو أقل تظهر عبارة «باقي X قطع»'],
  ['decrementStockOnOrder', 'false', 'true = إنقاص المخزون تلقائيًا عند كل طلب جديد (داخلي، لا يظهر للزوار)']
];

var PUBLIC_PRODUCT_FIELDS = ['id', 'name', 'category', 'price', 'oldPrice', 'image1', 'stock', 'featured', 'sortOrder', 'createdAt'];

// =====================================================================
// 2) نقطة الدخول: doGet / doPost
// =====================================================================

var PUBLIC_GET = {
  ping: actionPing_, version: actionVersion_, catalog: actionCatalog_, products: actionProductsPublic_,
  product: actionProductPublic_, categories: actionCategoriesPublic_, settings: actionSettingsPublic_,
  pages: actionPagesPublic_, page: actionPagePublic_, articles: actionArticlesPublic_, article: actionArticlePublic_
};

var PUBLIC_POST = { login: actionLogin_, addOrder: actionAddOrder_ };

// عمليات تتطلب جلسة مدير (تُقبل عبر POST فقط حتى لا يظهر الرمز في الروابط)
var ADMIN_POST = {
  products: actionProductsAdmin_, product: actionProductAdmin_, orders: actionOrders_, dashboard: actionDashboard_,
  updateOrder: actionUpdateOrder_, deleteOrder: actionDeleteOrder_,
  addProduct: actionAddProduct_, updateProduct: actionUpdateProduct_, deleteProduct: actionDeleteProduct_,
  setProductStatus: actionSetProductStatus_, uploadImage: actionUploadImage_,
  categories: actionCategoriesAdmin_, addCategory: actionAddCategory_, updateCategory: actionUpdateCategory_,
  deleteCategory: actionDeleteCategory_, forceSync: actionForceSync_, buildStatus: actionBuildStatus_, triggerBuild: actionTriggerBuild_
};

function doGet(e) {
  return handle_(function () {
    var p = (e && e.parameter) || {};
    var fn = PUBLIC_GET[p.action || 'ping'];
    if (!fn) throw new ApiError('عملية غير معروفة', 'bad_action');
    return fn(p);
  });
}

function doPost(e) {
  return handle_(function () {
    var body = parseBody_(e);
    var action = String(body.action || '');
    if (PUBLIC_POST[action]) return PUBLIC_POST[action](body);
    if (ADMIN_POST[action]) {
      requireAdmin_(body);
      return withLock_(function () { return ADMIN_POST[action](body); }, isReadAction_(action));
    }
    throw new ApiError('عملية غير معروفة', 'bad_action');
  });
}

function isReadAction_(action) {
  return ['products', 'product', 'orders', 'dashboard', 'categories', 'buildStatus'].indexOf(action) >= 0;
}

function handle_(fn) {
  try {
    return json_({ success: true, data: fn() });
  } catch (err) {
    if (err instanceof ApiError) return json_({ success: false, message: err.message, code: err.code });
    console.error(err && err.stack ? err.stack : String(err));   // التفاصيل في سجلات Apps Script فقط
    return json_({ success: false, message: 'حدث خطأ غير متوقع في الخادم', code: 'server_error' });
  }
}

function json_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

function ApiError(message, code) { this.message = message; this.code = code || 'error'; }
ApiError.prototype = Object.create(Error.prototype);
ApiError.prototype.constructor = ApiError;

function parseBody_(e) {
  var raw = e && e.postData && e.postData.contents;
  if (!raw) throw new ApiError('طلب فارغ', 'bad_request');
  if (raw.length > 9 * 1024 * 1024) throw new ApiError('حجم الطلب كبير جدًا', 'too_large');
  var body;
  try { body = JSON.parse(raw); } catch (x) { throw new ApiError('صيغة الطلب غير صحيحة', 'bad_request'); }
  if (!body || typeof body !== 'object' || Array.isArray(body)) throw new ApiError('صيغة الطلب غير صحيحة', 'bad_request');
  return body;
}

function withLock_(fn, readOnly) {
  if (readOnly) return fn();
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(CFG.LOCK_WAIT_MS)) throw new ApiError('الخادم مشغول، حاول مرة أخرى بعد لحظات', 'busy');
  try { return fn(); } finally { lock.releaseLock(); }
}

// =====================================================================
// 3) إعداد الأوراق: setup()  — آمن ويمكن تشغيله أكثر من مرة
// =====================================================================

/** شغّلها يدويًا من المحرر. تنشئ التبويبات الناقصة وتضيف الأعمدة الناقصة فقط. */
function setup() {
  var ss = ss_(), report = { created: [], addedColumns: {}, warnings: [] };

  Object.keys(SCHEMA).forEach(function (name) {
    var sh = ss.getSheetByName(name);
    var wanted = SCHEMA[name].map(function (c) { return c[0]; });
    if (!sh) {
      sh = ss.insertSheet(name);
      sh.getRange(1, 1, 1, wanted.length).setValues([wanted]);
      report.created.push(name);
    } else {
      var lastCol = Math.max(sh.getLastColumn(), 1);
      var headers = sh.getRange(1, 1, 1, lastCol).getValues()[0].map(function (h) { return String(h).trim(); });
      var hasAny = headers.some(function (h) { return h; });
      if (!hasAny) {
        sh.getRange(1, 1, 1, wanted.length).setValues([wanted]);
      } else {
        var missing = wanted.filter(function (w) { return headers.indexOf(w) < 0; });
        if (missing.length) {
          // نضيف بعد آخر عمود مستخدم، دون تحريك أو حذف أي عمود موجود
          var start = lastCol + 1;
          sh.getRange(1, start, 1, missing.length).setValues([missing]);
          report.addedColumns[name] = missing;
        }
        var recognized = headers.filter(function (h) { return wanted.indexOf(h) >= 0; }).length;
        if (!recognized && sh.getLastRow() > 1) {
          report.warnings.push('تبويب ' + name + ' يحتوي بيانات لكن أسماء أعمدته لا تطابق المخطط. راجع أسماء الأعمدة يدويًا.');
        }
      }
    }
    sh.setFrozenRows(1);
    sh.getRange(1, 1, 1, Math.max(sh.getLastColumn(), 1)).setFontWeight('bold').setBackground('#e8eefc');
    applyTextFormats_(sh, name);
  });

  seedSettings_(ss);
  seedPages_(ss);
  ensureDriveFolder_();
  ensureEditTrigger_(ss);
  touch_();

  var props = PropertiesService.getScriptProperties();
  ['ADMIN_USERNAME', 'ADMIN_TOKEN'].forEach(function (k) { if (!props.getProperty(k)) report.warnings.push('Script Property مفقودة: ' + k); });
  if (!props.getProperty('ADMIN_PASSWORD') && !props.getProperty('ADMIN_PASSWORD_HASH')) report.warnings.push('Script Property مفقودة: ADMIN_PASSWORD (أو ADMIN_PASSWORD_HASH)');

  console.log(JSON.stringify(report, null, 2));
  return report;
}

/** يُنشئ ADMIN_TOKEN عشوائيًا إذا لم يكن موجودًا (لا يطبع القيمة). */
function generateAdminToken() {
  var props = PropertiesService.getScriptProperties();
  if (props.getProperty('ADMIN_TOKEN')) { console.log('ADMIN_TOKEN موجود مسبقًا ولم يتغير.'); return false; }
  var s = '';
  for (var i = 0; i < 4; i++) s += Utilities.getUuid().replace(/-/g, '');
  props.setProperty('ADMIN_TOKEN', s);
  console.log('تم إنشاء ADMIN_TOKEN وحفظه في Script Properties.');
  return true;
}

function applyTextFormats_(sh, name) {
  // أعمدة النص تُضبط كنص عادي لمنع تفسير ما يكتبه الزوار كمعادلة (formula injection)
  var headers = headers_(sh), rows = Math.max(sh.getMaxRows() - 1, 1);
  SCHEMA[name].forEach(function (c) {
    var idx = headers.indexOf(c[0]);
    if (idx >= 0 && c[1] === 'text') sh.getRange(2, idx + 1, rows, 1).setNumberFormat('@');
  });
}

// صفحات أساسية: تُضاف فقط إن لم يكن الرابط موجودًا. النص من معلومات الموقع الحالية، عدّله من الشيت.
var DEFAULT_PAGES = [
  ['about', 'من نحن', 'taja market متجر ألعاب للأطفال، نختار لك ألعابًا ممتعة بأسعار مناسبة.\n\nنوصل إلى جميع المدن، والدفع عند الاستلام، ونتصل بك لتأكيد طلبك قبل الشحن.\n\nلأي استفسار تواصل معنا عبر واتساب من صفحة «تواصل معنا».', 'active', 1],
  ['contact', 'تواصل معنا', 'يسعدنا تواصلك معنا في أي وقت. اضغط على زر واتساب وسنرد عليك في أقرب وقت ممكن.', 'active', 2]
];

function seedPages_(ss) {
  var sh = ss.getSheetByName('Pages'), t = readTable_('Pages'), have = {};
  t.rows.forEach(function (r) { have[r.slug] = true; });
  var add = DEFAULT_PAGES.filter(function (d) { return !have[d[0]]; }).map(function (d) { return { slug: d[0], title: d[1], content: d[2], status: d[3], order: d[4], updatedAt: nowStr_() }; });
  if (add.length) appendRows_(sh, t.headers, add);
}

function seedSettings_(ss) {
  var sh = ss.getSheetByName('Settings'), t = readTable_('Settings'), have = {};
  t.rows.forEach(function (r) { have[r.key] = true; });
  var add = DEFAULT_SETTINGS.filter(function (d) { return !have[d[0]]; });
  if (add.length) appendRows_(sh, t.headers, add.map(function (d) { return { key: d[0], value: d[1], description: d[2] }; }));
}

function ensureEditTrigger_(ss) {
  var has = ScriptApp.getProjectTriggers().some(function (t) { return t.getHandlerFunction() === 'onSheetEdit'; });
  if (!has) ScriptApp.newTrigger('onSheetEdit').forSpreadsheet(ss).onEdit().create();
}

/** Installable trigger: أي تعديل يدوي في الورقة يرفع نسخة البيانات فيلتقطه الموقع تلقائيًا. */
function onSheetEdit(e) {
  try {
    var name = e && e.range && e.range.getSheet().getName();
    if (['Products', 'Categories', 'Articles', 'Pages', 'Settings'].indexOf(name) >= 0) touch_();
  } catch (x) { console.error(String(x)); }
}

function ss_() {
  var active = SpreadsheetApp.getActiveSpreadsheet();
  if (active) return active;
  var id = PropertiesService.getScriptProperties().getProperty('SPREADSHEET_ID');
  if (!id) throw new ApiError('الملف غير مرتبط بجدول بيانات. أضف SPREADSHEET_ID في Script Properties.', 'config');
  return SpreadsheetApp.openById(id);
}

// =====================================================================
// 4) طبقة الجداول: قراءة وكتابة بأسماء الأعمدة (لا تلمس الأعمدة غير المعروفة)
// =====================================================================

function tz_() { try { return ss_().getSpreadsheetTimeZone() || CFG.TZ_FALLBACK; } catch (e) { return CFG.TZ_FALLBACK; } }

function headers_(sh) {
  var lastCol = sh.getLastColumn();
  if (!lastCol) return [];
  return sh.getRange(1, 1, 1, lastCol).getValues()[0].map(function (h) { return String(h).trim(); });
}

function typeOf_(sheetName, col) {
  var s = SCHEMA[sheetName] || [];
  for (var i = 0; i < s.length; i++) if (s[i][0] === col) return s[i][1];
  return 'text';
}

function coerce_(type, v) {
  if (v === '' || v == null) return type === 'text' || type === 'date' ? '' : (type === 'bool' ? false : '');
  switch (type) {
    case 'number': { var n = Number(String(v).replace(',', '.')); return isFinite(n) ? n : ''; }
    case 'int': { var i = parseInt(v, 10); return isFinite(i) ? i : ''; }
    case 'bool': return v === true || /^(true|1|yes|نعم|y)$/i.test(String(v).trim());
    case 'date': return v instanceof Date ? Utilities.formatDate(v, tz_(), 'yyyy-MM-dd HH:mm') : String(v);
    default: return String(v);
  }
}

function readTable_(name) {
  var sh = ss_().getSheetByName(name);
  if (!sh) throw new ApiError('التبويب «' + name + '» غير موجود. شغّل setup() أولًا.', 'not_setup');
  var headers = headers_(sh), rows = [];
  var last = sh.getLastRow();
  if (last > 1 && headers.length) {
    var values = sh.getRange(2, 1, last - 1, headers.length).getValues();
    values.forEach(function (row, i) {
      var o = { _row: i + 2 }, empty = true;
      headers.forEach(function (h, c) {
        if (!h) return;
        if (row[c] !== '' && row[c] != null) empty = false;
        o[h] = coerce_(typeOf_(name, h), row[c]);
      });
      if (!empty) rows.push(o);
    });
  }
  return { sheet: sh, headers: headers, rows: rows };
}

function toRowArray_(headers, obj, existing) {
  return headers.map(function (h, i) {
    if (!h) return existing ? existing[i] : '';
    return Object.prototype.hasOwnProperty.call(obj, h) ? obj[h] : (existing ? existing[i] : '');
  });
}

function appendRows_(sh, headers, objs) {
  if (!objs.length) return;
  var arr = objs.map(function (o) { return toRowArray_(headers, o, null); });
  var start = Math.max(sh.getLastRow(), 1) + 1;
  // أعمدة النص فقط تُضبط كنص صريح (يمنع تحويل ما يكتبه الزوار إلى معادلات).
  // الأعمدة الرقمية تبقى أرقامًا حقيقية ليظل الجدول قابلًا للجمع والحساب.
  headers.forEach(function (h, c) {
    if (h && typeOf_(sh.getName(), h) === 'text') sh.getRange(start, c + 1, arr.length, 1).setNumberFormat('@');
  });
  sh.getRange(start, 1, arr.length, headers.length).setValues(arr);
}

function updateRow_(sh, headers, rowNumber, obj) {
  var range = sh.getRange(rowNumber, 1, 1, headers.length);
  var existing = range.getValues()[0];
  range.setValues([toRowArray_(headers, obj, existing)]);
}

function nextId_(rows) {
  var max = 0;
  rows.forEach(function (r) { var n = parseInt(r.id, 10); if (isFinite(n) && n > max) max = n; });
  return String(max + 1);
}

function nowStr_() { return Utilities.formatDate(new Date(), tz_(), 'yyyy-MM-dd HH:mm'); }

// =====================================================================
// 5) نسخة البيانات (Version) + كاش الخادم
// =====================================================================

function getVersion_() {
  var props = PropertiesService.getScriptProperties();
  var v = props.getProperty('DATA_VERSION');
  if (!v) { v = String(Date.now()); props.setProperty('DATA_VERSION', v); }
  return v;
}

/** يرفع نسخة البيانات؛ فيعرف الموقع أن هناك جديدًا. */
function touch_() {
  var props = PropertiesService.getScriptProperties();
  var prev = Number(props.getProperty('DATA_VERSION')) || 0;
  var v = String(Math.max(Date.now(), prev + 1));   // تصاعدي دائمًا: لا تتكرر النسخة حتى لو حدثت كتابتان في نفس الميلي ثانية
  props.setProperty('DATA_VERSION', v);
  try { requestBuild_(); } catch (e) { console.error('build hook: ' + String(e && e.message)); }
  return v;
}

function cachePutChunked_(key, str) {
  var cache = CacheService.getScriptCache(), n = Math.ceil(str.length / CFG.CACHE_CHUNK), map = {};
  for (var i = 0; i < n; i++) map[key + '_' + i] = str.substr(i * CFG.CACHE_CHUNK, CFG.CACHE_CHUNK);
  map[key + '_n'] = String(n);
  try { cache.putAll(map, CFG.CATALOG_CACHE_SECONDS); } catch (e) { /* الكاش اختياري */ }
}

function cacheGetChunked_(key) {
  var cache = CacheService.getScriptCache(), n = parseInt(cache.get(key + '_n'), 10);
  if (!n) return null;
  var keys = []; for (var i = 0; i < n; i++) keys.push(key + '_' + i);
  var got = cache.getAll(keys), out = '';
  for (var j = 0; j < n; j++) { if (got[keys[j]] == null) return null; out += got[keys[j]]; }
  return out;
}

// =====================================================================
// 6) المصادقة
// =====================================================================

function sha256Hex_(s) {
  return Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, s, Utilities.Charset.UTF_8)
    .map(function (b) { return ('0' + (b & 0xff).toString(16)).slice(-2); }).join('');
}

function safeEqual_(a, b) {
  a = String(a); b = String(b);
  var diff = a.length ^ b.length;
  for (var i = 0; i < Math.max(a.length, b.length); i++) diff |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0);
  return diff === 0;
}

function secret_() {
  var t = PropertiesService.getScriptProperties().getProperty('ADMIN_TOKEN');
  if (!t || t.length < 24) throw new ApiError('لم يتم إعداد ADMIN_TOKEN في Script Properties', 'config');
  return t;
}

function signToken_(payload) {
  var data = Utilities.base64EncodeWebSafe(payload, Utilities.Charset.UTF_8);
  var sig = Utilities.base64EncodeWebSafe(Utilities.computeHmacSha256Signature(data, secret_()));
  return data + '.' + sig;
}

function verifyToken_(token) {
  token = String(token || '');
  if (!token) return null;
  var props = PropertiesService.getScriptProperties();
  var raw = props.getProperty('ADMIN_TOKEN');
  if (raw && token.indexOf('.') < 0 && safeEqual_(token, raw)) return { u: 'token' };   // استعمال آلي مباشر
  var parts = token.split('.');
  if (parts.length !== 2) return null;
  var expected = Utilities.base64EncodeWebSafe(Utilities.computeHmacSha256Signature(parts[0], secret_()));
  if (!safeEqual_(parts[1], expected)) return null;
  try {
    var payload = JSON.parse(Utilities.newBlob(Utilities.base64DecodeWebSafe(parts[0])).getDataAsString());
    if (!payload.exp || payload.exp < Date.now()) return null;
    return payload;
  } catch (e) { return null; }
}

function requireAdmin_(body) {
  var session = verifyToken_(body.token);
  if (!session) throw new ApiError('انتهت الجلسة، يرجى تسجيل الدخول من جديد', 'auth');
  return session;
}

function actionLogin_(b) {
  var cache = CacheService.getScriptCache(), failKey = 'login_fails';
  var fails = parseInt(cache.get(failKey), 10) || 0;
  if (fails >= CFG.LOGIN_MAX_FAILS) throw new ApiError('محاولات كثيرة، حاول بعد بضع دقائق', 'locked');
  var props = PropertiesService.getScriptProperties();
  var user = props.getProperty('ADMIN_USERNAME'), plain = props.getProperty('ADMIN_PASSWORD'), hash = props.getProperty('ADMIN_PASSWORD_HASH');
  if (!user || (!plain && !hash)) throw new ApiError('لم يتم إعداد حساب المدير في Script Properties', 'config');
  var u = String(b.username || '').trim(), p = String(b.password || '');
  // عامل ثانٍ اختياري: REQUIRE_ADMIN_TOKEN_LOGIN=true يطلب إدخال ADMIN_TOKEN مع كلمة المرور
  var needKey = String(props.getProperty('REQUIRE_ADMIN_TOKEN_LOGIN')).toLowerCase() === 'true';
  var okKey = true;
  if (needKey) {
    if (!b.adminKey) throw new ApiError('أدخل رمز الإدارة (ADMIN_TOKEN)', 'need_key');
    okKey = safeEqual_(String(b.adminKey), secret_());
  }
  var okUser = safeEqual_(u.toLowerCase(), user.toLowerCase());
  var okPass = hash ? safeEqual_(sha256Hex_(p), hash.toLowerCase()) : safeEqual_(p, plain);
  if (!(okUser && okPass && okKey)) {
    cache.put(failKey, String(fails + 1), CFG.LOGIN_LOCK_SECONDS);
    throw new ApiError('بيانات الدخول غير صحيحة', 'bad_credentials');
  }
  cache.remove(failKey);
  var exp = Date.now() + CFG.SESSION_HOURS * 3600 * 1000;
  return { token: signToken_(JSON.stringify({ u: user, exp: exp })), username: user, expires: exp };
}

// =====================================================================
// 7) التحقق من المدخلات
// =====================================================================

function str_(v, max, label, required) {
  var s = String(v == null ? '' : v).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '').trim();
  if (required && !s) throw new ApiError('الحقل «' + label + '» مطلوب', 'invalid');
  if (s.length > max) throw new ApiError('الحقل «' + label + '» طويل جدًا (الحد ' + max + ')', 'invalid');
  return s;
}

function num_(v, label, opts) {
  opts = opts || {};
  if (v === '' || v == null) { if (opts.required) throw new ApiError('الحقل «' + label + '» مطلوب', 'invalid'); return ''; }
  var n = Number(v);
  if (!isFinite(n)) throw new ApiError('قيمة «' + label + '» غير صحيحة', 'invalid');
  if (opts.int && Math.floor(n) !== n) throw new ApiError('قيمة «' + label + '» يجب أن تكون عددًا صحيحًا', 'invalid');
  if (opts.min != null && n < opts.min) throw new ApiError('قيمة «' + label + '» غير صحيحة', 'invalid');
  if (opts.gt != null && !(n > opts.gt)) throw new ApiError('قيمة «' + label + '» غير صحيحة', 'invalid');
  if (n > (opts.max || 1e9)) throw new ApiError('قيمة «' + label + '» كبيرة جدًا', 'invalid');
  return n;
}

function url_(v, label) {
  var s = str_(v, 600, label, false);
  if (s && !/^https:\/\/[^\s"'<>]+$/i.test(s)) throw new ApiError('رابط «' + label + '» غير صحيح', 'invalid');
  return s;
}

function normalizePhone_(raw) {
  var p = String(raw || '').replace(/[٠-٩]/g, function (d) { return '٠١٢٣٤٥٦٧٨٩'.indexOf(d); }).replace(/[\s.\-()]/g, '');
  p = p.replace(/^(\+212|00212|212)/, '0');
  if (/^[5-7]\d{8}$/.test(p)) p = '0' + p;
  return CFG.PHONE_REGEX.test(p) ? p : null;
}

function slugify_(s) {
  return String(s).trim().toLowerCase().replace(/[^\u0600-\u06FFa-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
}

function readProductInput_(b, isUpdate, categories) {
  var out = {}, has = function (k) { return Object.prototype.hasOwnProperty.call(b, k); };
  if (!isUpdate || has('name')) out.name = str_(b.name, 150, 'اسم المنتج', true);
  if (!isUpdate || has('price')) out.price = num_(b.price, 'السعر', { required: true, gt: 0, max: 10000000 });
  if (has('oldPrice')) out.oldPrice = num_(b.oldPrice, 'السعر القديم', { min: 0, max: 10000000 });
  if (has('stock')) out.stock = num_(b.stock, 'المخزون', { int: true, min: 0, max: 1000000 });
  if (!isUpdate && !has('stock')) out.stock = 0;
  if (has('description')) out.description = str_(b.description, 15000, 'الوصف', false);
  if (has('status')) {
    out.status = str_(b.status, 20, 'الحالة', false) || 'active';
    if (CFG.PRODUCT_STATUS.indexOf(out.status) < 0) throw new ApiError('حالة المنتج غير صحيحة', 'invalid');
  } else if (!isUpdate) out.status = 'active';
  ['image1', 'image2', 'image3', 'image4'].forEach(function (k) { if (has(k)) out[k] = url_(b[k], 'الصورة'); });
  if (has('category')) {
    out.category = str_(b.category, 60, 'التصنيف', false);
    if (out.category && !categories.some(function (c) { return c.id === out.category || c.slug === out.category; })) throw new ApiError('التصنيف غير موجود', 'invalid');
    var found = categories.filter(function (c) { return c.id === out.category || c.slug === out.category; })[0];
    if (found) out.category = found.id;
  }
  if (has('featured')) out.featured = (b.featured === true || b.featured === 'true' || b.featured === 1 || b.featured === '1');
  if (has('subtitle')) out.subtitle = str_(b.subtitle, 200, 'العنوان الفرعي', false);
  if (has('features')) out.features = str_(b.features, 2000, 'المميزات', false);
  if (has('sortOrder')) out.sortOrder = num_(b.sortOrder, 'الترتيب', { int: true, min: 0, max: 100000 });
  return out;
}

// =====================================================================
// 8) المنتجات
// =====================================================================

function summary_(desc) {
  return String(desc || '').replace(/\[\[gif:[^\]]*\]\]/g, '').replace(/\s+/g, ' ').trim().slice(0, CFG.SUMMARY_LENGTH);
}

function sortProducts_(list) {
  return list.sort(function (a, b) {
    if (!!b.featured !== !!a.featured) return a.featured ? -1 : 1;
    var sa = a.sortOrder > 0 ? a.sortOrder : 1e9, sb = b.sortOrder > 0 ? b.sortOrder : 1e9;
    if (sa !== sb) return sa - sb;
    if (a.createdAt !== b.createdAt) return a.createdAt < b.createdAt ? 1 : -1;
    return (parseInt(b.id, 10) || 0) - (parseInt(a.id, 10) || 0);
  });
}

function publicProduct_(p, withDescription) {
  var o = {};
  PUBLIC_PRODUCT_FIELDS.forEach(function (k) { o[k] = p[k]; });
  o.status = 'active';
  o.summary = summary_(p.description);
  if (withDescription) {
    o.description = p.description;
    o.image2 = p.image2; o.image3 = p.image3; o.image4 = p.image4;
    o.subtitle = p.subtitle || ''; o.features = p.features || '';
  }
  return o;
}

function adminProduct_(p, light) {
  var o = {};
  Object.keys(p).forEach(function (k) { if (k !== '_row') o[k] = p[k]; });
  if (light) delete o.description;
  return o;
}

function activeProducts_() {
  return sortProducts_(readTable_('Products').rows.filter(function (p) { return p.status === 'active' && p.name && p.id !== ''; }));
}

function actionPing_() { return { ok: true, version: getVersion_() }; }
function actionVersion_() { return { version: getVersion_() }; }

function buildCatalog_() {
  var settings = publicSettings_();
  var cats = readTable_('Categories').rows
    .filter(function (c) { return c.status !== 'inactive' && c.name; })
    .sort(function (a, b) { return (a.order || 1e9) - (b.order || 1e9); })
    .map(function (c) { return { id: c.id, name: c.name, slug: c.slug || slugify_(c.name), order: c.order, image: c.image }; });
  var pages = readTable_('Pages').rows
    .filter(function (p) { return p.status !== 'inactive' && p.slug && p.title; })
    .sort(function (a, b) { return (a.order || 1e9) - (b.order || 1e9); })
    .map(function (p) { return { slug: p.slug, title: p.title }; });
  return {
    version: getVersion_(),
    generatedAt: nowStr_(),
    products: activeProducts_().map(function (p) { return publicProduct_(p, false); }),
    categories: cats, pages: pages, settings: settings
  };
}

/** نقطة المزامنة الرئيسية: تُرجع {notModified:true} إذا كانت نسخة العميل هي الأحدث. */
function actionCatalog_(p) {
  var v = getVersion_();
  if (p.v && String(p.v) === v) return { version: v, notModified: true };
  var key = 'catalog_' + v, cached = cacheGetChunked_(key);
  if (cached) return JSON.parse(cached);
  var data = buildCatalog_();
  cachePutChunked_('catalog_' + data.version, JSON.stringify(data));
  return data;
}

function actionProductsPublic_(p) {
  var list = activeProducts_();
  if (p.category) list = list.filter(function (x) { return x.category === p.category; });
  if (p.featured === '1') list = list.filter(function (x) { return x.featured; });
  if (p.q) { var q = String(p.q).toLowerCase(); list = list.filter(function (x) { return String(x.name).toLowerCase().indexOf(q) >= 0; }); }
  var off = Math.max(parseInt(p.offset, 10) || 0, 0), lim = parseInt(p.limit, 10);
  if (lim > 0) list = list.slice(off, off + Math.min(lim, 100));
  return list.map(function (x) { return publicProduct_(x, p.light !== '1'); });
}

function actionProductPublic_(p) {
  var id = str_(p.id, 60, 'المعرف', true);
  var found = readTable_('Products').rows.filter(function (x) { return String(x.id) === id; })[0];
  if (!found || found.status !== 'active') throw new ApiError('المنتج غير موجود', 'not_found');
  var o = publicProduct_(found, true);
  o.version = getVersion_();
  return o;
}

function actionProductsAdmin_(b) {
  return sortProducts_(readTable_('Products').rows).map(function (p) { return adminProduct_(p, b.light === '1' || b.light === true); });
}

function actionProductAdmin_(b) {
  var id = str_(b.id, 60, 'المعرف', true);
  var found = readTable_('Products').rows.filter(function (x) { return String(x.id) === id; })[0];
  if (!found) throw new ApiError('المنتج غير موجود', 'not_found');
  return adminProduct_(found, false);
}

function actionAddProduct_(b) {
  var cats = readTable_('Categories').rows;
  var input = readProductInput_(b, false, cats);
  var t = readTable_('Products');
  input.id = nextId_(t.rows);
  input.createdAt = nowStr_(); input.updatedAt = input.createdAt;
  appendRows_(t.sheet, t.headers, [input]);
  touch_();
  return { id: input.id };
}

function actionUpdateProduct_(b) {
  var id = str_(b.id, 60, 'المعرف', true), t = readTable_('Products');
  var found = t.rows.filter(function (x) { return String(x.id) === id; })[0];
  if (!found) throw new ApiError('المنتج غير موجود', 'not_found');
  var input = readProductInput_(b, true, readTable_('Categories').rows);
  input.updatedAt = nowStr_();
  updateRow_(t.sheet, t.headers, found._row, input);
  touch_();
  return { id: id };
}

function actionSetProductStatus_(b) {
  var status = str_(b.status, 20, 'الحالة', true);
  if (CFG.PRODUCT_STATUS.indexOf(status) < 0) throw new ApiError('حالة المنتج غير صحيحة', 'invalid');
  return actionUpdateProduct_({ id: b.id, status: status });
}

function driveIdFromUrl_(u) {
  var m = String(u || '').match(/lh3\.googleusercontent\.com\/d\/([A-Za-z0-9_-]+)/) || String(u || '').match(/[?&]id=([A-Za-z0-9_-]+)/);
  return m ? m[1] : null;
}

function actionDeleteProduct_(b) {
  var id = str_(b.id, 60, 'المعرف', true), t = readTable_('Products');
  var found = t.rows.filter(function (x) { return String(x.id) === id; })[0];
  if (!found) throw new ApiError('المنتج غير موجود', 'not_found');
  if (b.hard === false) return actionUpdateProduct_({ id: id, status: 'inactive' });
  var urls = [found.image1, found.image2, found.image3, found.image4];
  String(found.description || '').replace(/\[\[gif:(https:[^\]\s]+)\]\]/g, function (m, u) { urls.push(u); return m; });
  t.sheet.deleteRow(found._row);
  touch_();
  trashOwnedImages_(urls);
  return { id: id };
}

// =====================================================================
// 9) التصنيفات
// =====================================================================

function actionCategoriesPublic_() { return buildCatalog_().categories; }

function actionCategoriesAdmin_() {
  return readTable_('Categories').rows.map(function (c) { delete c._row; return c; });
}

function readCategoryInput_(b, isUpdate, rows, selfId) {
  var out = {};
  if (!isUpdate || 'name' in b) out.name = str_(b.name, 80, 'اسم التصنيف', true);
  if ('slug' in b || (!isUpdate && out.name)) out.slug = slugify_(str_(b.slug || out.name, 80, 'الرابط', false));
  if (out.slug !== undefined && !out.slug) throw new ApiError('رابط التصنيف غير صالح', 'invalid');
  if (out.slug && rows.some(function (c) { return c.slug === out.slug && String(c.id) !== String(selfId); })) throw new ApiError('يوجد تصنيف بنفس الرابط', 'duplicate');
  if ('order' in b) out.order = num_(b.order, 'الترتيب', { int: true, min: 0, max: 100000 });
  if ('status' in b) { out.status = str_(b.status, 20, 'الحالة', false) || 'active'; if (CFG.PRODUCT_STATUS.indexOf(out.status) < 0) throw new ApiError('الحالة غير صحيحة', 'invalid'); }
  else if (!isUpdate) out.status = 'active';
  if ('image' in b) out.image = url_(b.image, 'الصورة');
  return out;
}

function actionAddCategory_(b) {
  var t = readTable_('Categories'), input = readCategoryInput_(b, false, t.rows, null);
  input.id = nextId_(t.rows);
  appendRows_(t.sheet, t.headers, [input]);
  touch_();
  return { id: input.id };
}

function actionUpdateCategory_(b) {
  var id = str_(b.id, 60, 'المعرف', true), t = readTable_('Categories');
  var found = t.rows.filter(function (c) { return String(c.id) === id; })[0];
  if (!found) throw new ApiError('التصنيف غير موجود', 'not_found');
  updateRow_(t.sheet, t.headers, found._row, readCategoryInput_(b, true, t.rows, id));
  touch_();
  return { id: id };
}

function actionDeleteCategory_(b) {
  var id = str_(b.id, 60, 'المعرف', true), t = readTable_('Categories');
  var found = t.rows.filter(function (c) { return String(c.id) === id; })[0];
  if (!found) throw new ApiError('التصنيف غير موجود', 'not_found');
  var inUse = readTable_('Products').rows.some(function (p) { return String(p.category) === id; });
  if (inUse) throw new ApiError('لا يمكن حذف تصنيف فيه منتجات. انقل المنتجات أو عطّل التصنيف بدل الحذف.', 'in_use');
  t.sheet.deleteRow(found._row);
  touch_();
  return { id: id };
}

// =====================================================================
// 10) الصفحات والمقالات والإعدادات (قراءة عامة للمنشور فقط)
// =====================================================================

function publicSettings_() {
  var out = {};
  readTable_('Settings').rows.forEach(function (r) { if (CFG.PUBLIC_SETTINGS.indexOf(r.key) >= 0) out[r.key] = r.value; });
  return out;
}
function privateSetting_(key) {
  var r = readTable_('Settings').rows.filter(function (x) { return x.key === key; })[0];
  return r ? r.value : '';
}
function actionSettingsPublic_() { return publicSettings_(); }

function actionPagesPublic_() { return buildCatalog_().pages; }
function actionPagePublic_(p) {
  var slug = str_(p.slug, 100, 'الرابط', true);
  var f = readTable_('Pages').rows.filter(function (x) { return x.slug === slug && x.status !== 'inactive'; })[0];
  if (!f) throw new ApiError('الصفحة غير موجودة', 'not_found');
  return { slug: f.slug, title: f.title, content: f.content, updatedAt: f.updatedAt };
}

function actionArticlesPublic_() {
  return readTable_('Articles').rows.filter(function (a) { return a.status === 'active' || a.status === 'published'; })
    .sort(function (a, b) { return a.publishedAt < b.publishedAt ? 1 : -1; })
    .map(function (a) { return { id: a.id, title: a.title, slug: a.slug, excerpt: a.excerpt, image: a.image, publishedAt: a.publishedAt }; });
}
function actionArticlePublic_(p) {
  var slug = str_(p.slug || p.id, 100, 'الرابط', true);
  var f = readTable_('Articles').rows.filter(function (a) { return (a.slug === slug || String(a.id) === slug) && (a.status === 'active' || a.status === 'published'); })[0];
  if (!f) throw new ApiError('المقال غير موجود', 'not_found');
  return { id: f.id, title: f.title, slug: f.slug, excerpt: f.excerpt, content: f.content, image: f.image, publishedAt: f.publishedAt };
}

// =====================================================================
// 11) الطلبات
// =====================================================================

function actionAddOrder_(b) {
  var customerName = str_(b.customerName, 100, 'الاسم', true);
  if (customerName.length < 3) throw new ApiError('يرجى إدخال الاسم الكامل', 'invalid');
  var phone = normalizePhone_(b.phone);
  if (!phone) throw new ApiError('رقم الهاتف غير صحيح (مثال: 06XXXXXXXX)', 'invalid');
  var city = str_(b.city, 60, 'المدينة', true), address = str_(b.address, 300, 'العنوان', true);
  if (address.length < 6) throw new ApiError('يرجى إدخال العنوان بوضوح', 'invalid');
  var qty = num_(b.quantity, 'الكمية', { required: true, int: true, min: 1, max: 99 });
  var productId = str_(b.productId, 60, 'المنتج', true);

  // منع تكرار الطلب عند الضغط المزدوج: نفس الهاتف + المنتج خلال دقيقة
  var cache = CacheService.getScriptCache(), dupKey = 'dup_' + sha256Hex_(phone + '|' + productId + '|' + qty).slice(0, 32);
  var dup = cache.get(dupKey);
  if (dup) return { id: dup, duplicate: true };

  return withLock_(function () {
    var products = readTable_('Products').rows;
    var product = products.filter(function (p) { return String(p.id) === productId; })[0];
    if (!product || product.status !== 'active') throw new ApiError('هذا المنتج غير متوفر حاليًا', 'unavailable');
    if (!(product.stock >= qty)) throw new ApiError('الكمية المطلوبة غير متوفرة. المتاح: ' + (product.stock > 0 ? product.stock : 0), 'stock');

    var t = readTable_('Orders');
    var price = Number(product.price);                 // السعر دائمًا من الورقة، لا من المتصفح
    var order = {
      id: nextId_(t.rows), date: nowStr_(), productId: String(product.id), productName: product.name,
      customerName: customerName, phone: phone, city: city, address: address,
      quantity: qty, price: price, total: price * qty, status: 'new'
    };
    appendRows_(t.sheet, t.headers, [order]);
    if (String(privateSetting_('decrementStockOnOrder')).toLowerCase() === 'true') {
      var pt = readTable_('Products');
      var pr = pt.rows.filter(function (p) { return String(p.id) === productId; })[0];
      if (pr) updateRow_(pt.sheet, pt.headers, pr._row, { stock: Math.max(0, pr.stock - qty), updatedAt: nowStr_() });
      touch_();
    }
    cache.put(dupKey, order.id, 60);
    return { id: order.id };
  }, false);
}

function orderOut_(o) { delete o._row; return o; }

function actionOrders_() {
  return readTable_('Orders').rows.map(orderOut_).sort(function (a, b) { return (parseInt(b.id, 10) || 0) - (parseInt(a.id, 10) || 0); });
}

function actionUpdateOrder_(b) {
  var id = str_(b.id, 60, 'المعرف', true), status = str_(b.status, 20, 'الحالة', true);
  if (CFG.ORDER_STATUS.indexOf(status) < 0) throw new ApiError('حالة الطلب غير صحيحة', 'invalid');
  var t = readTable_('Orders'), f = t.rows.filter(function (o) { return String(o.id) === id; })[0];
  if (!f) throw new ApiError('الطلب غير موجود', 'not_found');
  updateRow_(t.sheet, t.headers, f._row, { status: status });
  return { id: id, status: status };
}

function actionDeleteOrder_(b) {
  var id = str_(b.id, 60, 'المعرف', true), t = readTable_('Orders');
  var f = t.rows.filter(function (o) { return String(o.id) === id; })[0];
  if (!f) throw new ApiError('الطلب غير موجود', 'not_found');
  t.sheet.deleteRow(f._row);
  return { id: id };
}

function actionDashboard_() {
  var products = readTable_('Products').rows, orders = actionOrders_();
  var sales = 0, fresh = 0;
  orders.forEach(function (o) { if (o.status !== 'cancelled') sales += Number(o.total) || 0; if (o.status === 'new') fresh++; });
  return { products: products.length, orders: orders.length, newOrders: fresh, sales: sales, latest: orders.slice(0, 8) };
}

function actionForceSync_() { return { version: touch_() }; }

// =====================================================================
// 12) رفع الصور إلى Google Drive
// =====================================================================

function ensureDriveFolder_() {
  var props = PropertiesService.getScriptProperties(), id = props.getProperty('DRIVE_FOLDER_ID');
  if (id) { try { return DriveApp.getFolderById(id); } catch (e) { /* أعد الإنشاء */ } }
  var it = DriveApp.getFoldersByName(CFG.DRIVE_FOLDER_NAME), folder = it.hasNext() ? it.next() : DriveApp.createFolder(CFG.DRIVE_FOLDER_NAME);
  props.setProperty('DRIVE_FOLDER_ID', folder.getId());
  return folder;
}

function actionUploadImage_(b) {
  var mime = str_(b.mime, 40, 'نوع الملف', true).toLowerCase();
  if (CFG.IMAGE_MIME.indexOf(mime) < 0) throw new ApiError('نوع الصورة غير مدعوم (JPG / PNG / WebP / GIF)', 'invalid');
  var data = String(b.data || '');
  if (!/^[A-Za-z0-9+\/=\s]+$/.test(data) || data.length < 100) throw new ApiError('بيانات الصورة غير صحيحة', 'invalid');
  var bytes = Utilities.base64Decode(data);
  if (bytes.length > CFG.MAX_IMAGE_BYTES) throw new ApiError('حجم الصورة كبير جدًا', 'too_large');
  var ext = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/gif': 'gif' }[mime];
  var blob = Utilities.newBlob(bytes, mime, 'taja-' + Date.now() + '.' + ext);
  var file = ensureDriveFolder_().createFile(blob);
  file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
  return { url: 'https://lh3.googleusercontent.com/d/' + file.getId(), id: file.getId() };
}

/** يحذف فقط الملفات التي داخل مجلد الصور الخاص بالمتجر (حماية من حذف ملفات أخرى). */
function trashOwnedImages_(urls) {
  var folderId = PropertiesService.getScriptProperties().getProperty('DRIVE_FOLDER_ID');
  if (!folderId) return;
  urls.forEach(function (u) {
    var id = driveIdFromUrl_(u);
    if (!id) return;
    try {
      var f = DriveApp.getFileById(id), parents = f.getParents(), own = false;
      while (parents.hasNext()) if (parents.next().getId() === folderId) own = true;
      if (own) f.setTrashed(true);
    } catch (e) { /* الملف محذوف أو غير متاح */ }
  });
}

// =====================================================================
// 13) إعادة بناء الموقع على Cloudflare (اختياري)
// ---------------------------------------------------------------------
// يعمل فقط إذا وُجدت DEPLOY_HOOK في Script Properties (رابط Deploy Hook من Cloudflare Pages).
// المتجر الحالي يتحدث وقت التشغيل بدون بناء، لذا هذا الجزء لا غنى عنه إلا إن كنت تنشر نسخة مبنية.
// BUILD_GAP_SECONDS: أقل فاصل بين بناءين (الافتراضي 90). التغييرات المتتالية تُجمَّع في بناء واحد.
// =====================================================================

function buildGapMs_() {
  var g = parseInt(PropertiesService.getScriptProperties().getProperty('BUILD_GAP_SECONDS'), 10);
  return (g > 0 ? g : CFG.BUILD_GAP_DEFAULT) * 1000;
}

function fireBuild_(reason) {
  var props = PropertiesService.getScriptProperties(), hook = props.getProperty('DEPLOY_HOOK');
  if (!hook) throw new ApiError('DEPLOY_HOOK غير مضبوط في Script Properties', 'config');
  var res = UrlFetchApp.fetch(hook, { method: 'post', muteHttpExceptions: true });
  var code = res.getResponseCode();
  props.setProperty('LAST_BUILD_AT', String(Date.now()));
  props.setProperty('LAST_BUILD_CODE', String(code));
  props.setProperty('LAST_BUILD_REASON', reason || '');
  if (code >= 200 && code < 300) props.deleteProperty('BUILD_PENDING');
  return code;
}

/** يُستدعى عند كل تغيير: يبني فورًا إن مضى الفاصل، وإلا يؤجّل (ويكمله مشغّل الدقيقة). */
function requestBuild_() {
  var props = PropertiesService.getScriptProperties();
  if (!props.getProperty('DEPLOY_HOOK')) return;
  var last = Number(props.getProperty('LAST_BUILD_AT')) || 0;
  if (Date.now() - last >= buildGapMs_()) fireBuild_('change'); else props.setProperty('BUILD_PENDING', '1');
}

/** مشغّل كل دقيقة: ينفّذ البناء المؤجَّل بعد انقضاء الفاصل. */
function processBuildQueue() {
  var props = PropertiesService.getScriptProperties();
  if (props.getProperty('BUILD_PENDING') !== '1' || !props.getProperty('DEPLOY_HOOK')) return;
  if (Date.now() - (Number(props.getProperty('LAST_BUILD_AT')) || 0) >= buildGapMs_()) fireBuild_('queued');
}

/** شغّلها مرة واحدة: يثبّت مراقبة التغييرات اليدوية ومشغّل الدقيقة للبناء المؤجَّل. */
function installTrigger() {
  var ss = ss_(), triggers = ScriptApp.getProjectTriggers();
  var has = function (fn) { return triggers.some(function (t) { return t.getHandlerFunction() === fn; }); };
  if (!has('onSheetEdit')) ScriptApp.newTrigger('onSheetEdit').forSpreadsheet(ss).onEdit().create();
  if (!has('processBuildQueue')) ScriptApp.newTrigger('processBuildQueue').timeBased().everyMinutes(1).create();
  console.log('المشغّلات جاهزة.');
}

/** اختبار الاتصال: يطلق بناءً الآن ويطبع رمز الاستجابة (لا يطبع الرابط). */
function testBuild() {
  var code = fireBuild_('test');
  console.log('استجابة Cloudflare: ' + code);
  return code;
}

function actionBuildStatus_() {
  var props = PropertiesService.getScriptProperties();
  var configured = !!props.getProperty('DEPLOY_HOOK'), last = Number(props.getProperty('LAST_BUILD_AT')) || 0;
  return {
    configured: configured,
    lastBuildAt: last ? Utilities.formatDate(new Date(last), tz_(), 'yyyy-MM-dd HH:mm') : '',
    lastCode: props.getProperty('LAST_BUILD_CODE') || '',
    lastReason: props.getProperty('LAST_BUILD_REASON') || '',
    pending: props.getProperty('BUILD_PENDING') === '1',
    gapSeconds: buildGapMs_() / 1000
  };
}

function actionTriggerBuild_() {
  var code = fireBuild_('manual');
  if (code < 200 || code >= 300) throw new ApiError('رفض Cloudflare الطلب (' + code + ')', 'build_failed');
  return actionBuildStatus_();
}
