"use strict";
// Клубная система: подписки, «Мои клубы» на главной, события клубов с записью,
// колокольчик уведомлений и кабинет организатора.

const EVENT_KIND_ICON = {hike: ic("mountain"), party: ic("calendar"), game: ic("dice"), lecture: ic("mic"), tickets: ic("ticket")};
const fmtAt = iso => fmtStart(iso);   // «24 октября, сб, 07:00»
const proTag = `<span class="pro-tag" title="Во время пилота открыто всем клубам">в тарифе «Клуб»</span>`;

// ---------- подписки ----------
let myFollowing = new Set();
function followBtn(clubId) {
  const on = myFollowing.has(clubId);
  return `<button type="button" class="btn sm ${on ? "ghost" : ""}" data-follow="${esc(clubId)}" data-on="${on ? 1 : 0}">${on ? ic("check") + " Вы подписаны" : ic("plus") + " Подписаться"}</button>`;
}
function paintFollowButtons() {
  document.querySelectorAll("[data-follow]").forEach(b => {
    const on = myFollowing.has(b.dataset.follow);
    b.dataset.on = on ? 1 : 0;
    b.classList.toggle("ghost", on);
    b.innerHTML = on ? ic("check") + " Вы подписаны" : ic("plus") + " Подписаться";
  });
}
async function loadFollowing() {
  if (!chatToken) { myFollowing = new Set(); paintFollowButtons(); return null; }
  try {
    const data = await api("/api/clubs/mine");
    myFollowing = new Set(data.following.map(c => c.id));
    paintFollowButtons();
    return data;
  } catch { return null; }
}
async function toggleFollow(btn) {
  if (!chatToken) { toast("Чтобы подписаться на клуб, сначала войдите."); navigate("/login"); return; }
  const follow = btn.dataset.on !== "1";
  try {
    const {following} = await api(`/api/clubs/${encodeURIComponent(btn.dataset.follow)}/follow`, {method: "POST", body: {follow}});
    myFollowing = new Set(following);
    paintFollowButtons();
    toast(follow ? "Подписка оформлена: события клуба появятся на главной." : "Вы отписались от клуба.", follow ? "ok" : "info");
  } catch (err) { fail(err, "Не получилось изменить подписку."); }
}

// ---------- «Мои клубы» на главной ----------
function myClubsCardHtml(data) {
  if (!data || !data.following.length) {
    return `<h3>Мои клубы<a href="/clubs">все клубы →</a></h3>${dashEmpty("Подпишись на клуб — его события будут появляться здесь.")}
      <a class="btn sm" href="/clubs" style="margin-top:12px">Выбрать клубы</a>`;
  }
  const lines = data.feed.slice(0, 5).map(e => {
    const state = e.my_status === "going" ? `<span class="pill ok">записан(а)</span>`
      : e.my_status === "waitlist" ? `<span class="pill warn">лист ожидания · №${e.waitlist_position || "?"}</span>`
      : e.spots_left > 0 ? `<a class="btn sm" href="/event/${esc(e.id)}">Записаться</a>`
      : `<span class="pill">мест нет</span>`;
    return dashLine(`<a href="/event/${esc(e.id)}" class="plain">${EVENT_KIND_ICON[e.kind] || ic("pin")} ${esc(e.title)}</a>`, `${esc(e.club_name)} · ${esc(fmtAt(e.start))}`, state);
  }).join("");
  return `<h3>Мои клубы<a href="/clubs">все клубы →</a></h3>
    <p class="muted small" style="margin:0 0 8px">${data.following.map(c => esc(c.name)).join(" · ")}</p>
    ${lines || dashEmpty("У твоих клубов пока нет ближайших событий.")}`;
}
async function loadMyClubsCard() {
  const box = $("dash-clubs");
  if (!box) return;
  box.innerHTML = myClubsCardHtml(await loadFollowing());
}

// ---------- события клубов с записью (страница «Ивенты») ----------
async function loadClubEvents() {
  const box = $("club-events");
  if (!box) return;
  try {
    const events = await api("/api/hikes", {auth: false});
    let mine = {};
    if (chatToken) { try { mine = Object.fromEntries((await api("/api/hikes/mine")).hikes.map(h => [h.id, h])); } catch {} }
    const names = Object.fromEntries(siteClubs.map(c => [c.id, c.name]));
    box.innerHTML = events.length
      ? events.map(e => hikeCard(e, mine[e.id], names[e.club] || "")).join("")
      : `<div class="empty">Событий с записью пока нет. Подпишись на клуб, чтобы узнать о новом первым.</div>`;
  } catch { box.innerHTML = `<div class="empty">Не получилось загрузить события клубов. Обновите страницу.</div>`; }
}

// ---------- страница одного события: #event/<id> — эту ссылку клуб публикует в соцсетях ----------
async function loadEventPage() {
  const box = $("event-box"), id = routeArgs[0];
  if (!id) { navigate("/events"); return; }
  box.innerHTML = `<div class="empty">Загрузка…</div>`;
  try {
    const event = await api(`/api/hikes/${encodeURIComponent(id)}`, {auth: false});
    let mine;
    if (chatToken) { try { mine = (await api("/api/hikes/mine")).hikes.find(h => h.id === id); } catch {} }
    if (!siteClubs.length) { try { siteClubs = await fetchJson("/data/clubs.json"); } catch {} }
    const club = siteClubs.find(c => c.id === event.club);
    const closed = event.status !== "open";
    if (currentPage === "event" && routeArgs[0] === id) setPageMeta("event", event.title);
    box.innerHTML = `
      ${club ? `<div class="event-club">${club.logo ? `<img src="${esc(club.logo)}" alt="">` : ""}<span>${esc(club.name)}</span>
        ${followBtn(club.id)}</div>` : ""}
      ${closed ? `<div class="banner">Это событие отменено организатором.</div>` : hikeCard(event, mine, "")}
      <div class="row" style="margin-top:14px">
        <button type="button" class="btn ghost sm" data-copy-link="${esc(location.origin + "/event/" + id)}">${ic("link")} Скопировать ссылку</button>
        <a class="btn ghost sm" href="/events">Все события</a>
      </div>`;
    if (chatToken) loadFollowing();
  } catch (err) {
    box.innerHTML = `<div class="empty">${esc(explain(err, "Событие не найдено.", {404: "Такого события нет — возможно, его удалили."}))}
      <br><a class="btn sm" href="/events" style="margin-top:12px">Смотреть все события</a></div>`;
  }
}

// ---------- ответ из письма: #rsvp/<токен>/yes|no — без входа ----------
async function loadRsvpPage() {
  const [token, answer] = routeArgs;
  const box = $("rsvp-box");
  if (!token || !["yes", "no"].includes(answer)) { box.innerHTML = `<div class="empty">Ссылка неполная.</div>`; return; }
  box.innerHTML = `<div class="empty">Сохраняем ответ…</div>`;
  try {
    const r = await api("/api/rsvp", {method: "POST", auth: false, body: {token, answer}});
    box.innerHTML = `<div class="card rsvp-card"><h2>${r.answer === "yes" ? (ic("check") + " Ждём вас!") : "Место освобождено"}</h2>
      <p>${esc(r.title)} · ${esc(r.when)}</p>
      <p class="muted">${r.answer === "yes" ? "Организатор видит, что вы подтвердили." : "Спасибо, что предупредили: место получит первый из листа ожидания."}</p>
      <a class="btn" href="/event/${esc(r.event_id)}">Открыть событие</a></div>`;
  } catch (err) {
    box.innerHTML = `<div class="empty">${esc(explain(err, "Не получилось сохранить ответ.", {404: "Ссылка уже не действует: возможно, вы уже ответили или запись отменена."}))}</div>`;
  }
}

async function copyText(text) {
  try { await navigator.clipboard.writeText(text); toast("Ссылка скопирована — вставьте её в Instagram или Telegram.", "ok"); }
  catch { prompt("Скопируйте ссылку:", text); }
}

// ---------- колокольчик ----------
let notifTimer = null, notifUnread = 0;
function paintBell() {
  const bell = $("nav-bell");
  bell.hidden = !chatToken;
  bell.innerHTML = `${ic("bell")}${notifUnread ? `<span class="count">${notifUnread}</span>` : ""}`;
  bell.setAttribute("aria-label", notifUnread ? `Уведомления: ${notifUnread} новых` : "Уведомления");
}
async function refreshNotifications(render = false) {
  if (!chatToken || document.hidden) return;
  try {
    const data = await api("/api/notifications");
    notifUnread = data.unread;
    paintBell();
    if (render) {
      $("notif-panel").innerHTML = `<div class="notif-head"><b>Уведомления</b></div>` + (data.items.length
        ? data.items.map(n => `<a class="notif ${n.unread ? "unread" : ""}" href="${esc(toPath(n.link || "/"))}">
            <span>${esc(n.text)}</span><small>${esc(fmtWhen(n.at))}</small></a>`).join("")
        : `<div class="empty" style="margin:10px">Пока тихо. Сюда придут подтверждения записи, напоминания и новости клубов.</div>`);
    }
  } catch {}
}
function closeNotifPanel() { $("notif-panel").classList.remove("open"); }
async function toggleNotifPanel() {
  const panel = $("notif-panel");
  if (panel.classList.contains("open")) { closeNotifPanel(); return; }
  closeNavDrawer();
  panel.classList.add("open");
  await refreshNotifications(true);
  if (notifUnread) {
    try { await api("/api/notifications/read", {method: "POST"}); notifUnread = 0; paintBell(); } catch {}
  }
}
function syncNotifPolling() {
  clearInterval(notifTimer);
  notifUnread = 0;
  paintBell();
  closeNotifPanel();
  if (chatToken) { refreshNotifications(); notifTimer = setInterval(refreshNotifications, 60000); }
}

// ---------- кабинет организатора ----------
let cabinet = null, cabinetOpenEvent = null, cabinetEditing = null;
const cabinetQuery = () => (hasRole("admin") && cabinet?.club ? `?club=${encodeURIComponent(cabinet.club.id)}` : "");

function cabinetEventRow(e, past) {
  const fill = `${e.going} из ${e.capacity}${e.waitlist ? ` · в ожидании ${e.waitlist}` : ""}`;
  const turnout = past ? (e.turnout != null ? `<span class="pill ok">явка ${e.turnout}%</span>` : `<span class="pill">явка не отмечена</span>`) : "";
  return `<div class="cab-event" data-id="${esc(e.id)}">
    <div class="grow"><b>${EVENT_KIND_ICON[e.kind] || ic("pin")} ${esc(e.title)}</b>
      <small>${esc(fmtAt(e.start))}${hasPlace(e.meeting_point) ? " · " + esc(e.meeting_point) : ""}</small>
      <div class="bar" aria-hidden="true"><i style="width:${Math.min(100, Math.round(e.going * 100 / e.capacity))}%"></i></div>
      <small>Записались: ${fill}${!past && e.confirmed ? ` · подтвердили: ${e.confirmed}` : ""} ${turnout}</small></div>
    <div class="row cab-actions">
      <button type="button" class="btn sm" data-cab-signups="${esc(e.id)}">${ic("users")} Список</button>
      ${past ? "" : `<button type="button" class="btn sm ghost" data-copy-link="${esc(e.link)}">${ic("link")} Ссылка для соцсетей</button>`}
      ${past ? "" : `<button type="button" class="btn sm ghost" data-cab-edit="${esc(e.id)}">Изменить</button>`}
      <button type="button" class="btn sm ghost" data-cab-dup="${esc(e.id)}">Повторить через неделю</button>
      ${past ? "" : `<button type="button" class="btn sm ghost" data-cab-cancel="${esc(e.id)}">Отменить</button>`}
    </div></div>`;
}

function cabinetFormHtml(e) {
  const kinds = Object.entries(cabinet.kinds).map(([v, l]) => `<option value="${v}" ${e?.kind === v ? "selected" : ""}>${EVENT_KIND_ICON[v] || ""} ${esc(l)}</option>`).join("");
  return `<form class="cab-form" id="cab-form">
    <h3>${e ? "Изменить событие" : "Новое событие"}</h3>
    <div class="cab-grid">
      <label>Тип<select name="kind">${kinds}</select></label>
      <label>Название<input name="title" required maxlength="120" value="${esc(e?.title || "")}" placeholder="Например: Поход выходного дня"></label>
      <label>Дата и время<input name="start_at" type="datetime-local" required value="${esc(e?.start || "")}"></label>
      <label>Сколько мест<input name="capacity" type="number" min="1" max="1000" required value="${e?.capacity || 20}"></label>
      <label>Место сбора<input name="meeting_point" maxlength="300" value="${esc(e?.meeting_point || "")}" placeholder="У главного входа AlmaU"></label>
      <label>Цена<input name="price" maxlength="60" value="${esc(e?.price || "Бесплатно")}"></label>
    </div>
    <label>Описание<textarea name="route" maxlength="600" placeholder="Что будет и что взять с собой">${esc(e?.route || "")}</textarea></label>
    <div class="row"><button class="btn" type="submit">${e ? "Сохранить" : "Создать событие"}</button>
      <button type="button" class="btn ghost" id="cab-form-cancel">Отмена</button></div>
    ${e ? `<p class="muted small" style="margin:8px 0 0">Если изменить время или место, все записанные получат уведомление.</p>`
        : `<p class="muted small" style="margin:8px 0 0">Подписчики клуба получат уведомление о новом событии.</p>`}
  </form>`;
}

function renderCabinet() {
  const c = cabinet;
  $("cab-title").textContent = `Кабинет клуба · ${c.club.name}`;
  $("cab-stats").innerHTML = [
    ["Подписчики", c.followers], ["Ближайших событий", c.upcoming.length],
    ["Записей на ближайшие", c.signups_upcoming], ["Средняя явка", c.avg_turnout != null ? c.avg_turnout + "%" : "—"],
  ].map(([label, value]) => `<div class="card stat"><b>${value}</b><span>${label}</span></div>`).join("");
  $("cab-form-box").innerHTML = cabinetEditing !== null ? cabinetFormHtml(cabinetEditing || null) : "";
  $("cab-upcoming").innerHTML = c.upcoming.length ? c.upcoming.map(e => cabinetEventRow(e, false)).join("")
    : `<div class="empty">Ближайших событий нет. Нажмите «${ic("plus")} Новое событие» — запись откроется сразу.</div>`;
  $("cab-past").innerHTML = c.past.length ? c.past.map(e => cabinetEventRow(e, true)).join("")
    : `<div class="empty">Прошедших событий пока нет.</div>`;
}

async function loadCabinetLeads() {
  const box = $("cab-leads");
  try {
    const {leads, statuses, has_forms} = await api("/api/organizer/leads" + cabinetQuery());
    $("cab-leads-sect").hidden = !has_forms;
    if (!has_forms) return;
    const fresh = leads.filter(l => l.status === "new").length;
    $("cab-leads-title").innerHTML = `Заявки клуба${fresh ? ` <span class="count">${fresh}</span>` : ""}`;
    box.innerHTML = leads.length ? leads.map(l => `<div class="roster-row"><span class="grow"><b>${esc(l.name)}</b>
        <small>${esc(l.contact)} · ${esc(fmtWhen(l.at))}</small><small>${esc(l.message)}</small></span>
        <select data-lead-status="${l.id}" aria-label="Статус заявки">${Object.entries(statuses).map(([v, label]) =>
          `<option value="${v}" ${l.status === v ? "selected" : ""}>${esc(label)}</option>`).join("")}</select></div>`).join("")
      : `<div class="empty">Заявок пока нет. Они приходят из формы на странице клуба.</div>`;
  } catch { $("cab-leads-sect").hidden = true; }
}

// Заказы на билеты событий клуба: кто купил, сколько, как платит. Неоплаченные можно отметить оплаченными.
const CAB_ORDER_PILL = {new: "warn", paid: "acc", done: "ok", cancelled: "bad"};
function cabinetOrderRow(o) {
  const waiting = o.status === "new";
  return `<div class="roster-row" data-order="${esc(o.number)}"><span class="grow">
      <b>${esc(o.name)}</b> <span class="pill ${CAB_ORDER_PILL[o.status] || ""}">${esc(o.status_name)}</span>
      ${waiting && o.client_paid ? `<span class="pill ok">покупатель отметил перевод</span>` : ""}
      <small>Заказ ${esc(o.number)} · <span class="tel">${esc(o.phone)}</span></small>
      <small>${esc(o.title)}${o.event ? " · " + esc(fmtAt(o.event.start)) : ""}</small>
      <small>${o.qty} ${plural(o.qty, "билет", "билета", "билетов")} · ${money(o.total_kzt)} · оплата ${o.payment_method === "kaspi" ? "переводом на Kaspi" : "на месте"} · заказ от ${esc(fmtWhen(o.created_at))}</small></span>
    ${o.can_mark_paid ? `<button type="button" class="btn sm" data-cab-order-paid="${esc(o.number)}">${ic("check")} Отметить оплату</button>`
      : waiting && o.payment_method === "kaspi" ? `<small class="cab-order-note">Перевод на Kaspi сверяет администратор Pople</small>` : ""}</div>`;
}
async function loadCabinetOrders() {
  const box = $("cab-orders"), csvBtn = document.querySelector("[data-cab-orders-csv]");
  try {
    const {orders, demo_limited: demoLimited} = await api("/api/organizer/orders" + cabinetQuery());
    const waiting = orders.filter(o => o.status === "new").length;
    $("cab-orders-title").innerHTML = `Заказы на билеты${waiting ? ` <span class="count" title="Ждут оплаты">${waiting}</span>` : ""}`;
    csvBtn.hidden = !orders.length;
    box.innerHTML = orders.length ? `${demoLimited ? `<p class="muted small cab-demo-note">Это демо-кабинет с общим паролем: телефоны покупателей скрыты, а оплату отмечает администратор Pople. В кабинете настоящего организатора телефоны видны целиком и есть кнопка «Отметить оплату».</p>` : ""}<div class="card">${orders.map(cabinetOrderRow).join("")}</div>`
      : `<div class="empty">Заказов пока нет. Они появятся здесь, когда кто-то купит билет на платное событие клуба.</div>`;
  } catch (err) {
    csvBtn.hidden = true;
    box.innerHTML = `<div class="empty">${esc(explain(err, "Не получилось загрузить заказы. Обновите страницу."))}</div>`;
  }
}
async function cabinetOrderPaid(btn) {
  const number = btn.dataset.cabOrderPaid;
  if (!confirm(`Отметить заказ ${number} оплаченным? Покупателю придёт письмо с подтверждением.`)) return;
  btn.disabled = true;
  try {
    await api(`/api/organizer/orders/${encodeURIComponent(number)}/paid${cabinetQuery()}`, {method: "POST"});
    toast(`Заказ ${number}: оплата отмечена.`, "ok");
  } catch (err) {
    fail(err, "Не получилось отметить оплату.", {404: "Такого заказа у клуба нет.", 409: "Заказ уже оплачен или отменён — список обновлён."});
  }
  loadCabinetOrders();
}

async function loadCabinet() {
  try {
    cabinet = await api("/api/organizer/overview" + cabinetQuery());
    renderCabinet();
    let note = $("cab-demo-ro");
    if (cabinet.demo_readonly && !note) {
      note = Object.assign(document.createElement("p"), {id: "cab-demo-ro", className: "muted small cab-demo-note"});
      note.textContent = "Демо-вход с общим паролем: кабинет только для просмотра, телефоны участников скрыты. Настоящий организатор создаёт и меняет события, пишет участникам и отмечает явку.";
      $("cab-stats").before(note);
    }
    if (note) note.hidden = !cabinet.demo_readonly;
    loadCabinetOrders();
    loadCabinetLeads();
    if (cabinetOpenEvent) loadCabinetSignups(cabinetOpenEvent);
  } catch (err) {
    $("cab-upcoming").innerHTML = `<div class="empty">${esc(explain(err, "Не получилось открыть кабинет."))}</div>`;
  }
}

async function loadCabinetSignups(eventId) {
  cabinetOpenEvent = eventId;
  const box = $("cab-signups");
  try {
    const {event, signups} = await api(`/api/organizer/events/${encodeURIComponent(eventId)}/signups${cabinetQuery()}`);
    const going = signups.filter(s => s.status === "going"), waiting = signups.filter(s => s.status === "waitlist");
    const SRC = {ig: "Instagram", tg: "Telegram", share: "по ссылке", web: "сайт", "сайт": "сайт", demo: "пример"};
    const row = s => `<div class="roster-row"><span class="grow"><b>${esc(s.name)}</b><small>${esc(s.phone)} · ${esc(SRC[s.src] || s.src)}${s.confirmed ? " · " + ic("check") + " подтвердил(а)" : ""}${s.checked_in ? " · спуск отмечен" : ""}</small></span>
      ${s.status === "going"
        ? `<label class="att"><input type="checkbox" data-cab-att="${s.user_id}" ${s.attended ? "checked" : ""}> пришёл</label>`
        : `<span class="pill warn">ожидание · №${s.waitlist_position}</span>`}</div>`;
    box.innerHTML = `<div class="card">
      <h3>${esc(event.title)} · ${esc(fmtAt(event.start))}<a href="/cabinet" id="cab-signups-close">закрыть ${ic("x")}</a></h3>
      <p class="muted small" style="margin:0 0 10px">Идут: ${event.going} из ${event.capacity} · лист ожидания: ${event.waitlist} · подтвердили: ${event.confirmed} · пришли: <b id="cab-attended">${event.attended}</b></p>
      <p class="muted small" style="margin:0 0 10px">Откуда пришли: ${Object.entries(event.sources).map(([k, v]) => `${esc(SRC[k] || k)} — ${v}`).join(", ") || "—"}</p>
      <div class="row" style="margin-bottom:12px">
        <button type="button" class="btn sm ghost" data-cab-csv="${esc(event.id)}">${ic("download")} Скачать список (CSV)</button>${proTag}
      </div>
      ${going.length ? `<p class="small muted" style="margin:0 0 6px">Отмечайте пришедших на входе — явка посчитается сама. ${proTag}</p>` + going.map(row).join("") : `<div class="empty">Пока никто не записался.</div>`}
      ${waiting.length ? `<h4 style="margin:16px 0 6px">Лист ожидания</h4>` + waiting.map(row).join("") : ""}
      <form class="mini-form" id="cab-msg-form" style="margin-top:16px">
        <input name="text" maxlength="300" required placeholder="Сообщение всем записанным, например: выходим на час раньше">
        <button class="btn sm" type="submit">Отправить</button>${proTag}
      </form></div>`;
    box.scrollIntoView({behavior: "smooth", block: "nearest"});
  } catch (err) { box.innerHTML = `<div class="empty">${esc(explain(err, "Не получилось загрузить список."))}</div>`; }
}

async function cabinetSubmit(form) {
  const body = Object.fromEntries(new FormData(form).entries());
  body.capacity = Number(body.capacity);
  const editing = cabinetEditing && cabinetEditing.id;
  const btn = form.querySelector("button[type=submit]");
  btn.disabled = true;
  try {
    await api(`/api/organizer/events${editing ? "/" + encodeURIComponent(editing) : ""}${cabinetQuery()}`, {method: "POST", body});
    toast(editing ? "Событие обновлено." : "Событие создано — запись открыта.", "ok");
    cabinetEditing = null;
    loadCabinet();
  } catch (err) {
    fail(err, "Не получилось сохранить событие. Проверьте дату и число мест.");
    btn.disabled = false;
  }
}

async function cabinetClick(e) {
  const t = e.target;
  if (t.closest("#cab-new")) { cabinetEditing = false; renderCabinet(); $("cab-form").scrollIntoView({behavior: "smooth", block: "center"}); return; }
  if (t.closest("#cab-form-cancel")) { cabinetEditing = null; renderCabinet(); return; }
  if (t.closest("#cab-signups-close")) { e.preventDefault(); cabinetOpenEvent = null; $("cab-signups").innerHTML = ""; return; }
  const q = cabinetQuery();
  let b;
  if ((b = t.closest("[data-cab-signups]"))) return loadCabinetSignups(b.dataset.cabSignups);
  if ((b = t.closest("[data-cab-edit]"))) {
    cabinetEditing = cabinet.upcoming.find(x => x.id === b.dataset.cabEdit) || false;
    renderCabinet(); $("cab-form").scrollIntoView({behavior: "smooth", block: "center"}); return;
  }
  if ((b = t.closest("[data-cab-dup]"))) {
    try {
      const {event} = await api(`/api/organizer/events/${encodeURIComponent(b.dataset.cabDup)}/duplicate${q}`, {method: "POST", body: {days: 7}});
      toast(`Создана копия на ${fmtAt(event.start)}.`, "ok"); loadCabinet();
    } catch (err) { fail(err, "Не получилось повторить событие."); }
    return;
  }
  if ((b = t.closest("[data-cab-cancel]"))) {
    if (!confirm("Отменить событие? Все записанные получат уведомление.")) return;
    try {
      const {notified} = await api(`/api/organizer/events/${encodeURIComponent(b.dataset.cabCancel)}/cancel${q}`, {method: "POST"});
      toast(`Событие отменено. Уведомлений отправлено: ${notified}.`);
      if (cabinetOpenEvent === b.dataset.cabCancel) { cabinetOpenEvent = null; $("cab-signups").innerHTML = ""; }
      loadCabinet();
    } catch (err) { fail(err, "Не получилось отменить событие."); }
    return;
  }
  if ((b = t.closest("[data-cab-order-paid]"))) return cabinetOrderPaid(b);
  if (t.closest("[data-cab-orders-csv]")) {
    return downloadFile("/api/organizer/orders?format=csv" + (q ? "&" + q.slice(1) : ""), `zakazy-${cabinet?.club?.id || "kluba"}.csv`);
  }
  if ((b = t.closest("[data-cab-leads-csv]"))) {
    try {
      const blob = await apiBlob("/api/organizer/leads?format=csv" + (q ? "&" + q.slice(1) : ""));
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob); a.download = "zayavki.csv";
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    } catch (err) { fail(err, "Не получилось скачать заявки."); }
    return;
  }
  if ((b = t.closest("[data-cab-csv]"))) {
    try {
      const blob = await apiBlob(`/api/organizer/events/${encodeURIComponent(b.dataset.cabCsv)}/signups?format=csv${q ? "&" + q.slice(1) : ""}`);
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob); a.download = `spisok-${b.dataset.cabCsv}.csv`;
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    } catch (err) { fail(err, "Не получилось скачать список."); }
  }
}

function initClubs() {
  definePage("cabinet", {auth: true, roles: ["organizer", "admin"], enter() { cabinetEditing = null; loadCabinet(); }});
  definePage("event", {enter: loadEventPage});
  definePage("rsvp", {enter: loadRsvpPage});
  $("nav-bell").addEventListener("click", e => { e.stopPropagation(); toggleNotifPanel(); });
  document.addEventListener("click", e => {
    const follow = e.target.closest("[data-follow]");
    if (follow) { toggleFollow(follow); return; }
    const copy = e.target.closest("[data-copy-link]");
    if (copy) { copyText(copy.dataset.copyLink); return; }
    if (e.target.closest(".notif")) closeNotifPanel();
    else if (!e.target.closest("#notif-panel") && !e.target.closest("#nav-bell")) closeNotifPanel();
    if (e.target.closest("#p-cabinet")) cabinetClick(e);
  });
  document.addEventListener("submit", async e => {
    if (e.target.id === "cab-form") { e.preventDefault(); cabinetSubmit(e.target); }
    if (e.target.id === "cab-msg-form") {
      e.preventDefault();
      const text = e.target.text.value.trim();
      try {
        const {sent} = await api(`/api/organizer/events/${encodeURIComponent(cabinetOpenEvent)}/message${cabinetQuery()}`, {method: "POST", body: {text}});
        toast(`Отправлено: ${sent}. Сообщение придёт участникам в колокольчик.`, "ok");
        e.target.reset();
      } catch (err) { fail(err, "Не получилось отправить сообщение."); }
    }
  });
  document.addEventListener("change", async e => {
    const lead = e.target.closest("[data-lead-status]");
    if (lead) {
      try {
        await api(`/api/organizer/leads/${lead.dataset.leadStatus}${cabinetQuery()}`, {method: "POST", body: {status: lead.value}});
        toast("Статус заявки сохранён.", "ok");
        loadCabinetLeads();
      } catch (err) { fail(err, "Не получилось сохранить статус."); }
      return;
    }
    const box = e.target.closest("[data-cab-att]");
    if (!box) return;
    try {
      const {event} = await api(`/api/organizer/events/${encodeURIComponent(cabinetOpenEvent)}/attendance${cabinetQuery()}`,
        {method: "POST", body: {user_id: Number(box.dataset.cabAtt), present: box.checked}});
      $("cab-attended").textContent = event.attended;
    } catch (err) { box.checked = !box.checked; fail(err, "Не получилось отметить."); }
  });
  document.addEventListener("visibilitychange", () => { if (!document.hidden) refreshNotifications(); });
  sessionListeners.push(syncNotifPolling);
  sessionListeners.push(() => { loadFollowing(); });
}
