# taja market

متجر ثابت (HTML/CSS/ES modules بلا Build) يقرأ كل بياناته من Google Sheets عبر Apps Script.

```
index.html product.html thanks.html page.html admin.html   الصفحات (الروابط كما هي)
site.config.json     الإعدادات المركزية (apiUrl، الكاش، المزامنة، العرض...)
css/tokens.css       الهوية البصرية (ألوان، خطوط، مسافات) من مكان واحد
css/                 base · store · product · admin · ads-sim · wa-sim
js/config.js api.js cache.js sync.js utils.js card.js ui.js
js/pages/  js/admin/
apps-script/         Code.gs + README.md (إعداد الشيت والأمان)
tests/               اختبارات Code.gs (محاكي) واختبارات المتصفح
```

## تشغيل محلي
أي خادم ثابت، مثل `npx serve .` أو Live Server (الوحدات لا تعمل من `file://`).

## الاختبارات
```
node --test tests/backend.test.js     # Code.gs داخل محاكي Apps Script
node tests/e2e.js                     # Chromium (Playwright) ضد الموقع الحقيقي + Code.gs عبر المحاكي
```
الاختبارات تنشئ بياناتها داخلها فقط ولا تضيف أي بيانات للموقع.
# tajatoysmarket
