/* taja market — pages/thanks.js */
import { $, formatMoney } from "../utils.js";
import { initStoreUi } from "../ui.js";
initStoreUi();
let o = null;
try { o = JSON.parse(sessionStorage.getItem("taja_last_order")); } catch (e) {}
if (o) {
  $("tId").textContent = o.id ? "#" + o.id : "";
  $("rId").hidden = !o.id;
  $("tProduct").textContent = o.product || "";
  $("tQty").textContent = o.quantity;
  $("tTotal").textContent = formatMoney(o.total);
  $("tsum").hidden = false;
}
