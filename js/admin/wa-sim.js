/* taja market — admin/wa-sim.js: محاكي ربحية إعلانات واتساب (تقدير حسابي من أرقامك، وليس نتيجة مضمونة) */
import { config } from "../config.js";

const $ = id => document.getElementById(id);
const num = id => { const v = parseFloat($(id).value); return isFinite(v) ? v : NaN; };
const fmt = (x, d) => (x || 0).toLocaleString("en-US", { maximumFractionDigits: d == null ? 0 : d });
const money = x => fmt(x, 2).replace(/\.00$/, "") + " " + config.currency;

function calc() {
  const msg = $("wa-msg"); msg.hidden = true;
  const v = { price: num("wa-price"), cost: num("wa-cost"), ship: num("wa-shipping"), budget: num("wa-budget"), messages: num("wa-messages"), conf: num("wa-confirm"), deliv: num("wa-deliver") };
  const bad = Object.keys(v).some(k => !isFinite(v[k]) || v[k] < 0);
  if (bad) return fail("يرجى ملء كل الحقول بأرقام صحيحة (لا تقل عن صفر).");
  if (v.messages < 1) return fail("عدد الرسائل يجب أن يكون 1 على الأقل.");
  if (v.conf > 100 || v.deliv > 100) return fail("نسبة التأكيد والتوصيل لا تتجاوز 100%.");
  const perMsg = v.budget / v.messages, confirmed = v.messages * v.conf / 100, unconfirmed = v.messages - confirmed;
  const delivered = confirmed * v.deliv / 100, undelivered = confirmed - delivered;
  const unit = v.price - v.cost - v.ship, profit = delivered * unit - v.budget;
  const roi = v.budget > 0 ? profit / v.budget * 100 : 0;
  const status = profit > 0 ? ["رابح", "good"] : profit === 0 ? ["تعادل", "mid"] : ["خاسر", "bad"];
  $("wa-row").innerHTML = [fmt(v.messages), money(perMsg), fmt(confirmed, 1), fmt(unconfirmed, 1), fmt(delivered, 1), fmt(undelivered, 1),
    '<b class="' + status[1] + '">' + money(profit) + "</b>", fmt(roi, 1) + "%", '<span class="wa-status ' + status[1] + '">' + status[0] + "</span>"].map(x => "<td>" + x + "</td>").join("");
  const notes = [];
  if (unit <= 0) notes.push("هامش الربح للقطعة الواحدة صفر أو سالب (" + money(unit) + "): السعر لا يغطي التكلفة والتوصيل.");
  else {
    notes.push("ربح القطعة المسلّمة: " + money(unit) + ".");
    const need = v.budget / unit;
    notes.push("للتعادل تحتاج حوالي " + fmt(need, 1) + " طلبًا مسلّمًا، والمتوقع الآن " + fmt(delivered, 1) + ".");
  }
  $("wa-notes").innerHTML = notes.map(n => "<p>" + n + "</p>").join(""); $("wa-notes").hidden = false;
  $("wa-results").hidden = false;
}
function fail(t) { const m = $("wa-msg"); m.textContent = t; m.hidden = false; $("wa-results").hidden = true; }

if ($("waCalcBtn")) {
  $("waCalcBtn").addEventListener("click", calc);
  document.querySelectorAll(".wa-sim input").forEach(i => i.addEventListener("keydown", e => { if (e.key === "Enter") calc(); }));
}
