/* اختبارات الواجهة في Chromium حقيقي: الكود الحقيقي للموقع + Code.gs الحقيقي عبر المحاكي.
   البيانات تُنشأ داخل الاختبار فقط عبر واجهة الإدارة، وليست جزءًا من الموقع. */
const { chromium } = require("playwright");
const assert = require("node:assert/strict");
const { staticServer, attachBackend, newBackend, ADMIN } = require("./harness");

const results = []; let failed = 0;
async function step(name, fn) {
  try { await fn(); results.push("✔ " + name); console.log("✔ " + name); }
  catch (e) { failed++; results.push("✘ " + name + " — " + e.message.split("\n")[0]); console.log("✘ " + name + "\n   " + e.message.split("\n").slice(0, 4).join("\n   ")); }
}
const IMG = "https://lh3.googleusercontent.com/d/";

(async () => {
  const { server, url } = await staticServer();
  const rt = newBackend();
  // ---- تهيئة البيانات عبر API الإدارة (نفس ما يفعله المدير) ----
  const catCars = rt.admin("addCategory", { name: "سيارات", order: 1 }).data.id;
  const catDolls = rt.admin("addCategory", { name: "دمى", order: 2 }).data.id;
  const ids = {};
  const mk = (key, o) => { ids[key] = rt.admin("addProduct", Object.assign({ stock: 10, image1: IMG + key }, o)).data.id; };
  mk("car", { name: "سيارة سباق حمراء", price: 120, oldPrice: 150, category: catCars, description: "- سرعة عالية\n- بطارية تدوم\n\nلعبة رائعة للأطفال فوق 3 سنوات.\n[[gif:https://lh3.googleusercontent.com/d/gif1]]", featured: true });
  mk("doll", { name: "دمية دب", price: 80, category: catDolls, description: "دمية ناعمة" });
  mk("out", { name: "لعبة نفدت", price: 50, stock: 0, category: catDolls });
  mk("low", { name: "قطار خشبي", price: 200, stock: 3, category: catCars });
  for (let i = 1; i <= 13; i++) mk("x" + i, { name: "لعبة رقم " + i, price: 10 + i });
  rt.admin("addProduct", { name: "منتج مخفي", price: 5, stock: 5, status: "inactive" });

  const browser = await chromium.launch();
  const newCtx = async (opts) => {
    const mode = { fail: false }, ctx = await browser.newContext(Object.assign({ viewport: { width: 1280, height: 900 }, locale: "ar" }, opts || {}));
    const log = await attachBackend(ctx, rt, mode);
    const errors = [], failedReq = [];
    ctx.on("page", pg => {
      pg.on("pageerror", e => errors.push("pageerror: " + e.message));
      pg.on("console", m => { if (m.type() === "error") errors.push("console: " + m.text()); });
      pg.on("response", r => { if (r.status() >= 400 && r.url().startsWith(url)) failedReq.push(r.status() + " " + r.url()); });
    });
    return { ctx, mode, log, errors, failedReq };
  };
  const catalogCalls = log => log.filter(l => l.action === "catalog");
  const cards = page => page.locator("#shopGrid .card:not(.skel)");

  // ===== المتجر =====
  const S = await newCtx({ viewport: { width: 1280, height: 400 } }); const page = await S.ctx.newPage();
  await step("الصفحة الرئيسية تُحمَّل بلا أخطاء وتعرض المنتجات الحقيقية (12 بطاقة + عرض المزيد)", async () => {
    await page.goto(url + "/index.html");
    await page.waitForSelector("#shopGrid .card:not(.skel)");
    assert.equal(await cards(page).count(), 12);
    assert.equal(await page.locator("#moreBtn").isVisible(), true);
    assert.match(await page.locator("#shopCount").innerText(), /^17 منتج/);   // 18 منتج منها 1 مخفي
    assert.equal(await page.locator("text=منتج مخفي").count(), 0, "المنتج المعطّل لا يظهر");
    assert.equal(catalogCalls(S.log).length, 1, "طلب كتالوج واحد فقط");
    assert.equal(S.log.length, 1, "لا طلبات أخرى");
  });
  await step("عرض المزيد يحمّل الباقي تدريجيًا", async () => {
    await page.locator("#moreBtn").click();
    await page.waitForFunction(() => document.querySelectorAll("#shopGrid .card").length === 17);
    assert.equal(await page.locator("#shopMore").isHidden(), true);
  });
  await step("الزيارة الثانية: عرض فوري من الكاش بدون أي طلب شبكة (ضمن مدة الصلاحية)", async () => {
    const before = S.log.length;
    await page.reload(); await page.waitForSelector("#shopGrid .card:not(.skel)");
    assert.equal(await cards(page).count(), 12);
    await page.waitForTimeout(300);
    assert.equal(S.log.length, before, "لم يُرسل أي طلب");
  });
  await step("كاش منتهي: طلب خفيف واحد بنسخة v ويرجع notModified دون إعادة بناء", async () => {
    await page.evaluate(() => { const k = Object.keys(localStorage).find(x => x.endsWith("catalog")); const o = JSON.parse(localStorage.getItem(k)); o.t -= 3600e3; localStorage.setItem(k, JSON.stringify(o)); });
    const before = S.log.length;
    await page.reload(); await page.waitForSelector("#shopGrid .card:not(.skel)");
    await page.waitForTimeout(500);
    const calls = S.log.slice(before);
    assert.equal(calls.length, 1); assert.ok(calls[0].v, "أرسل نسخة الكاش"); 
    const res = rt.get({ action: "catalog", v: calls[0].v }).data; assert.equal(res.notModified, true);
  });
  await step("تعديل منتج في الشيت ينعكس على الموقع بدون إعادة نشر (عبر المزامنة)", async () => {
    rt.advance(10);
    rt.admin("updateProduct", { id: ids.doll, price: 65, name: "دمية دب كبيرة" });
    await page.evaluate(() => { const k = Object.keys(localStorage).find(x => x.endsWith("catalog")); const o = JSON.parse(localStorage.getItem(k)); o.t -= 3600e3; localStorage.setItem(k, JSON.stringify(o)); });
    // المزامنة التلقائية عند عودة التبويب للظهور: بلا إعادة تحميل الصفحة (وحالة البحث تبقى)
    await page.locator("#searchInput").fill("دب"); await page.waitForSelector(".card:has-text('دمية دب')");
    await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
    await page.waitForSelector("text=دمية دب كبيرة", { timeout: 5000 });
    assert.ok((await page.locator(".card", { hasText: "دمية دب كبيرة" }).innerText()).includes("65"));
    await page.locator("#searchInput").fill(""); await page.waitForTimeout(300);
  });
  await step("تعديل يدوي مباشر في خلية الشيت + onSheetEdit يصل للموقع", async () => {
    rt.advance(10);
    const sh = rt.sheets.get("Products"), col = sh.data[0].indexOf("price"), nameCol = sh.data[0].indexOf("name");
    const row = sh.data.findIndex(r => r && r[nameCol] === "سيارة سباق حمراء");
    sh.data[row][col] = 99; rt.sandbox.onSheetEdit({ range: { getSheet: () => sh } });
    const v = await page.evaluate(() => window.tajaSync());
    assert.ok(v);
    await page.locator("#searchInput").fill("سباق"); await page.waitForTimeout(400);
    assert.ok((await page.locator(".card").first().innerText()).includes("99"));
    await page.locator("#searchInput").fill("");
  });
  await step("فشل الاتصال مع وجود كاش: تُعرض آخر نسخة مع تنبيه، ولا تُستبدل ببيانات فارغة", async () => {
    await page.evaluate(() => { const k = Object.keys(localStorage).find(x => x.endsWith("catalog")); const o = JSON.parse(localStorage.getItem(k)); o.t -= 3600e3; localStorage.setItem(k, JSON.stringify(o)); });
    S.mode.fail = true;
    await page.reload(); await page.waitForSelector("#shopGrid .card:not(.skel)");
    await page.waitForSelector("#syncNote:not([hidden])", { timeout: 15000 });
    assert.ok(await cards(page).count() >= 12, "المنتجات المحفوظة ما زالت معروضة");
    const stored = await page.evaluate(() => JSON.parse(localStorage.getItem(Object.keys(localStorage).find(x => x.endsWith("catalog")))).v.products.length);
    assert.equal(stored, 17, "الكاش الصحيح لم يُمس");
  });
  await step("فشل الاتصال بلا كاش: رسالة خطأ واضحة + إعادة محاولة تعمل (وبدون حلقة لا نهائية)", async () => {
    const fresh = await newCtx(); fresh.mode.fail = true; const p2 = await fresh.ctx.newPage();
    await p2.goto(url + "/index.html");
    await p2.waitForSelector("#retryBtn", { timeout: 20000 });
    assert.match(await p2.locator("#shopState").innerText(), /تعذر|خطأ/);
    const attempts = fresh.log.length; assert.equal(attempts, 0);   // الطلبات الفاشلة لم تصل للمحاكي (500 مباشر)
    fresh.mode.fail = false; await p2.locator("#retryBtn").click();
    await p2.waitForSelector("#shopGrid .card:not(.skel)"); assert.equal(await cards(p2).count(), 12);
    await fresh.ctx.close();
  });
  S.mode.fail = false;
  await step("البحث العربي + التصنيفات + العروض + المتوفر + لا نتائج + إعادة الضبط", async () => {
    await page.goto(url + "/index.html"); await page.waitForSelector("#shopGrid .card:not(.skel)");
    await page.locator("#searchInput").fill("سياره"); await page.waitForTimeout(400);       // تطبيع ة ↔ ه
    assert.equal(await page.locator(".card").count(), 1, "البحث يطبّع التاء المربوطة");
    await page.locator("#searchInput").fill("سيارة"); await page.waitForTimeout(400);
    assert.equal(await page.locator(".card").count(), 1);
    await page.locator("#searchInput").fill("zzz"); await page.waitForTimeout(400);
    assert.match(await page.locator("#shopState").innerText(), /لا توجد نتائج/);
    await page.locator("#resetBtn").click(); assert.equal(await cards(page).count(), 12);
    await page.locator('.chip[data-val="offers"]').click(); assert.equal(await page.locator(".card").count(), 1);
    await page.locator('.chip[data-val="offers"]').click();
    await page.locator('.chip[data-kind="cat"]', { hasText: "دمى" }).click(); assert.equal(await page.locator(".card").count(), 2);
    await page.locator('.chip[data-val="stock"]').click(); assert.equal(await page.locator(".card").count(), 1);
    await page.locator('.chip[data-kind="cat"]', { hasText: "الكل" }).click(); await page.locator('.chip[data-val="stock"]').click();
    await page.selectOption("#sortSel", "low"); const first = await page.locator(".card .card-price b").first().innerText(); assert.match(first, /^11 /);
  });
  await step("بطاقات: نفد المخزون + باقي X + خصم + مميّز", async () => {
    await page.selectOption("#sortSel", "default");
    await page.locator('.chip[data-kind="cat"]', { hasText: "دمى" }).click();
    assert.equal(await page.locator(".card.out").count(), 1); assert.match(await page.locator(".card.out").innerText(), /عرض المنتج/);
    await page.locator('.chip[data-kind="cat"]', { hasText: "سيارات" }).first().click();
    assert.match(await page.locator(".card", { hasText: "قطار" }).innerText(), /باقي 3/);
    await page.locator('.chip[data-kind="cat"]', { hasText: "الكل" }).click();
    assert.match(await page.locator(".card", { hasText: "سيارة سباق" }).innerText(), /-34%|-34/);   // 99 بعد التعديل اليدوي
  });

  // ===== صفحة المنتج =====
  await step("صفحة المنتج: تفاصيل + وصف نقطي + GIF + SEO + بيانات منظمة + بلا أخطاء", async () => {
    S.log.length = 0;
    await page.goto(url + "/index.html"); await page.waitForSelector("#shopGrid .card:not(.skel)");
    await page.locator(".card", { hasText: "سيارة سباق" }).locator(".card-btn").click();
    await page.waitForSelector("#productView:not([hidden])");
    assert.equal(await page.locator("#pTitle").innerText(), "سيارة سباق حمراء");
    assert.equal(await page.locator("#pDescBody li").count(), 2);
    assert.equal(await page.locator("#pDescBody img").count(), 1);
    assert.match(await page.title(), /سيارة سباق حمراء/);
    const ld = JSON.parse(await page.locator("#ld").innerText()); assert.equal(ld["@type"], "Product"); assert.equal(ld.offers.availability, "https://schema.org/InStock");
    await page.waitForSelector("#related:not([hidden])"); assert.ok(await page.locator("#relatedGrid .card").count() >= 1);
    const productCalls = S.log.filter(l => l.action === "product"); assert.equal(productCalls.length, 1, "طلب تفاصيل واحد");
    assert.equal(new Set(S.log.map(l => l.url)).size, S.log.length, "لا طلبات GET مكررة");
  });
  await step("نموذج الطلب: أخطاء التحقق بالعربية، ثم إرسال ناجح، ثم صفحة الشكر، والطلب في الشيت بالسعر الحقيقي", async () => {
    await page.locator("#oBtn").click();
    assert.match(await page.locator('[data-for="customerName"]').innerText(), /الاسم/);
    assert.match(await page.locator('[data-for="phone"]').innerText(), /غير صحيح/);
    await page.fill("#oName", "ليلى بنعلي"); await page.fill("#oPhone", "٠٦١٢٣٤٥٦٧٨"); await page.fill("#oCity", "فاس"); await page.fill("#oAddress", "شارع الحسن الثاني رقم 10");
    await page.locator("#qtyPlus").click(); assert.match(await page.locator("#oTotal").innerText(), /^198 /);
    await Promise.all([page.waitForURL(/thanks\.html/), page.locator("#oBtn").click()]);
    assert.match(await page.locator("#tId").innerText(), /^#\d+/); assert.match(await page.locator("#tTotal").innerText(), /^198 /);
    const orders = rt.admin("orders").data; assert.equal(orders.length, 1);
    assert.equal(orders[0].price, 99); assert.equal(orders[0].total, 198); assert.equal(orders[0].phone, "0612345678"); assert.equal(orders[0].customerName, "ليلى بنعلي");
  });
  await step("منتج نفد: النموذج معطّل وزر الطلب غير متاح", async () => {
    await page.goto(url + "/product.html?id=" + ids.out); await page.waitForSelector("#productView:not([hidden])");
    assert.equal(await page.locator("#oBtn").isDisabled(), true); assert.equal(await page.locator("#oBtn").innerText(), "نفد المخزون");
    assert.equal(await page.locator("#goOrder").isHidden(), true);
  });
  await step("منتج غير موجود/معطّل: رسالة واضحة وزر عودة", async () => {
    await page.goto(url + "/product.html?id=99999"); await page.waitForSelector("#pState a.btn");
    assert.match(await page.locator("#pState").innerText(), /غير متوفر/);
    await page.goto(url + "/product.html"); await page.waitForSelector("#pState a.btn"); assert.match(await page.locator("#pState").innerText(), /غير موجود/);
  });
  await step("صفحة المنتج تعمل عند انقطاع الاتصال باستعمال النسخة المحفوظة", async () => {
    await page.goto(url + "/product.html?id=" + ids.doll); await page.waitForSelector("#productView:not([hidden])");
    await page.evaluate(() => { Object.keys(localStorage).filter(x => x.includes("p:")).forEach(k => { const o = JSON.parse(localStorage.getItem(k)); o.t -= 3600e3; localStorage.setItem(k, JSON.stringify(o)); }); });
    S.mode.fail = true; await page.reload(); await page.waitForSelector("#productView:not([hidden])", { timeout: 20000 });
    assert.match(await page.locator("#pTitle").innerText(), /دمية دب/); S.mode.fail = false;
  });

  // ===== الجوال =====
  await step("الجوال 390px: لا تمرير أفقي في الرئيسية والمنتج + القائمة تعمل + أزرار ≥ 44px", async () => {
    const M = await newCtx({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 }); const m = await M.ctx.newPage();
    await m.goto(url + "/index.html"); await m.waitForSelector("#shopGrid .card:not(.skel)");
    assert.ok(await m.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), "index overflow");
    await m.locator("#menuToggle").click(); assert.equal(await m.locator("#mainNav").evaluate(e => e.classList.contains("open")), true);
    await m.keyboard.press("Escape");
    const small = await m.evaluate(() => [...document.querySelectorAll("button, .btn, .chip, select, .icon-btn")].filter(e => e.offsetParent && !e.closest(".s-dots")).map(e => ({ t: (e.className || e.tagName) + "|" + (e.textContent || "").trim().slice(0, 12), h: e.getBoundingClientRect().height })).filter(x => x.h < 40));
    assert.deepEqual(small, [], "عناصر صغيرة: " + JSON.stringify(small));
    await m.screenshot({ path: "/tmp/claude-0/shot-mobile-index.png" });
    await m.goto(url + "/product.html?id=" + ids.car); await m.waitForSelector("#productView:not([hidden])");
    assert.ok(await m.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), "product overflow");
    await m.screenshot({ path: "/tmp/claude-0/shot-mobile-product.png" });
    await M.ctx.close();
  });

  // ===== لوحة التحكم =====
  const AD = await newCtx(); const ap = await AD.ctx.newPage();
  await step("الإدارة: دخول خاطئ يظهر رسالة، دخول صحيح يفتح اللوحة ويعرض الإحصاءات", async () => {
    await ap.goto(url + "/admin.html"); await ap.waitForSelector("#loginForm");
    await ap.fill("#username", "boss"); await ap.fill("#password", "wrong"); await ap.click("#loginBtn");
    await ap.waitForSelector("#loginMessage.error:not([hidden])");
    await ap.fill("#password", ADMIN.pass); await ap.click("#loginBtn");
    await ap.waitForSelector("#appView:not([hidden])");
    await ap.waitForFunction(() => document.getElementById("statProducts").textContent !== "-");
    assert.equal(await ap.locator("#statProducts").innerText(), "18"); assert.equal(await ap.locator("#statOrders").innerText(), "1");
    const posts = AD.log.filter(l => l.method === "GET" && ["orders", "dashboard", "products"].includes(l.action)); assert.equal(posts.length, 0, "طلبات الإدارة لا تمر عبر GET");
  });
  await step("الإدارة: إضافة تصنيف من الواجهة", async () => {
    await ap.click('[data-section="categories"]'); await ap.click("#addCategoryBtn");
    await ap.fill("#c-name", "ألعاب تركيب"); await ap.click("#saveCategoryBtn");
    await ap.waitForSelector("#categoriesBody td:has-text('ألعاب تركيب')");
  });
  await step("الإدارة: إضافة منتج (مع رفع صورة وتصنيف ومميّز وترتيب) ← يظهر في المتجر", async () => {
    await ap.click('[data-section="products"]'); await ap.click("#addProductBtn");
    await ap.fill("#f-name", "مكعبات ملونة"); await ap.fill("#f-price", "45"); await ap.fill("#f-stock", "12");
    await ap.selectOption("#f-category", { label: "ألعاب تركيب" }); await ap.check("#f-featured"); await ap.fill("#f-sortOrder", "1");
    await ap.fill("#f-description", "- 50 قطعة\nمكعبات آمنة");
    const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64");
    await ap.setInputFiles('.uslot[data-key="image1"] input[type=file]', { name: "a.png", mimeType: "image/png", buffer: png });
    await ap.waitForFunction(() => /googleusercontent/.test(document.querySelector('input[name="image1"]').value), null, { timeout: 15000 });
    await ap.click("#saveProductBtn"); await ap.waitForSelector("#productsGrid .pname:has-text('مكعبات ملونة')");
    assert.equal(rt.admin("products", { light: "1" }).data.length, 19);
    const pub = await (await S.ctx.newPage()); await pub.goto(url + "/index.html?sync=1"); await pub.waitForSelector("#shopGrid .card:not(.skel)");
    assert.match(await pub.locator(".card").first().innerText(), /مكعبات ملونة/, "المميّز بترتيب 1 أولًا");
    await pub.close();
  });
  await step("الإدارة: تعديل السعر ثم تعطيل ثم حذف المنتج", async () => {
    await ap.locator(".pcard", { hasText: "مكعبات ملونة" }).locator('[data-action="edit"]').click();
    await ap.waitForFunction(() => !document.getElementById("f-description").disabled);
    assert.match(await ap.inputValue("#f-description"), /مكعبات آمنة/);
    await ap.fill("#f-price", "40"); await ap.selectOption("#f-status", "inactive"); await ap.click("#saveProductBtn");
    await ap.waitForSelector("#modalTitle", { state: "hidden", timeout: 5000 }).catch(() => {});
    await ap.waitForSelector(".pcard.off:has-text('مكعبات ملونة')");
    assert.equal(rt.get({ action: "catalog" }).data.products.some(p => p.name === "مكعبات ملونة"), false, "المعطّل يختفي من المتجر");
    await ap.locator(".pcard", { hasText: "مكعبات ملونة" }).locator('[data-action="activate"]').click();
    await ap.waitForFunction(() => ![...document.querySelectorAll(".pcard.off")].some(e => e.textContent.includes("مكعبات")));
    await ap.locator(".pcard", { hasText: "مكعبات ملونة" }).locator('[data-action="delete"]').click(); await ap.click("#confirmYes");
    await ap.waitForFunction(() => ![...document.querySelectorAll(".pname")].some(e => e.textContent.includes("مكعبات")));
    assert.equal(rt.admin("products", { light: "1" }).data.some(p => p.name === "مكعبات ملونة"), false);
  });
  await step("الإدارة: الطلبات وتغيير الحالة، ومحاكيا الإعلانات وواتساب يعملان", async () => {
    await ap.click('[data-section="orders"]'); await ap.waitForSelector("#ordersBody .status-select");
    await ap.selectOption("#ordersBody .status-select", "confirmed");
    await ap.waitForFunction(() => document.getElementById("toast").textContent.includes("تم تحديث"));
    assert.equal(rt.admin("orders").data[0].status, "confirmed");
    await ap.click('[data-section="wa"]');
    await ap.fill("#wa-price", "200"); await ap.fill("#wa-cost", "80"); await ap.fill("#wa-shipping", "30"); await ap.fill("#wa-budget", "300"); await ap.fill("#wa-messages", "50"); await ap.fill("#wa-confirm", "60"); await ap.fill("#wa-deliver", "80");
    await ap.click("#waCalcBtn"); await ap.waitForSelector("#wa-results:not([hidden])");
    assert.match(await ap.locator("#wa-row").innerText(), /24/);   // 50*0.6*0.8 = 24 موصل
    await ap.click('[data-section="ads"]'); await ap.waitForSelector("#adsKpis .stat");
  });
  await step("الإدارة: زر فرض المزامنة يرفع النسخة، وتسجيل الخروج", async () => {
    const v1 = rt.get({ action: "version" }).data.version; rt.advance(5);
    await ap.click("#forceSyncBtn"); await ap.waitForFunction(() => document.getElementById("toast").textContent.includes("نسخة"));
    assert.notEqual(rt.get({ action: "version" }).data.version, v1);
    await ap.click("#logoutBtn"); await ap.waitForSelector("#loginForm");
  });
  await step("جلسة منتهية/مرفوضة: يعود المستخدم لشاشة الدخول برسالة", async () => {
    await ap.fill("#username", "boss"); await ap.fill("#password", ADMIN.pass); await ap.click("#loginBtn"); await ap.waitForSelector("#appView:not([hidden])");
    await ap.evaluate(() => { const k = "taja_admin_session"; const s = JSON.parse(localStorage.getItem(k)); s.token = s.token.slice(0, -3) + "AAA"; localStorage.setItem(k, JSON.stringify(s)); });
    await ap.click('[data-section="orders"]'); await ap.waitForSelector("#loginView:not([hidden])", { timeout: 8000 });
    assert.match(await ap.locator("#loginMessage").innerText(), /انتهت الجلسة/);
  });

  // ===== صفحة الهبوط + الصفحات الأساسية + واتساب =====
  await step("صفحة الهبوط: مميزات من العمود، عنوان فرعي، شريط مزايا، أسئلة شائعة، واتساب مخفي بلا رقم", async () => {
    rt.admin("updateProduct", { id: ids.car, subtitle: "الأسرع في الحي", features: "عجلات مطاطية\nبطارية تدوم ساعتين" });
    const lp = await S.ctx.newPage(); await lp.goto(url + "/product.html?id=" + ids.car + "&x=1");
    await lp.evaluate(() => localStorage.clear()); await lp.reload();
    await lp.waitForSelector("#productView:not([hidden])");
    assert.equal(await lp.locator("#pSubtitle").innerText(), "الأسرع في الحي");
    assert.deepEqual(await lp.locator("#featList li").allInnerTexts(), ["عجلات مطاطية", "بطارية تدوم ساعتين"]);
    assert.equal(await lp.locator(".benefit").count(), 4); assert.equal(await lp.locator(".faq details").count(), 3);
    assert.equal(await lp.locator("#pWa").isHidden(), true, "بلا رقم واتساب لا يظهر الزر");
    assert.match(await lp.locator("#pRibbon").innerText(), /خصم/);
    assert.ok(await lp.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
    await lp.close();
  });
  await step("من نحن وتواصل معنا: محتوى من الشيت، وواتساب يعمل بعد ضبط الرقم في Settings", async () => {
    const sp = await S.ctx.newPage();
    await sp.goto(url + "/page.html?slug=about"); await sp.waitForSelector("#pageBox:not([hidden])");
    assert.equal(await sp.locator("#pageTitle").innerText(), "من نحن"); assert.match(await sp.locator("#pageBody").innerText(), /taja market/);
    assert.ok((await sp.locator(".main-nav a, #footLinks a").allInnerTexts()).join("|").includes("تواصل معنا"));
    await sp.goto(url + "/page.html?slug=contact"); await sp.waitForSelector("#pageBox:not([hidden])");
    await sp.waitForSelector("#waMissing:not([hidden])");
    // المدير يضبط الرقم من الشيت
    const sh = rt.sheets.get("Settings"); sh.data.forEach(r => { if (r && r[0] === "whatsapp") r[1] = "212600000000"; });
    rt.advance(10); rt.sandbox.onSheetEdit({ range: { getSheet: () => sh } });
    await sp.goto(url + "/page.html?slug=contact&sync=1"); await sp.evaluate(() => localStorage.clear()); await sp.reload();
    await sp.waitForSelector("#waCard:not([hidden])");
    assert.match(await sp.locator("#waBtn").getAttribute("href"), /^https:\/\/wa\.me\/212600000000\?text=/);
    const [popup] = await Promise.all([sp.waitForEvent("popup"), (async () => { await sp.fill("#waName", "سارة"); await sp.fill("#waText", "هل اللعبة متوفرة؟"); await sp.click("#waForm button[type=submit]"); })()]);
    const dest = decodeURIComponent(popup.url()); assert.ok(dest.includes("wa.me/212600000000") && dest.includes("سارة") && dest.includes("هل اللعبة متوفرة؟"), dest);
    await popup.close();
    // زر واتساب في صفحة المنتج + الفوتر
    await sp.goto(url + "/product.html?id=" + ids.car); await sp.waitForSelector("#productView:not([hidden])");
    assert.match(await sp.locator("#pWa").getAttribute("href"), /wa\.me\/212600000000\?text=.*%D8%B3%D9%8A%D8%A7%D8%B1%D8%A9/);
    assert.equal(await sp.locator('.socials a[data-social="whatsapp"]').isVisible(), true);
    await sp.close();
  });
  await step("الإدارة: حقول العنوان الفرعي والمميزات تُحفظ، وعامل ADMIN_TOKEN الاختياري، وبطاقة البناء", async () => {
    rt.props.REQUIRE_ADMIN_TOKEN_LOGIN = "true";
    const k = await newCtx(); const kp = await k.ctx.newPage();
    await kp.goto(url + "/admin.html"); await kp.waitForSelector("#loginForm");
    await kp.fill("#username", "boss"); await kp.fill("#password", ADMIN.pass); await kp.click("#loginBtn");
    await kp.waitForSelector("#adminKeyField:not([hidden])");
    await kp.fill("#adminKey", "t".repeat(48)); await kp.click("#loginBtn"); await kp.waitForSelector("#appView:not([hidden])");
    assert.equal(await kp.locator("#buildCard").isHidden(), true, "بلا DEPLOY_HOOK لا تظهر البطاقة");
    rt.props.DEPLOY_HOOK = "https://hook.test/x"; rt.props.BUILD_GAP_SECONDS = "60";
    await kp.reload(); await kp.waitForSelector("#buildCard:not([hidden])");
    rt.advance(61000); await kp.click("#buildBtn"); await kp.waitForFunction(() => /استجابة 200/.test(document.getElementById("buildInfo").textContent));
    await kp.click('[data-section="products"]');
    await kp.locator(".pcard", { hasText: "سيارة سباق" }).locator('[data-action="edit"]').click();
    await kp.waitForFunction(() => document.getElementById("f-features").value.includes("عجلات"));
    await kp.fill("#f-subtitle", "عنوان جديد"); await kp.click("#saveProductBtn");
    await kp.waitForFunction(() => document.getElementById("productModal").hidden);
    assert.equal(rt.get({ action: "product", id: ids.car }).data.subtitle, "عنوان جديد");
    delete rt.props.REQUIRE_ADMIN_TOKEN_LOGIN; delete rt.props.DEPLOY_HOOK;
    await k.ctx.close();
  });

  // ===== مسارات مكسورة وأخطاء Console في كل الصفحات =====
  await step("كل الصفحات: لا ملفات 404 ولا أخطاء Console", async () => {
    const C = await newCtx(); const p = await C.ctx.newPage();
    for (const u of ["/index.html", "/product.html?id=" + ids.car, "/thanks.html", "/admin.html", "/page.html?slug=x", "/page.html?slug=about", "/page.html?slug=contact"]) { await p.goto(url + u); await p.waitForTimeout(700); }
    const real = C.errors.filter(e => !/Failed to load resource.*(404|400)/.test(e) || true);
    assert.deepEqual(C.failedReq, [], "طلبات فاشلة: " + C.failedReq.join(", "));
    const consoleErr = C.errors.filter(e => !/status of 4\d\d \(\)/.test(e));
    assert.deepEqual(consoleErr, [], consoleErr.join("\n"));
  });
  await step("لا أخطاء JavaScript في جلسات المتجر والإدارة الرئيسية", async () => {
    assert.deepEqual(S.errors.filter(e => !/500/.test(e)), []);
    assert.deepEqual(AD.errors.filter(e => !/status of (401|403)/.test(e)), []);
  });

  await browser.close(); server.close();
  console.log("\n" + results.join("\n") + "\n\n" + (failed ? failed + " فشل" : "كل الاختبارات نجحت (" + results.length + ")"));
  process.exit(failed ? 1 : 0);
})().catch(e => { console.error(e); process.exit(2); });
