/* taja market — card.js: بطاقة المنتج (HTML) */
import { config } from "./config.js";
import { esc, formatMoney, imgUrl, discountPercent, cardSummary, isImgUrl } from "./utils.js";

export function productCardHtml(p, index, lowStock) {
  const href = "product.html?id=" + encodeURIComponent(p.id);
  const hasImg = isImgUrl(p.image1), off = discountPercent(p);
  const stock = Number(p.stock) || 0, out = stock <= 0, low = lowStock != null ? lowStock : config.products.lowStock;
  const first = index < 2;
  const desc = cardSummary(p);
  return '<article class="card' + (out ? " out" : "") + '">' +
    '<a class="card-img' + (hasImg ? "" : " no-img") + '" href="' + href + '" tabindex="-1" aria-hidden="true">' +
      (hasImg ? '<img src="' + esc(imgUrl(p.image1, 400)) + '" alt="' + esc(p.name) + '" width="400" height="400"' + (first ? ' fetchpriority="high"' : ' loading="lazy"') + ' decoding="async">' : "") +
      (off && !out ? '<span class="badge">-' + off + "%</span>" : "") +
      (!out && stock <= low ? '<span class="badge low">باقي ' + stock + "</span>" : "") +
      (p.featured && !out && !(off) ? '<span class="badge feat">مميّز</span>' : "") +
    "</a>" +
    '<div class="card-body"><div class="card-top">' +
      '<h3 class="card-name"><a href="' + href + '">' + esc(p.name) + "</a></h3>" +
      '<div class="card-price"><b>' + formatMoney(p.price) + "</b>" + (off ? "<s>" + formatMoney(p.oldPrice) + "</s>" : "") + "</div></div>" +
      (desc ? '<p class="card-desc">' + esc(desc) + "</p>" : "") +
      (off ? '<div class="card-save">وفّر ' + formatMoney(Number(p.oldPrice) - Number(p.price)) + "</div>" : "") +
      '<a class="btn card-btn" href="' + href + '">' + (out ? "عرض المنتج" : "اطلب الآن") + "</a>" +
    "</div></article>";
}

export function skeletonCards(n) {
  return new Array(n + 1).join('<div class="card skel" aria-hidden="true"><div class="card-img"></div><div class="card-body"><i></i><i style="width:60%"></i></div></div>');
}

/** صورة معطوبة ← أيقونة بديلة (بدون إظهار صورة مكسورة) */
export function bindBrokenImages(container) {
  container.addEventListener("error", e => {
    if (e.target.tagName === "IMG" && e.target.parentElement.classList.contains("card-img")) { e.target.parentElement.classList.add("no-img"); e.target.remove(); }
  }, true);
}
