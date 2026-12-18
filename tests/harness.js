/* أدوات اختبار الواجهة: خادم ملفات ثابتة + اعتراض طلبات Apps Script وتوجيهها إلى Code.gs داخل المحاكي */
const http = require("http"), fs = require("fs"), path = require("path");
const { createRuntime } = require("./gas-emulator");
const ROOT = path.join(__dirname, "..");
const MIME = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".png": "image/png", ".jpg": "image/jpeg" };
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64");

function staticServer() {
  const server = http.createServer((req, res) => {
    let p = decodeURIComponent(req.url.split("?")[0]); if (p === "/") p = "/index.html";
    const f = path.join(ROOT, p);
    if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); return res.end("nf"); }
    res.writeHead(200, { "content-type": MIME[path.extname(f)] || "application/octet-stream" }); fs.createReadStream(f).pipe(res);
  });
  return new Promise(r => server.listen(0, () => r({ server, url: "http://localhost:" + server.address().port })));
}

/** يربط سياق المتصفح بالمحاكي. mode.fail = true يجعل الـ API يرد بخطأ 500 */
async function attachBackend(context, rt, mode) {
  const log = [];
  await context.route(/script\.google\.com\/macros/, async route => {
    const req = route.request(), u = new URL(req.url());
    if (mode.fail) return route.fulfill({ status: 500, contentType: "text/html", body: "<html>Error</html>" });
    if (mode.delay) await new Promise(r => setTimeout(r, mode.delay));
    const params = Object.fromEntries(u.searchParams);
    let out;
    if (req.method() === "POST") { const body = JSON.parse(req.postData()); log.push({ method: "POST", action: body.action }); out = rt.raw("POST", body); }
    else { log.push({ method: "GET", action: params.action, v: params.v, id: params.id, url: req.url() }); out = rt.raw("GET", params); }
    route.fulfill({ status: 200, contentType: "application/json", headers: { "access-control-allow-origin": "*" }, body: JSON.stringify(out) });
  });
  await context.route(/fonts\.(googleapis|gstatic)\.com/, r => r.fulfill({ status: 200, contentType: "text/css", body: "" }));
  await context.route(/\/\/wa\.me\//, r => r.fulfill({ status: 200, contentType: "text/html", body: "<title>wa</title>" }));
  await context.route(/lh3\.googleusercontent\.com/, r => r.fulfill({ status: 200, contentType: "image/png", body: PNG }));
  return log;
}

const ADMIN = { user: "boss", pass: "S3cret-pass!" };
function newBackend() {
  const rt = createRuntime({ props: { ADMIN_USERNAME: ADMIN.user, ADMIN_PASSWORD: ADMIN.pass, ADMIN_TOKEN: "t".repeat(48) } });
  rt.run("setup()");
  const token = rt.post({ action: "login", username: ADMIN.user, password: ADMIN.pass }).data.token;
  rt.admin = (action, extra) => rt.post(Object.assign({ action, token }, extra || {}));
  return rt;
}
module.exports = { staticServer, attachBackend, newBackend, ADMIN, PNG };
