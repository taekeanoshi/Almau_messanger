"use strict";
// Ядро сайта: адрес API, сессия, запросы, уведомления, маршрутизация и меню.
// Остальные файлы в js/ — отдельные разделы, они регистрируют свои страницы через definePage().

// Адрес бэкенда (bot/api_server.py) задаётся в index.html: <meta name="pople-api" content="...">.
// При смене домена API нужно поправить и его, и connect-src в vercel.json.
const API = (document.querySelector('meta[name="pople-api"]')?.content || "").replace(/\/$/, "");

const $ = id => document.getElementById(id);
// Иконка из собственного набора (спрайт в index.html): ic("ticket") → <svg>.
const ic = (name, cls = "") => `<svg class="ic ${cls}" aria-hidden="true"><use href="#i-${name}"/></svg>`;
// Оценка звёздами: закрашенные и контурные иконки из спрайта (rating — целое 0..5)
const stars = rating => ic("star-full").repeat(rating) + ic("star").repeat(5 - rating);
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({"&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"}[c]));
// Место события показываем, только когда оно указано: пустое поле и старая пометка «Уточняется…» не выводятся.
const hasPlace = place => !!String(place || "").trim() && !/уточняется/i.test(place);
const store = {
  get(key) { try { return localStorage.getItem(key); } catch { return null; } },
  set(key, value) { try { localStorage.setItem(key, value); } catch {} },
  del(key) { try { localStorage.removeItem(key); } catch {} },
};

const MONTHS = ["января", "февраля", "марта", "апреля", "мая", "июня", "июля", "августа", "сентября", "октября", "ноября", "декабря"];
const WEEKDAYS = ["вс", "пн", "вт", "ср", "чт", "пт", "сб"];
const WEEKDAY_NAMES = ["Пн", "Вт", "Ср", "Чт", "Пт", "Сб", "Вс"];
const WEEKDAY_FULL = ["Понедельник", "Вторник", "Среда", "Четверг", "Пятница", "Суббота", "Воскресенье"];
const ROLE_NAMES = {student: "Студент", teacher: "Преподаватель", registrar: "Отдел расписания", organizer: "Организатор клуба", admin: "Администратор"};

// «2 курс» для цифр, как есть — для «Магистратура» и т.п.
const courseLabel = c => !c ? "" : /^\d+$/.test(c) ? `${c} курс` : c;
// «Был(а) в сети»: last_seen_at в ISO UTC → «в сети» / «5 мин назад» / «3 ч назад» / «2 дн. назад».
function seenLabel(iso) {
  if (!iso) return "";
  const min = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60000));
  if (min < 5) return "в сети";
  if (min < 60) return `был(а) ${min} мин назад`;
  if (min < 24 * 60) return `был(а) ${Math.round(min / 60)} ч назад`;
  return `был(а) ${Math.round(min / 1440)} дн. назад`;
}
const seenBadge = iso => {
  const label = seenLabel(iso);
  return label ? `<span class="seen ${label === "в сети" ? "on" : ""}">${label}</span>` : "";
};

// Специальности по курсам из учебного плана (расписания AlmaU) — для регистрации и профиля.
let specialtiesCache = null;
async function loadSpecialties() {
  if (!specialtiesCache) specialtiesCache = api("/api/academics/specialties", {auth: false}).catch(() => { specialtiesCache = null; return {courses: {}}; });
  return specialtiesCache;
}
async function fillSpecialtySelect(form, current) {
  const course = form.querySelector("[data-course-select]")?.value || "";
  const select = form.querySelector("[data-specialty-select]");
  if (!select) return;
  const keep = current !== undefined ? current : select.value;
  if (!course) { select.innerHTML = `<option value="">Сначала выбери курс</option>`; syncSpecialtyOther(form); return; }
  const {courses = {}, with_schedule = {}} = await loadSpecialties();
  const names = courses[course] || [];
  const withPlan = new Set(with_schedule[course] || []);
  const extra = keep && !names.includes(keep) ? [keep] : [];
  select.innerHTML = `<option value="">Специальность (необязательно)</option>` + [...extra, ...names].map(n =>
    `<option value="${esc(n)}" ${n === keep ? "selected" : ""}>${esc(n)}${withPlan.has(n) || extra.includes(n) ? "" : " (расписание позже)"}</option>`).join("")
    + `<option value="${SPECIALTY_OTHER}">${ic("edit")} Моей нет в списке — напишу сам(а)</option>`;
  syncSpecialtyOther(form);
}
// «Моей нет в списке» — показываем поле, где специальность можно написать своими словами.
const SPECIALTY_OTHER = "__other";
function specialtyOtherInput(form) {
  let input = form.querySelector("[data-specialty-other]");
  if (!input) {
    const select = form.querySelector("[data-specialty-select]");
    input = document.createElement("input");
    Object.assign(input, {name: "specialty_other", placeholder: "Напиши свою специальность", maxLength: 80, hidden: true});
    input.setAttribute("data-specialty-other", "");
    input.setAttribute("aria-label", "Своя специальность");
    (select.closest(".cols") || select).after(input);
  }
  return input;
}
function syncSpecialtyOther(form) {
  const select = form.querySelector("[data-specialty-select]");
  if (!select) return;
  const input = specialtyOtherInput(form), on = select.value === SPECIALTY_OTHER;
  input.hidden = !on; input.required = on;
  if (!on) input.value = "";
}
// Перед отправкой формы: «своя» специальность подставляется вместо пункта «Моей нет в списке».
function takeSpecialty(data) {
  if (data.specialty === SPECIALTY_OTHER) data.specialty = String(data.specialty_other || "").trim();
  delete data.specialty_other;
  return data;
}
function bindSpecialtySelect(form) {
  form.querySelector("[data-course-select]")?.addEventListener("change", () => fillSpecialtySelect(form, ""));
  form.querySelector("[data-specialty-select]")?.addEventListener("change", () => {
    syncSpecialtyOther(form);
    if (!specialtyOtherInput(form).hidden) specialtyOtherInput(form).focus();
  });
}

const fullName = u => `${u.first_name || ""} ${u.last_name || ""}`.trim();
const initials = u => ((u.first_name || "?")[0] + (u.last_name || "")[0]).toUpperCase();

// Время сообщения: «14:05» для сегодняшних, «9 ноя, 14:05» для остальных.
function fmtWhen(iso) {
  if (!iso) return "";
  const d = new Date(iso);
  if (isNaN(d)) return "";
  const time = d.toLocaleTimeString("ru-RU", {hour: "2-digit", minute: "2-digit"});
  return d.toDateString() === new Date().toDateString() ? time : `${d.getDate()} ${MONTHS[d.getMonth()].slice(0, 3)}, ${time}`;
}
// «2026-11-20» → «20 ноября»
function fmtDate(isoDate) {
  const [y, m, d] = String(isoDate || "").slice(0, 10).split("-").map(Number);
  return y && m && d ? `${d} ${MONTHS[m - 1]}` : String(isoDate || "");
}
function fmtDuration(seconds) {
  const s = Math.max(0, Math.round(seconds || 0));
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = s % 60;
  return h ? `${h}:${String(m).padStart(2, "0")}:${String(sec).padStart(2, "0")}` : `${m}:${String(sec).padStart(2, "0")}`;
}

// ---------- уведомления и диалоги ----------
function toast(message, kind = "info", ms = 4500) {
  const el = document.createElement("div");
  el.className = `toast ${kind}`;
  el.setAttribute("role", kind === "error" ? "alert" : "status");
  el.textContent = message;
  $("toasts").appendChild(el);
  setTimeout(() => el.remove(), ms);
}

// Модальное окно с произвольным содержимым. closed — промис с returnValue: "ok" или "" (отмена/Esc).
function openModal(html, {wide = false} = {}) {
  const dialog = document.createElement("dialog");
  dialog.className = "modal" + (wide ? " wide" : "");
  dialog.innerHTML = html;
  document.body.appendChild(dialog);
  dialog.addEventListener("click", e => {
    const btn = e.target.closest("[data-close]");
    if (btn) dialog.close(btn.dataset.close);
  });
  dialog.showModal();
  const closed = new Promise(resolve => dialog.addEventListener("close", () => {
    resolve(dialog.returnValue);
    dialog.remove();
  }));
  return {dialog, closed};
}

async function askConfirm(message, {title = "Подтвердите", ok = "Да", danger = false} = {}) {
  const {closed} = openModal(`<h3>${esc(title)}</h3><p>${esc(message)}</p>
    <div class="actions"><button type="button" class="btn ghost" data-close="">Отмена</button>
    <button type="button" class="btn ${danger ? "danger" : ""}" data-close="ok">${esc(ok)}</button></div>`);
  return (await closed) === "ok";
}

// Окно с одним полем ввода (причина жалобы, пароль для удаления аккаунта). null — отмена.
async function askText(title, {message = "", placeholder = "", ok = "Отправить", type = "text", danger = false, required = false} = {}) {
  const field = type === "textarea"
    ? `<textarea class="input" name="value" maxlength="300" placeholder="${esc(placeholder)}" style="min-height:90px"></textarea>`
    : `<input class="input" name="value" type="${type}" placeholder="${esc(placeholder)}" autocomplete="off">`;
  const {dialog, closed} = openModal(`<form method="dialog"><h3>${esc(title)}</h3>${message ? `<p>${esc(message)}</p>` : ""}
    ${field}
    <div class="actions" style="margin-top:16px"><button type="button" class="btn ghost" data-close="">Отмена</button>
    <button type="submit" class="btn ${danger ? "danger" : ""}" value="ok">${esc(ok)}</button></div></form>`);
  const input = dialog.querySelector("[name=value]");
  input.required = required;
  input.focus();
  let text = "";
  dialog.querySelector("form").addEventListener("submit", () => { text = input.value.trim(); });
  return (await closed) === "ok" ? text : null;
}

// ---------- запросы к API ----------
class ApiError extends Error {
  constructor(status, reason) { super(reason || String(status)); this.status = status; this.reason = reason || ""; }
}

let chatToken = null, chatUser = null;

async function request(path, {method = "GET", body, auth = true, raw = false} = {}) {
  const headers = {};
  if (body !== undefined) headers["Content-Type"] = "application/json";
  if (auth && chatToken) headers.Authorization = `Bearer ${chatToken}`;
  let r;
  try {
    r = await fetch(API + path, {method, headers, body: body !== undefined ? JSON.stringify(body) : undefined});
  } catch {
    throw new ApiError(0, "network");
  }
  if (r.ok || raw) return r;   // raw: вызывающий сам разбирает ответ с ошибками полей
  // aiohttp отдаёт причину текстом вида «403: banned» — по ней различаем похожие ошибки
  const reason = (await r.text().catch(() => "")).replace(/^\d+:\s*/, "").trim();
  if (r.status === 401 && auth && chatToken) sessionExpired();
  throw new ApiError(r.status, reason);
}

// JSON-запрос: api("/api/...", {method: "POST", body: {...}}) → разобранный ответ или ApiError.
async function api(path, opts) {
  return (await request(path, opts)).json();
}
async function apiBlob(path) {
  return (await request(path)).blob();
}

// Понятный человеку текст ошибки. specific — свои сообщения по коду ответа: {403: "…", 409: "…"}.
function explain(err, fallback = "Не получилось. Попробуйте ещё раз.", specific = {}) {
  if (!(err instanceof ApiError)) { console.error(err); return fallback; }
  if (specific[err.status]) return specific[err.status];
  if (err.status === 403 && /^demo account/.test(err.reason)) return "Демо-вход только для просмотра: менять события и писать участникам может настоящий организатор.";
  if (err.status === 0) return "Нет связи с сервером. Проверьте интернет и попробуйте ещё раз.";
  if (err.status === 401) return "Сессия закончилась — войдите снова.";
  if (err.status === 429) return "Слишком много попыток. Подождите немного и повторите.";
  if (err.status === 413) return "Файл слишком большой.";
  if (err.status >= 500) return "На сервере что-то сломалось. Попробуйте чуть позже.";
  return fallback;
}
function fail(err, fallback, specific) {
  if (err instanceof ApiError && err.status === 401) return;  // про истёкшую сессию уже сказал sessionExpired()
  toast(explain(err, fallback, specific), "error");
}

// ---------- сессия ----------
function hasRole(...roles) { return !!chatUser && roles.includes(chatUser.role); }
const isStudentLike = () => hasRole("student", "admin");   // кому доступны анонимный чат, ивенты, походы
const isStaff = () => hasRole("teacher", "registrar", "admin");

function saveSession(token, user) {
  chatToken = token; chatUser = user;
  store.set("chat_token", token); store.set("chat_user", JSON.stringify(user));
  onSessionChanged();
}
function setUser(user) {
  chatUser = user;
  store.set("chat_user", JSON.stringify(user));
  renderNav();
}
function clearSession() {
  chatToken = null; chatUser = null;
  store.del("chat_token"); store.del("chat_user");
  onSessionChanged();
}
function loadSession() {
  const token = store.get("chat_token"), user = store.get("chat_user");
  if (token && user) {
    try { chatUser = JSON.parse(user); chatToken = token; } catch { chatToken = chatUser = null; }
  }
}
let expiredNoticeShown = false;
function sessionExpired() {
  if (!chatToken) return;
  clearSession();
  if (!expiredNoticeShown) {
    expiredNoticeShown = true;
    toast("Сессия закончилась — войдите снова.", "error");
    setTimeout(() => { expiredNoticeShown = false; }, 5000);
  }
  route();
}
// Роль и профиль могли измениться на сервере (админ выдал роль) — подтягиваем при загрузке.
async function refreshMe() {
  if (!chatToken) return;
  try { setUser(await api("/api/chat/me")); route(); } catch {}
}

const sessionListeners = [];
function onSessionChanged() {
  renderNav();
  sessionListeners.forEach(fn => { try { fn(); } catch (e) { console.error(e); } });
}

async function logout() {
  try { await api("/api/chat/logout", {method: "POST"}); } catch {}
  clearSession();
  navigate("/");
}

// ---------- файлы ----------
function readFileAsBase64(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(",", 2)[1] || "");
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}
const MAX_UPLOAD_MB = 10;
async function fileFieldToPayload(fileInput) {
  const file = fileInput && fileInput.files && fileInput.files[0];
  if (!file) return null;
  if (file.size > MAX_UPLOAD_MB * 1024 * 1024) throw new ApiError(413, "too large");
  return {filename: file.name, content_type: file.type || "application/octet-stream", data: await readFileAsBase64(file)};
}
async function downloadFile(path, filename) {
  try {
    const blob = await apiBlob(path);
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = filename || "file";
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 10000);
  } catch (err) { fail(err, "Не получилось скачать файл."); }
}
// Картинки из API закрыты авторизацией — простой <img src> не сработает, грузим через fetch.
function loadAuthedImage(img, path) {
  apiBlob(path).then(blob => { img.src = URL.createObjectURL(blob); }).catch(() => { img.alt = "Не удалось загрузить фото"; });
}
const MAX_PHOTO_MB = 5;
async function photoPayload(file) {
  if (!file) return null;
  if (file.size > MAX_PHOTO_MB * 1024 * 1024) { toast(`Фото больше ${MAX_PHOTO_MB} МБ — выберите поменьше.`, "error"); return null; }
  return {data: await readFileAsBase64(file)};
}

// Общая отрисовка сообщений чата (анонимного и прямого) в контейнер box.
function appendMessages(box, messages, revealLabel) {
  const stick = box.scrollHeight - box.scrollTop - box.clientHeight < 80;
  let last = 0;
  for (const m of messages) {
    const div = document.createElement("div");
    if (m.kind === "photo") {
      div.className = "msg photo " + (m.mine ? "r" : "l");
      const img = document.createElement("img");
      img.alt = "Фото из чата";
      div.appendChild(img);
      loadAuthedImage(img, `/api/chat/photo/${m.photo_id}`);
    } else if (m.kind === "reveal") {
      div.className = "msg reveal";
      div.textContent = (m.mine ? "Вы раскрыли личность: " : "Собеседник раскрылся: ") + m.text;
    } else {
      div.className = "msg " + (m.mine ? "r" : "l");
      div.textContent = m.text;
    }
    if (m.kind !== "reveal" && m.at) {
      const time = document.createElement("time");
      time.textContent = fmtWhen(m.at);
      div.appendChild(time);
    }
    box.appendChild(div);
    last = Math.max(last, m.id);
  }
  if (messages.length && stick) box.scrollTop = box.scrollHeight;
  return last;
}

// ---------- маршрутизация ----------
// definePage("academics", {auth: true, roles: [...], enter() {...}, leave() {...}})
const PAGES = {};
// Страницы клубов-партнёров открываются из вкладки «Партнёры» — в меню подсвечиваем её.
const PARTNER_PAGES = new Set(["summit", "remus", "hunters", "mafia", "mof"]);
const navTabOf = id => (PARTNER_PAGES.has(id) ? "partners" : id);
let currentPage = null;
function definePage(id, opts = {}) { PAGES[id] = opts; }

// Адреса без «#»: /events, /event/<id>, /order/<номер>. Части после первого «/» — параметры
// страницы (routeArgs). Старые ссылки вида /#events (письма, закладки) переадресуем на новые.
let routeArgs = [];
// Заголовок и описание вкладки для каждой страницы (SEO и понятная история браузера).
const PAGE_META = {
  home: ["Pople — билеты на события клубов AlmaU, учёба и общение", "Студенческая платформа AlmaU: события клубов с билетами, расписание и оценки, чат с однокурсниками. Студентам бесплатно."],
  events: ["Афиша событий клубов AlmaU — Pople", "Походы, вечеринки, игры и лекции студенческих клубов AlmaU с датами, ценами и онлайн-записью."],
  tickets: ["Билеты на события клубов — Pople", "Купите билет на событие клуба AlmaU за 3 клика: выбор события, имя и телефон, способ оплаты."],
  pricing: ["Тарифы для клубов — Pople", "Тариф «Клуб» 5 000 ₸ и «Партнёр» 10 000 ₸ в месяц: запись с лимитом мест, явка, письма участникам."],
  clubs: ["Студенческие клубы AlmaU — Pople", "Каталог клубов AlmaU: подпишитесь, чтобы видеть их события первыми."],
  partners: ["Клубы-партнёры Pople", "Summit Seekers, Remus, Hunters, Mafia AlmaU и MOF работают через Pople."],
  summit: ["Summit Seekers — горный клуб AlmaU: походы и лекции — Pople", "Горный клуб AlmaU: лекции о туризме и походы в горы. Выберите поход и запишитесь через Pople."],
  remus: ["Remus — студенческие вечеринки в Алматы — Pople", "С 2015 года Remus собирает студентов Алматы на вечеринки: DTMM, Remus Night, Secret Santa и AVA. Билеты — через Pople."],
  hunters: ["Hunters — амбассадоры AlmaU — Pople", "Команда амбассадоров AlmaU: дни открытых дверей, выставки и студенческие вечеринки. Запишитесь волонтёром через Pople."],
  mafia: ["Mafia AlmaU — мафия, бункер и D&D по пятницам — Pople", "Каждую пятницу вечером: мафия, бункер и D&D в формате антикафе, тематические игры и турниры. Запись на игру — через Pople."],
  mof: ["MOF — Mass On Family: MOF DATE, MOF DAY, MOF ISSYK — Pople", "MOF проводит мероприятия по всему городу и в других вузах: MOF DATE, MOF DAY, MOF ISSYK, фотоохота и кемпинг. Билеты — через Pople."],
  event: ["Событие клуба AlmaU — Pople", "Дата, место, цена и запись на событие студенческого клуба AlmaU."],
  rsvp: ["Ответ на приглашение — Pople", "Подтвердите, что придёте на событие, или освободите место."],
  about: ["О проекте Pople", "Кто делает Pople, зачем и что уже работает: студенческий проект AlmaU."],
  contacts: ["Контакты Pople", "Напишите команде Pople: форма обратной связи и контакты."],
  feedback: ["Отзыв о Pople", "Расскажите, как вам Pople: что понравилось, что мешает и оценка от 1 до 5. Около минуты, имя можно не указывать."],
  faq: ["Вопросы и ответы — Pople", "Оплата, возврат билетов, данные и подключение клуба: ответы на частые вопросы."],
  offer: ["Публичная оферта — Pople", "Условия продажи билетов и тарифов на платформе Pople."],
  refund: ["Оплата, получение и возврат — Pople", "Как оплатить заказ, получить билет и вернуть деньги."],
  privacy: ["Политика конфиденциальности — Pople", "Какие данные хранит Pople, зачем и как их удалить."],
  checkout: ["Оформление заказа — Pople", "Оформление билета или тарифа Pople."],
  order: ["Ваш заказ — Pople", "Статус заказа и оплата."],
  login: ["Вход и регистрация — Pople", "Войдите или зарегистрируйтесь в Pople."],
  notfound: ["Страница не найдена — Pople", "Такой страницы нет."],
};
function setPageMeta(id, pageTitle = "") {
  let [title, description] = PAGE_META[id] || [`${document.querySelector("#p-" + id + " h1")?.textContent || "Pople"} — Pople`, PAGE_META.home[1]];
  if (pageTitle) title = `${pageTitle} — Pople`;   // страница с данными с сервера: событие, заказ
  const address = location.origin + location.pathname;
  document.title = title;
  document.querySelector('meta[name="description"]')?.setAttribute("content", description);
  document.querySelector('meta[property="og:title"]')?.setAttribute("content", title);
  document.querySelector('meta[property="og:description"]')?.setAttribute("content", description);
  document.querySelector('meta[property="og:url"]')?.setAttribute("content", address);
  document.querySelector('link[rel="canonical"]')?.setAttribute("href", address);
}
// «#summit» и «summit» → «/summit»; внешние ссылки и уже готовые пути не трогаем.
const toPath = link => !link ? "/" : link.startsWith("#") ? "/" + link.slice(1) : link;
const currentRaw = () => decodeURIComponent(location.pathname.replace(/^\/+|\/+$/g, "")) || "home";
function navigate(path, {replace = false} = {}) {
  path = toPath(path);
  if (location.pathname + location.search !== path) history[replace ? "replaceState" : "pushState"]({}, "", path);
  route();
}
let lastTracked = "";
function trackView() {
  const key = new Date().toDateString();
  if (lastTracked === key) return;
  lastTracked = key;
  // Случайная метка браузера (не cookie, не связана с аккаунтом): по ней сервер считает уникальных посетителей за день.
  let v = store.get("visitor");
  if (!/^[A-Za-z0-9_-]{16,64}$/.test(v || "")) {
    v = Array.from(crypto.getRandomValues(new Uint8Array(16)), b => b.toString(16).padStart(2, "0")).join("");
    store.set("visitor", v);
  }
  fetch(API + "/api/track", {method: "POST", headers: {"Content-Type": "application/json"}, body: JSON.stringify({v})}).catch(() => {});
}
function route() {
  if (location.hash.length > 1 && /^#[a-z]/.test(location.hash)) {   // старые ссылки /#events → /events
    history.replaceState({}, "", "/" + location.hash.slice(1) + location.search);
  }
  const raw = currentRaw();
  let [id, ...rest] = raw.split("/");
  routeArgs = rest;
  if (!(id in PAGES)) id = "notfound";
  const page = PAGES[id];
  if (page.auth && !chatToken) {
    try { sessionStorage.setItem("return_to", raw); } catch {}
    id = "login";
  } else if (id === "login" && chatToken) {
    id = "home";
  } else if (page.roles && !hasRole(...page.roles)) {
    id = "home";
  }
  if (currentPage && currentPage !== id && PAGES[currentPage].leave) PAGES[currentPage].leave();
  const changed = currentPage !== id || ["event", "checkout", "order"].includes(id);
  currentPage = id;
  document.querySelectorAll(".page").forEach(x => x.classList.toggle("on", x.id === "p-" + id));
  document.querySelectorAll("#nav-drawer .tab, .nav-links a").forEach(x => x.classList.toggle("on", x.dataset.p === navTabOf(id)));
  if (changed) window.scrollTo(0, 0);
  closeNavDrawer();
  setPageMeta(id);
  // Первую загрузку не анимируем (не задерживаем первый экран), дальше страницы въезжают мягко
  if (document.body.classList.contains("routed") && changed) document.body.classList.add("nav-moved");
  document.body.classList.add("routed");
  trackView();
  if (PAGES[id].enter) PAGES[id].enter();
}

// ---------- меню ----------
function closeNavDrawer() {
  $("nav-drawer").classList.remove("open");
  $("nav-menu-btn").setAttribute("aria-expanded", "false");
}
function toggleNavDrawer() {
  const open = $("nav-drawer").classList.toggle("open");
  $("nav-menu-btn").setAttribute("aria-expanded", open ? "true" : "false");
}

let unreadCount = 0;
// Вкладки видны только после входа — до этого в навбаре одна заметная кнопка «Войти / Регистрация».
// Состав меню зависит от роли: сотрудникам не показываем анонимный чат, админу — добавляем админку.
function renderNav() {
  const authed = !!chatToken;
  document.body.classList.toggle("authed", authed);
  $("nav-auth-btn").hidden = authed;
  const drawer = $("nav-drawer");
  if (!authed) {
    const pub = (p, label, icon) => `<a class="tab ${navTabOf(currentPage) === p ? "on" : ""}" href="/${p}" data-p="${p}"><span>${ic(icon)} ${label}</span></a>`;
    drawer.innerHTML = [pub("tickets", "Билеты", "ticket"), pub("events", "Афиша", "calendar"), pub("pricing", "Для клубов", "flag"),
      pub("partners", "Партнёры", "users"), pub("faq", "Вопросы", "book"), pub("contacts", "Контакты", "mail"),
      `<div class="sep"></div>`, `<a class="tab" href="/login"><span>${ic("user")} Войти или зарегистрироваться</span></a>`].join("");
    return;
  }

  const link = (p, label, extra = "") => `<a class="tab ${navTabOf(currentPage) === p ? "on" : ""}" href="/${p === "home" ? "" : p}" data-p="${p}"><span>${label}</span>${extra}</a>`;
  const unread = unreadCount ? `<span class="count">${unreadCount}</span>` : "";
  const items = [
    `<div class="nav-user"><b>${esc(fullName(chatUser))}</b><span>${esc(ROLE_NAMES[chatUser.role] || "")}</span></div>`,
    link("home", ic("home") + " Главная"),
    hasRole("organizer", "admin") ? link("cabinet", ic("flag") + " Кабинет клуба") : "",
    hasRole("organizer") ? "" : link("academics", ic("cap") + " Учёба"),
    isStudentLike() ? link("chat", ic("chat") + " Анонимный чат") : "",
    link("people", ic("mail") + " Сообщения", unread),
    `<div class="sep"></div>`,
    link("events", ic("calendar") + " Ивенты"),
    link("clubs", ic("flag") + " Клубы"),
    link("partners", ic("users") + " Партнёры"),
    `<div class="sep"></div>`,
    hasRole("admin") ? link("admin", ic("sliders") + " Админка") : "",
    link("profile", ic("user") + " Профиль"),
    `<button type="button" class="tab" id="nav-logout-btn"><span>${ic("logout")} Выйти</span></button>`,
  ];
  drawer.innerHTML = items.join("");
  const badge = $("nav-menu-btn").querySelector(".count");
  if (badge) badge.remove();
  if (unreadCount) $("nav-menu-btn").insertAdjacentHTML("beforeend", `<span class="count">${unreadCount}</span>`);
}

// Значок непрочитанных сообщений: обновляется раз в 30 секунд, пока вкладка на экране.
let unreadTimer = null;
async function refreshUnread() {
  if (!chatToken || document.hidden) return;
  try {
    const {unread} = await api("/api/chat/unread");
    if (unread !== unreadCount) { unreadCount = unread; renderNav(); }
  } catch {}
}
function syncUnreadPolling() {
  clearInterval(unreadTimer);
  unreadTimer = null;
  unreadCount = 0;
  if (chatToken) { refreshUnread(); unreadTimer = setInterval(refreshUnread, 30000); }
}

// Метка источника из ссылки клуба (?src=ig) — запоминаем, чтобы передать при записи на событие
try {
  const src = new URLSearchParams(location.search).get("src");
  if (src) sessionStorage.setItem("pople_src", src.slice(0, 20));
} catch {}
const trafficSource = () => { try { return sessionStorage.getItem("pople_src") || ""; } catch { return ""; } };

function initCore() {
  loadSession();
  $("nav-menu-btn").addEventListener("click", e => { e.stopPropagation(); toggleNavDrawer(); });
  document.addEventListener("click", e => {
    if (e.target.closest("#nav-logout-btn")) { logout(); return; }
    if (e.target.closest("#nav-drawer .tab")) { closeNavDrawer(); return; }
    if (!e.target.closest("#nav-drawer") && !e.target.closest("#nav-menu-btn")) closeNavDrawer();
    // Плавная прокрутка к блоку на той же странице: <a data-scroll="id">
    const scroller = e.target.closest("[data-scroll]");
    if (scroller) {
      e.preventDefault();
      const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
      $(scroller.dataset.scroll)?.scrollIntoView({behavior: calm ? "auto" : "smooth"});
    }
    // Показать/скрыть пароль
    const eye = e.target.closest("[data-toggle-password]");
    if (eye) {
      const input = eye.parentElement.querySelector("input");
      const show = input.type === "password";
      input.type = show ? "text" : "password";
      eye.textContent = show ? "Скрыть" : "Показать";
    }
  });
  document.addEventListener("keydown", e => { if (e.key === "Escape") closeNavDrawer(); });
  document.addEventListener("visibilitychange", () => { if (!document.hidden) refreshUnread(); });
  sessionListeners.push(syncUnreadPolling);
  addEventListener("popstate", route);
  addEventListener("hashchange", route);
  // Внутренние ссылки открываем без перезагрузки страницы
  document.addEventListener("click", e => {
    const a = e.target.closest("a[href]");
    if (!a || e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || a.target === "_blank" || a.hasAttribute("download")) return;
    const href = a.getAttribute("href");
    if (href.startsWith("#") && href.length > 1 && /^#[a-z]/.test(href)) { e.preventDefault(); navigate(href); return; }
    if (!href.startsWith("/") || href.startsWith("//")) return;
    if (/\.[a-z0-9]{2,5}($|\?)/i.test(href.split("#")[0])) return;   // файлы: /sitemap.xml, /img/...
    e.preventDefault();
    navigate(href);
  });
}

// Запуск — после того как все файлы разделов зарегистрировали свои страницы (см. js/main.js).
function startApp() {
  renderNav();
  syncUnreadPolling();
  route();
  refreshMe();
  // Service worker — без него Android не предложит «Установить приложение»
  if ("serviceWorker" in navigator) {
    addEventListener("load", () => { navigator.serviceWorker.register("/sw.js").catch(() => {}); });
  }
}
