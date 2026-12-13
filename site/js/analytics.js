"use strict";
// Аналитика: Яндекс Метрика с целями. Номер счётчика — <meta name="ym-id" content="..."> в index.html.
// Пока номера нет, цели только пишутся в консоль разработчика — сайт работает так же.
// Цели: click_buy (клик «Купить»), checkout_start (открыта форма заказа), form_submit (заказ или
// сообщение отправлены), payment_start (переход к оплате / «Я оплатил»), payment_success (заказ оплачен).
const YM_ID = Number(document.querySelector('meta[name="ym-id"]')?.content || 0);
if (YM_ID) {
  window.ym = window.ym || function () { (window.ym.a = window.ym.a || []).push(arguments); };
  window.ym.l = Date.now();
  const tag = document.createElement("script");
  tag.async = true;
  tag.src = "https://mc.yandex.ru/metrika/tag.js?id=" + YM_ID;
  document.head.appendChild(tag);
  window.ym(YM_ID, "init", {webvisor: true, clickmap: true, trackLinks: true, accurateTrackBounce: true, referrer: document.referrer, url: location.href, defer: true});
}
const sentGoals = new Set();
function goal(name) {
  if (name === "payment_success" || name === "checkout_start") {   // не дублируем при повторном открытии страницы
    const key = name + location.pathname;
    if (sentGoals.has(key)) return;
    sentGoals.add(key);
  }
  if (YM_ID && window.ym) window.ym(YM_ID, "reachGoal", name);
  else console.debug("[goal]", name);
}
// Виртуальные просмотры страниц для одностраничного сайта
let ymLastPath = location.pathname;
addEventListener("popstate", () => { ymLastPath = location.pathname; });
document.addEventListener("click", e => {
  const el = e.target.closest("[data-goal]");
  if (el) goal(el.dataset.goal);
  setTimeout(() => {
    if (YM_ID && window.ym && location.pathname !== ymLastPath) { ymLastPath = location.pathname; window.ym(YM_ID, "hit", location.href); }
  }, 0);
});
