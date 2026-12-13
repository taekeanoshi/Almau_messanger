"use strict";
// Продажи: билеты на события клубов и тарифы для клубов. Путь: карточка → /checkout/<id> → /order/<номер>.
// Сервер — bot/shop.py. Ссылку на заказ (номер + токен) храним в браузере, чтобы заказ открывался без входа.

const money = v => `${Number(v).toLocaleString("ru-RU").replace(/\s/g, " ")} ₸`;
let shopClubs = null;
async function clubIndex() {
  if (!shopClubs) {
    try { shopClubs = Object.fromEntries((await (await fetch("/data/clubs.json")).json()).map(c => [c.id, c])); }
    catch { shopClubs = {}; }
  }
  return shopClubs;
}
const savedOrders = {
  all() { try { return JSON.parse(store.get("pople_orders") || "{}"); } catch { return {}; } },
  token(number) { return this.all()[number] || ""; },
  save(number, token) { const all = this.all(); all[number] = token; store.set("pople_orders", JSON.stringify(all)); },
};

// ---------- карточка-билет ----------
function ticketCard(t, clubs) {
  const e = t.event || {}, club = clubs[e.club] || {};
  const soldOut = t.left <= 0;
  const left = soldOut ? "Мест нет" : t.left <= 5 ? `Осталось ${t.left} ${plural(t.left, "место", "места", "мест")}` : `Свободно ${t.left} из ${e.capacity}`;
  return `<article class="tk">
    <div class="tk-main">
      <div class="tk-club">${club.logo ? `<img src="/${esc(club.logo)}" alt="" width="32" height="32" loading="lazy">` : ""}<span>${esc(club.name || "Клуб")}</span></div>
      <h2 class="tk-title">${esc(e.title || t.title)}</h2>
      <p class="tk-meta">${ic("calendar")}<span>${esc(fmtStart(e.start || ""))}</span></p>
      ${e.meeting_point ? `<p class="tk-meta">${ic("pin")}<span>${esc(e.meeting_point)}</span></p>` : ""}
      <p class="tk-left ${t.left <= 5 ? "hot" : ""}">${left}</p>
    </div>
    <div class="tk-stub">
      <b class="tk-price">${money(t.price_kzt)}</b>
      ${soldOut ? `<span class="btn ghost disabled">Распродано</span>`
        : `<a class="btn" href="/checkout/${t.id}" data-goal="click_buy">Купить</a>`}
    </div>
  </article>`;
}
function plural(n, one, few, many) {
  const m10 = n % 10, m100 = n % 100;
  return m10 === 1 && m100 !== 11 ? one : m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14) ? few : many;
}

// Тексты про оплату. В index.html стоит вариант «Kaspi включён» (запасной для первого показа);
// если сервер отдал payment.kaspi = null, меняем их на честные: только оплата на месте или по счёту.
// Формулировки подобраны так, чтобы строк не становилось больше; если их стало меньше, блок держит прежнюю
// высоту (min-height) до смены ширины окна — вёрстка под ним не прыгает.
const PAY_NO_KASPI = {
  "hero-lede": "на месте, при входе на событие",
  "hero-fact": "<b>На месте</b><span>оплата при входе</span>",
  "faq-home": "На месте при входе на событие: наличными или Kaspi QR. Назовите номер заказа — он есть на странице заказа. Организатор отметит оплату, и заказ получит статус «оплачен».",
  "faq-pay": "На месте при входе на событие: наличными или Kaspi QR. Назовите номер заказа — он есть на странице заказа. Организатор отметит оплату, заказ получит статус «оплачен», вам придёт письмо. Тариф для клуба оплачивается по счёту: позвоним в течение дня и выставим его.",
  "faq-refund": "",
  "plan-pay": "По счёту: позвоним вам в течение дня и выставим счёт.",
};
function applyPaymentTexts(payment) {
  const noKaspi = !payment || !payment.kaspi;
  document.querySelectorAll("[data-pay]").forEach(el => {
    if (el.payDefault === undefined) el.payDefault = el.innerHTML;
    const html = noKaspi && el.dataset.pay in PAY_NO_KASPI ? PAY_NO_KASPI[el.dataset.pay] : el.payDefault;
    if (el.innerHTML === html) return;
    const box = el.closest("p, ul"), before = box.getBoundingClientRect().height;   // 0, если страница сейчас скрыта
    el.innerHTML = html;
    if (before && box.getBoundingClientRect().height < before) { box.style.minHeight = before + "px"; box.dataset.payHold = ""; }
  });
}
let payHoldWidth = window.innerWidth;
function releasePaymentHolds() {
  if (window.innerWidth === payHoldWidth) return;   // адресная строка на телефоне меняет только высоту
  payHoldWidth = window.innerWidth;
  document.querySelectorAll("[data-pay-hold]").forEach(box => { box.style.minHeight = ""; delete box.dataset.payHold; });
}
let catalogCache = null;
async function loadCatalog(force = false) {
  if (!catalogCache || force) {
    catalogCache = await api("/api/shop/catalog", {auth: false});
    applyPaymentTexts(catalogCache.payment);
  }
  return catalogCache;
}
// Страницы со статичным текстом про оплату (/pricing, /faq): каталог берём из кеша, запрос — только если его ещё не было.
const syncPaymentTexts = () => { loadCatalog().catch(() => {}); };

// ---------- главная: билет в первом экране и ближайшие события ----------
async function renderHomeTickets() {
  const box = $("home-tickets"), hero = $("hero-ticket");
  if (!box) return;
  try {
    const [{tickets}, clubs] = await Promise.all([loadCatalog(true), clubIndex()]);
    const open = tickets.filter(t => t.left > 0);
    box.innerHTML = open.length ? open.slice(0, 3).map(t => ticketCard(t, clubs)).join("")
      : `<div class="empty">Платных событий на ближайшие недели нет. Загляните в <a href="/events">афишу</a>.</div>`;
    const first = open[0];
    const cta = $("hero-cta");
    if (first && cta) cta.querySelector("span").textContent = `Купить билет от ${money(Math.min(...open.map(t => t.price_kzt)))}`;
    if (hero) hero.innerHTML = first ? `<h2 class="hero-note">${ic("clock")} Ближайшее событие</h2>${ticketCard(first, clubs)}
      <p class="hero-note muted">Нажмите «Купить», затем укажите имя, телефон и способ оплаты.</p>` : "";
  } catch (err) {
    box.innerHTML = `<div class="empty">${esc(explain(err, "Не получилось загрузить билеты."))}</div>`;
    if (hero) hero.innerHTML = "";
  }
}

// ---------- /tickets ----------
let ticketsFilter = "all";
async function renderTickets() {
  const box = $("tickets-list");
  try {
    const [{tickets}, clubs] = await Promise.all([loadCatalog(true), clubIndex()]);
    const ids = [...new Set(tickets.map(t => t.event?.club).filter(Boolean))];
    $("tickets-filter").innerHTML = ids.length > 1 ? [`<button type="button" data-tf="all" class="${ticketsFilter === "all" ? "on" : ""}">Все</button>`,
      ...ids.map(id => `<button type="button" data-tf="${esc(id)}" class="${ticketsFilter === id ? "on" : ""}">${esc(clubs[id]?.name || id)}</button>`)].join("") : "";
    $("tickets-filter").hidden = ids.length <= 1;   // пустой фильтр не держит место на странице
    const list = tickets.filter(t => ticketsFilter === "all" || t.event?.club === ticketsFilter);
    box.innerHTML = list.length ? list.map(t => ticketCard(t, clubs)).join("")
      : `<div class="empty">Сейчас нет событий с продажей билетов. Бесплатные встречи — в <a href="/events">афише</a>.</div>`;
  } catch (err) {
    box.innerHTML = `<div class="empty">${esc(explain(err, "Не получилось загрузить билеты."))}</div>`;
  }
}

// ---------- /checkout/<id> ----------
let checkoutProduct = null, checkoutPayment = null;
function showFieldErrors(form, errors = {}) {
  form.querySelectorAll("[data-err]").forEach(el => { el.textContent = errors[el.dataset.err] || ""; });
  form.querySelectorAll("input, textarea").forEach(el => el.toggleAttribute("aria-invalid", !!errors[el.name]));
  const first = Object.keys(errors)[0];
  if (first) form.querySelector(`[name="${first}"]`)?.focus();
}
function checkoutTotal() {
  if (!checkoutProduct) return 0;
  const qty = checkoutProduct.kind === "plan" ? 1 : Math.max(1, Math.min(10, Number($("checkout-form").elements.qty.value) || 1));
  return checkoutProduct.price_kzt * qty;
}
function renderCheckoutSummary() {
  const p = checkoutProduct, e = p.event;
  const qty = p.kind === "plan" ? 1 : Math.max(1, Number($("checkout-form").elements.qty.value) || 1);
  $("checkout-summary").innerHTML = `<div class="card summary">
    <p class="kicker">${p.kind === "plan" ? "Тариф для клуба" : "Билет"}</p>
    <h2>${esc(e ? e.title : p.title)}</h2>
    ${e ? `<p class="tk-meta">${ic("calendar")}<span>${esc(fmtStart(e.start))}</span></p><p class="tk-meta">${ic("pin")}<span>${esc(e.meeting_point)}</span></p>` : `<p class="muted small">${esc(p.description)}</p>`}
    <div class="sum-row"><span>${money(p.price_kzt)} × ${qty}</span><b>${money(checkoutTotal())}</b></div>
    <p class="muted small">${p.kind === "plan" ? "Тариф действует 30 дней с даты оплаты." : "Билет придёт на почту. На входе назовите номер заказа."}</p>
  </div>`;
  $("checkout-submit").textContent = `Оформить заказ на ${money(checkoutTotal())}`;
}
async function enterCheckout() {
  const form = $("checkout-form");
  showFieldErrors(form);
  $("checkout-status").textContent = "";
  $("checkout-summary").innerHTML = `<div class="empty loading">Загрузка…</div>`;
  if (catalogCache) $("pay-kaspi-option").hidden = !catalogCache.payment.kaspi;   // способ, которого нет, не мелькает до ответа сервера
  try {
    const data = await api(`/api/shop/products/${encodeURIComponent(routeArgs[0] || "")}`, {auth: false});
    checkoutProduct = data.product; checkoutPayment = data.payment;
    applyPaymentTexts(checkoutPayment);
  } catch {
    $("checkout-summary").innerHTML = `<div class="empty">Такого товара нет или продажа закончилась. <a href="/tickets">Все билеты</a></div>`;
    $("checkout-submit").disabled = true;
    return;
  }
  const isPlan = checkoutProduct.kind === "plan";
  $("checkout-submit").disabled = !checkoutProduct.active || (!isPlan && checkoutProduct.left <= 0);
  $("checkout-qty-row").hidden = isPlan;
  form.elements.qty.max = String(Math.min(10, checkoutProduct.left ?? 10));
  form.querySelector(".link-back, a.link-back");
  document.querySelector("#p-checkout .link-back").href = isPlan ? "/pricing" : "/tickets";
  $("pay-kaspi-option").hidden = !checkoutPayment.kaspi;
  $("pay-onsite-title").textContent = isPlan ? "Оплата по счёту" : "Оплата на месте";
  $("pay-onsite-hint").textContent = isPlan ? "Позвоним в течение дня и выставим счёт" : "Наличными или Kaspi QR при входе на событие";
  const preferred = checkoutPayment.kaspi ? "kaspi" : "onsite";
  form.querySelector(`[name="payment_method"][value="${preferred}"]`).checked = true;
  if (chatUser) {
    if (!form.elements.name.value) form.elements.name.value = fullName(chatUser);
    if (!form.elements.phone.value) form.elements.phone.value = chatUser.phone || "";
    if (!form.elements.email.value) form.elements.email.value = chatUser.email || "";
  }
  renderCheckoutSummary();
  goal("checkout_start");
}
async function submitCheckout(e) {
  e.preventDefault();
  const form = e.target, btn = $("checkout-submit"), status = $("checkout-status");
  const data = Object.fromEntries(new FormData(form).entries());
  const errors = {};
  if ((data.name || "").trim().length < 2) errors.name = "укажите имя";
  if ((data.phone || "").replace(/\D/g, "").length < 10) errors.phone = "телефон в формате +7 700 123 45 67";
  if (data.email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(data.email)) errors.email = "проверьте почту";
  if (!data.payment_method) errors.payment_method = "выберите способ оплаты";
  if (!form.elements.consent.checked) errors.consent = "нужно согласие с офертой и обработкой данных";
  showFieldErrors(form, errors);
  if (Object.keys(errors).length) return;
  btn.disabled = true;
  status.textContent = "Оформляем заказ…";
  try {
    const body = {...data, product_id: checkoutProduct.id, qty: Number(data.qty || 1), consent: true, src: trafficSource()};
    const res = await request("/api/shop/orders", {method: "POST", body, raw: true});
    const json = await res.json().catch(() => ({}));
    if (!res.ok) {
      showFieldErrors(form, json.errors || {});
      status.textContent = json.errors ? "Проверьте поля, отмеченные выше." : "Не получилось оформить заказ. Попробуйте ещё раз.";
      return;
    }
    savedOrders.save(json.number, json.token);
    goal("form_submit");
    form.reset();
    status.textContent = "";
    navigate(`/order/${json.number}?t=${encodeURIComponent(json.token)}`);
  } catch (err) {
    status.textContent = explain(err, "Не получилось оформить заказ. Попробуйте ещё раз.");
  } finally {
    btn.disabled = false;
  }
}

// ---------- /order/<номер> ----------
const STEPS = [["new", "Принят"], ["paid", "Оплачен"], ["done", "Выполнен"]];
function orderToken(number) {
  const t = new URLSearchParams(location.search).get("t");
  if (t) { savedOrders.save(number, t); return t; }
  return savedOrders.token(number);
}
function orderView(o, token) {
  const item = o.items[0] || {}, e = item.event;
  const stepIdx = STEPS.findIndex(s => s[0] === o.status);
  const timeline = o.status === "cancelled"
    ? `<p class="pill bad">Заказ отменён</p>`
    : `<ol class="steps-line">${STEPS.map(([k, label], i) => `<li class="${i <= stepIdx ? "on" : ""}">${i < stepIdx || o.status === "done" ? ic("check") : `<i>${i + 1}</i>`}<span>${label}</span></li>`).join("")}</ol>`;
  const kaspi = o.payment.kaspi;
  let pay = "";
  if (o.status === "new" && o.payment_method === "kaspi" && kaspi) {
    pay = `<div class="card pay-box">
      <h2>Оплата переводом на Kaspi</h2>
      <dl class="pay-dl">
        <dt>Сумма</dt><dd><b>${money(o.total_kzt)}</b></dd>
        ${kaspi.phone ? `<dt>Номер получателя</dt><dd><b>${esc(kaspi.phone)}</b></dd>` : ""}
        ${kaspi.receiver ? `<dt>Получатель</dt><dd>${esc(kaspi.receiver)}</dd>` : ""}
        <dt>Комментарий к переводу</dt><dd><b>${esc(o.number)}</b></dd>
      </dl>
      <div class="actions">
        ${kaspi.pay_url ? `<a class="btn" href="${esc(kaspi.pay_url)}" target="_blank" rel="noopener" data-goal="payment_start">${ic("wallet")} Оплатить в Kaspi</a>` : ""}
        ${o.client_paid ? `<span class="pill ok">${ic("check")} Вы отметили оплату — ждём подтверждения</span>`
          : `<button type="button" class="btn ${kaspi.pay_url ? "ghost" : ""}" data-order-act="paid" data-goal="payment_start">Я оплатил(а)</button>`}
      </div></div>`;
  } else if (o.status === "new") {
    pay = `<div class="card pay-box"><h2>${item.kind === "plan" ? "Оплата по счёту" : "Оплата на месте"}</h2>
      <p class="muted">${item.kind === "plan" ? "Позвоним в течение дня по номеру " + esc(o.phone) + " и выставим счёт." : `Оплатите ${money(o.total_kzt)} при входе: назовите номер заказа ${esc(o.number)}.`}</p></div>`;
  }
  const ticket = o.status !== "cancelled" && e ? `<div class="tk tk-issued">
      <div class="tk-main"><p class="kicker">Билет · ${esc(o.number)}</p><h2 class="tk-title">${esc(e.title)}</h2>
        <p class="tk-meta">${ic("calendar")}<span>${esc(fmtStart(e.start))}</span></p>
        <p class="tk-meta">${ic("pin")}<span>${esc(e.meeting_point)}</span></p>
        <p class="tk-meta">${ic("user")}<span>${esc(o.name)} · ${item.qty} ${plural(item.qty, "место", "места", "мест")}</span></p></div>
      <div class="tk-stub"><b class="tk-price">${money(o.total_kzt)}</b><span class="small muted">${o.status === "new" ? "ждёт оплаты" : "оплачен"}</span></div>
    </div>` : "";
  const survey = (o.status === "paid" || o.status === "done")
    ? (o.feedback ? `<div class="card"><h2>Спасибо за оценку</h2><p class="stars-static" role="img" aria-label="Оценка ${o.feedback.rating} из 5">${stars(o.feedback.rating)}</p>${o.feedback.message ? `<p class="muted">${esc(o.feedback.message)}</p>` : ""}</div>`
      : `<form class="card form" id="survey-form"><h2>Оцените покупку</h2><p class="muted small">10 секунд: оценка от 1 до 5 и пара слов, если хотите.</p>
          <div class="stars" role="radiogroup" aria-label="Оценка">${[5, 4, 3, 2, 1].map(n => `<input type="radio" name="rating" value="${n}" id="star-${n}" aria-label="${n} из 5"><label for="star-${n}" title="${n}">${ic("star-full")}</label>`).join("")}</div>
          <small class="field-error" data-err="rating"></small>
          <label>Комментарий<textarea name="message" maxlength="1000" placeholder="Что понравилось, что улучшить"></textarea></label>
          <button class="btn" type="submit">Отправить оценку</button></form>`)
    : "";
  const isPlan = o.items.length > 0 && o.items.every(i => i.kind === "plan");
  return `<a class="link-back" href="${isPlan ? "/pricing" : "/tickets"}">${ic("arrow-left")} ${isPlan ? "Тарифы" : "Билеты"}</a>
    <h1>Заказ ${esc(o.number)}</h1>
    <div class="order-link">
      <p class="muted">${o.email ? `Ссылку на заказ отправили на ${esc(o.email)}. Сохраните её, чтобы вернуться к заказу.` : "Сохраните ссылку на эту страницу: по ней заказ открывается без входа."}</p>
      <button type="button" class="btn ghost sm" data-order-copy>${ic("link")}<span aria-live="polite">Скопировать ссылку на заказ</span></button>
    </div>
    ${timeline}
    <div class="order-grid">
      <div class="stack">${pay}${ticket}${survey}</div>
      <aside class="card summary">
        <h2>Состав заказа</h2>
        ${o.items.map(i => `<div class="sum-row"><span>${esc(i.title)} × ${i.qty}</span><b>${money(i.price_kzt * i.qty)}</b></div>`).join("")}
        <div class="sum-row total"><span>Итого</span><b>${money(o.total_kzt)}</b></div>
        <p class="small muted">Статус: ${esc(o.status_name)} · ${o.payment_method === "kaspi" ? "перевод на Kaspi" : item.kind === "plan" ? "по счёту" : "оплата на месте"}</p>
        ${o.status === "new" ? `<button type="button" class="linkbtn" data-order-act="cancel">Отменить заказ</button>` : ""}
        <p class="small muted">Вопрос по заказу — <a href="/contacts">напишите нам</a>, укажите номер ${esc(o.number)}.</p>
      </aside>
    </div>`;
}
let currentOrder = null;
// Ссылка на заказ с токеном: открывается без входа на любом устройстве. Обычно это и есть адрес страницы,
// но если заказ открыт по сохранённому в браузере токену, в адресе его нет — собираем ссылку заново.
function orderLink() {
  if (!currentOrder) return location.href;
  return `${location.origin}/order/${encodeURIComponent(currentOrder.number)}?t=${encodeURIComponent(currentOrder.token)}`;
}
async function copyText(text) {
  try { await navigator.clipboard.writeText(text); return true; } catch {}
  const ta = document.createElement("textarea");   // запасной путь: старые браузеры и страницы без HTTPS
  const active = document.activeElement;
  ta.value = text; ta.setAttribute("readonly", ""); ta.className = "copy-buffer";
  document.body.append(ta);
  ta.focus({preventScroll: true}); ta.select();
  let ok = false;
  try { ok = document.execCommand("copy"); } catch {}
  ta.remove();
  active?.focus?.({preventScroll: true});
  return ok;
}
async function copyOrderLink(btn) {
  const label = btn.querySelector("span");
  if (!await copyText(orderLink())) { toast("Не получилось скопировать. Скопируйте адрес из строки браузера.", "error"); return; }
  btn.style.minWidth = btn.offsetWidth + "px";   // подпись короче — кнопка не должна сжиматься
  btn.querySelector("use").setAttribute("href", "#i-check");
  label.textContent = "Ссылка скопирована";
  clearTimeout(btn.copyTimer);
  btn.copyTimer = setTimeout(() => {
    label.textContent = "Скопировать ссылку на заказ";
    btn.querySelector("use").setAttribute("href", "#i-link");
  }, 2200);
}
async function enterOrder() {
  const box = $("order-box"), number = routeArgs[0] || "";
  const token = orderToken(number);
  box.innerHTML = `<div class="empty">Загрузка…</div>`;
  if (!token) { box.innerHTML = `<div class="empty">Откройте заказ по ссылке из письма. <a href="/tickets">К билетам</a></div>`; return; }
  try {
    const {order} = await api(`/api/shop/orders/${encodeURIComponent(number)}?t=${encodeURIComponent(token)}`, {auth: false});
    currentOrder = {number, token};
    box.innerHTML = orderView(order, token);
    applyPaymentTexts(order.payment);
    if (order.status === "paid" || order.status === "done") goal("payment_success");
  } catch (err) {
    box.innerHTML = `<div class="empty">${esc(explain(err, "Не получилось загрузить заказ.", {404: "Заказ не найден. Проверьте ссылку из письма."}))}</div>`;
  }
}
async function orderAction(act) {
  if (!currentOrder) return;
  if (act === "cancel" && !await askConfirm("Заказ будет отменён, места освободятся.", {title: "Отменить заказ?", ok: "Отменить", danger: true})) return;
  try {
    const {order} = await api(`/api/shop/orders/${encodeURIComponent(currentOrder.number)}/${act}`, {method: "POST", body: {t: currentOrder.token}, auth: false});
    $("order-box").innerHTML = orderView(order, currentOrder.token);
    toast(act === "paid" ? "Спасибо! Сверим перевод и подтвердим заказ." : "Заказ отменён.", "ok");
  } catch (err) {
    toast(explain(err, "Не получилось. Обновите страницу и попробуйте ещё раз."), "error");
  }
}
async function submitSurvey(form) {
  const data = Object.fromEntries(new FormData(form).entries());
  if (!data.rating) { showFieldErrors(form, {rating: "поставьте оценку от 1 до 5"}); return; }
  try {
    await api("/api/shop/feedback", {method: "POST", auth: false,
      body: {order: currentOrder.number, t: currentOrder.token, rating: Number(data.rating), message: data.message || ""}});
    toast("Спасибо за оценку!", "ok");
    enterOrder();
  } catch (err) { toast(explain(err, "Не получилось отправить оценку."), "error"); }
}

// ---------- /contacts ----------
const CONTACT_KINDS = {
  whatsapp: ["whatsapp", "WhatsApp", v => `https://wa.me/${v.replace(/\D/g, "")}`],
  telegram: ["telegram", "Telegram", v => `https://t.me/${v.replace(/^@/, "")}`],
  instagram: ["instagram", "Instagram", v => `https://instagram.com/${v.replace(/^@/, "")}`],
  email: ["mail", "Почта", v => `mailto:${v}`],
  phone: ["phone", "Телефон", v => `tel:${v.replace(/[^\d+]/g, "")}`],
};
async function renderContacts() {
  const list = $("contact-list");
  try {
    const data = await (await fetch("/data/contacts.json", {cache: "no-cache"})).json();
    const items = Object.entries(CONTACT_KINDS).filter(([k]) => data[k]).map(([k, [icon, label, href]]) =>
      `<li><a href="${esc(href(data[k]))}" target="_blank" rel="noopener">${ic(icon)} ${label}: ${esc(data[k])}</a></li>`);
    list.innerHTML = items.join("") || `<li class="muted small">Пишите через форму — ответим в течение дня.</li>`;
  } catch { list.innerHTML = `<li class="muted small">Пишите через форму — ответим в течение дня.</li>`; }
}
async function submitContact(e) {
  e.preventDefault();
  const form = e.target, status = $("contact-status"), btn = form.querySelector("button[type=submit]");
  const data = Object.fromEntries(new FormData(form).entries());
  const errors = {};
  if ((data.name || "").trim().length < 2) errors.name = "укажите имя";
  if ((data.contact || "").trim().length < 5) errors.contact = "телефон, почта или ник в Telegram";
  if ((data.message || "").trim().length < 5) errors.message = "напишите пару слов";
  if (!form.elements.consent.checked) errors.consent = "нужно согласие на обработку данных";
  showFieldErrors(form, errors);
  if (Object.keys(errors).length) return;
  btn.disabled = true; status.textContent = "Отправляем…";
  try {
    const res = await request("/api/shop/feedback", {method: "POST", body: {...data, consent: true}, raw: true, auth: false});
    const json = await res.json().catch(() => ({}));
    if (!res.ok) { showFieldErrors(form, json.errors || {}); status.textContent = "Проверьте поля, отмеченные выше."; return; }
    form.reset(); status.textContent = "Спасибо! Сообщение получено, ответим в течение дня."; goal("form_submit");
  } catch (err) { status.textContent = explain(err, "Не получилось отправить. Попробуйте ещё раз."); }
  finally { btn.disabled = false; }
}

// ---------- /feedback: отзыв студента о платформе ----------
// Форму очищаем только после ответа сервера: при ошибке набранный текст остаётся в полях.
async function submitFeedback(e) {
  e.preventDefault();
  const form = e.target, status = $("feedback-status"), btn = form.querySelector("button[type=submit]");
  const data = Object.fromEntries(new FormData(form).entries());
  if (!data.rating) {
    showFieldErrors(form, {rating: "поставьте оценку от 1 до 5"});
    status.textContent = "Осталось поставить оценку.";
    return;
  }
  showFieldErrors(form, {});
  btn.disabled = true; status.textContent = "Отправляем…";
  try {
    const res = await request("/api/shop/feedback", {method: "POST", raw: true, auth: false,
      body: {kind: "student", liked: data.liked || "", blockers: data.blockers || "", rating: Number(data.rating),
             name: data.name || "", website: data.website || ""}});
    const json = await res.json().catch(() => ({}));
    if (res.status === 400 && json.errors) { showFieldErrors(form, json.errors); status.textContent = "Проверьте поля, отмеченные выше."; return; }
    if (!res.ok) throw new ApiError(res.status, "");
    form.reset(); status.textContent = "";
    showFeedbackDone(true);
    goal("feedback_submit");
  } catch (err) { status.textContent = explain(err, "Не получилось отправить. Попробуйте ещё раз."); }
  finally { btn.disabled = false; }
}
function showFeedbackDone(done) {
  $("feedback-form").hidden = $("feedback-intro").hidden = done;
  $("feedback-done").hidden = !done;
  if (done) { window.scrollTo(0, 0); $("feedback-done").focus({preventScroll: true}); }
  else $("feedback-form").elements.liked.focus();
}

function initShop() {
  definePage("tickets", {enter: renderTickets});
  definePage("pricing", {enter: syncPaymentTexts});   // карточки тарифов статичны в index.html (цены — bot/shop.py PLANS)
  definePage("checkout", {enter: enterCheckout});
  definePage("order", {enter: enterOrder});
  definePage("about");
  definePage("contacts", {enter: renderContacts});
  definePage("feedback");
  definePage("faq", {enter: syncPaymentTexts});
  definePage("offer");
  definePage("refund");
  definePage("notfound");
  $("checkout-form").addEventListener("submit", submitCheckout);
  $("checkout-form").addEventListener("input", e => { if (e.target.name === "qty" && checkoutProduct) renderCheckoutSummary(); });
  $("contact-form").addEventListener("submit", submitContact);
  $("feedback-form").addEventListener("submit", submitFeedback);
  $("feedback-form").addEventListener("change", e => {   // оценку поставили — ошибку про неё убираем сразу
    if (e.target.name !== "rating") return;
    e.currentTarget.querySelector('[data-err="rating"]').textContent = "";
    $("feedback-status").textContent = "";
  });
  window.addEventListener("resize", releasePaymentHolds);
  document.addEventListener("click", e => {
    const tf = e.target.closest("[data-tf]");
    if (tf) { ticketsFilter = tf.dataset.tf; renderTickets(); }
    const act = e.target.closest("[data-order-act]");
    if (act) orderAction(act.dataset.orderAct);
    const copy = e.target.closest("[data-order-copy]");
    if (copy) copyOrderLink(copy);
    if (e.target.closest("[data-feedback-again]")) showFeedbackDone(false);
  });
  document.addEventListener("submit", e => { if (e.target.id === "survey-form") { e.preventDefault(); submitSurvey(e.target); } });
}
