# إعداد Google Sheets و Apps Script

> `Code.gs` هنا كُتب من جديد لأن الملف الأصلي لم يكن داخل المشروع المرفوع. حافظتُ على نفس أسماء العمليات وأشكال الردود التي تستعملها الواجهة.
> **قبل استبدال الـ Web App المنشور حاليًا، انسخ الكود القديم احتياطيًا** وقارن أسماء أعمدة الأوراق (انظر «الترحيل» أدناه).

## الخطوات
1. افتح ملف Google Sheets الحالي ▸ Extensions ▸ Apps Script، والصق `Code.gs` (و`appsscript.json` من Project Settings ▸ Show manifest).
2. Project Settings ▸ **Script Properties** وأضف:
   | المفتاح | القيمة |
   |---|---|
   | `ADMIN_USERNAME` | اسم مستخدم المدير |
   | `ADMIN_PASSWORD` | كلمة المرور (أو `ADMIN_PASSWORD_HASH` = SHA-256 hex لـ كلمة المرور) |
   | `ADMIN_TOKEN` | سلسلة عشوائية ≥ 24 حرفًا (أو شغّل `generateAdminToken()` مرة واحدة) |
3. شغّل `setup()` مرة واحدة ووافق على الصلاحيات. تنشئ التبويبات الناقصة (Products, Categories, Articles, Pages, Settings, Orders)، وتضيف الأعمدة الناقصة **في آخر الورقة** فقط، وتثبّت مشغّل التعديل اليدوي.
4. Deploy ▸ New deployment ▸ Web app ▸ Execute as: **Me** ▸ Who has access: **Anyone**، ثم ضع رابط `/exec` في `site.config.json ▸ apiUrl` (إن تغيّر).

## الترحيل من النسخة القديمة
- الكود يقرأ الأعمدة **بأسمائها** (`id, name, price, oldPrice, image1..4, description, stock, status, createdAt` ...) ولا يلمس أي عمود آخر.
- إذا كانت أعمدتك القديمة بأسماء مختلفة، غيّر اسم العمود في الصف الأول ليطابق المخطط داخل `SCHEMA`، قبل تشغيل `setup()` (وإلا ستُضاف أعمدة جديدة فارغة وتحذّرك `setup()`).
- المنتجات القديمة التي لا يوجد لها `status` لن تظهر للزوار؛ اكتب `active` في العمود.

## كيف تتحدّث البيانات
كل كتابة من لوحة الإدارة، وكل تعديل يدوي في Products / Categories / Settings / Pages / Articles، ترفع `DATA_VERSION`. الموقع يرسل نسخته المحفوظة؛ إن لم تتغير يردّ الخادم بـ `notModified` (بضع بايتات)، وإلا يرسل الكتالوج الجديد.

## إعدادات من الورقة (تبويب Settings)
`promoText, whatsapp, facebook, instagram, tiktok, phone, lowStockThreshold` تظهر في الموقع فورًا بدون نشر. `decrementStockOnOrder=true` ينقص المخزون عند كل طلب (الافتراضي false).

## الأمان
- لا أسرار في الواجهة ولا في `site.config.json`.
- عمليات الإدارة POST فقط بجلسة موقّعة (HMAC) تنتهي بعد 6 ساعات، وقفل مؤقت بعد 8 محاولات دخول فاشلة.
- سعر الطلب يُؤخذ من الورقة لا من المتصفح، والمخزون يُتحقق منه، وأعمدة النص تُحفظ كنص لمنع حقن المعادلات.
- حدود Apps Script: لا يمكنه ضبط CORS أو رموز HTTP، ولا يوجد Rate limit على الطلبات العامة. إن احتجت حماية أقوى فضع Cloudflare Worker أمامه.

## أعمدة كل تبويب
| التبويب | الأعمدة (بهذا الترتيب عند الإنشاء) |
|---|---|
| Products | id, name, category, price, oldPrice, image1, image2, image3, image4, description, stock, status, featured, sortOrder, createdAt, updatedAt, subtitle, features |
| Categories | id, name, slug, order, status, image |
| Pages | slug, title, content, status, order, updatedAt |
| Articles | id, title, slug, excerpt, content, image, status, publishedAt, updatedAt |
| Settings | key, value, description |
| Orders | id, date, productId, productName, customerName, phone, city, address, quantity, price, total, status |

`status`: المنتجات/التصنيفات/الصفحات `active` أو `inactive`، الطلبات `new, confirmed, shipped, delivered, cancelled`. `features`: ميزة في كل سطر.

## واتساب والصفحات الأساسية
- صفحتا `about` و`contact` تُزرعان في تبويب Pages (عدّل نصهما من الشيت).
- ضع رقمك في Settings ▸ `whatsapp` بصيغة دولية بلا + (مثل 2126XXXXXXXX). الفارغ = تختفي أزرار واتساب.

## النشر على Cloudflare (اختياري)
أضف `DEPLOY_HOOK` (رابط Deploy Hook) و`BUILD_GAP_SECONDS` (الافتراضي 90) في Script Properties، ثم شغّل `installTrigger()` ثم `testBuild()`. تُجمَّع التغييرات المتتالية في بناء واحد، وتظهر بطاقة الحالة في لوحة الإدارة.

## حماية الدخول
اسم المستخدم + كلمة المرور من Script Properties، والجلسة موقّعة بـ `ADMIN_TOKEN`. لعامل ثانٍ أضف `REQUIRE_ADMIN_TOKEN_LOGIN` = `true` فتظهر خانة «رمز الإدارة» ولا يدخل أحد دونه.
