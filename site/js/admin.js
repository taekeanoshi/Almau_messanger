"use strict";
// Админка (только роль admin): пользователи, роли, блокировки, жалобы, ключи-приглашения, заявки, походы.

let adminTab = "orders", adminSearchTimer = null, adminOrderFilter = "";

const ADMIN_TILES = [
  ["users", "аккаунтов"], ["students", "студентов"], ["teachers", "преподавателей"], ["registrars", "отдел расписания"],
  ["banned", "заблокировано"], ["open_reports", "открытых жалоб"], ["dialogs", "диалогов"], ["messages", "сообщений"],
  ["courses", "дисциплин"], ["demo_users", "демо-аккаунтов"], ["leads", "заявок"], ["searching_now", "ищут собеседника"],
];

async function loadAdminOverview() {
  try {
    const s = await api("/api/admin/overview");
    $("admin-tiles").innerHTML = ADMIN_TILES.map(([key, label]) => `<div><b>${s[key] ?? 0}</b><span>${label}</span></div>`).join("");
  } catch (err) { $("admin-tiles").innerHTML = `<div class="empty">${esc(explain(err, "Не получилось загрузить сводку."))}</div>`; }
}

function adminUserRow(u) {
  const self = u.id === chatUser.id;
  const roleSelect = `<select data-admin-role="${u.id}" aria-label="Роль">${Object.entries(ROLE_NAMES).map(([value, label]) =>
    `<option value="${value}" ${u.role === value ? "selected" : ""}>${label}</option>`).join("")}</select>`;
  const flags = [
    u.banned ? `<span class="pill bad">заблокирован</span>` : "",
    u.email_verified ? "" : `<span class="pill warn">почта не подтверждена</span>`,
    self ? `<span class="pill acc">это вы</span>` : "",
  ].join(" ");
  return `<div class="urow">
    <div><b>${esc(fullName(u))}</b> ${flags}<small>${esc([courseLabel(u.course), u.specialty].filter(Boolean).join(" · ") || "—")}</small></div>
    <div><span>${esc(u.email || "—")}</span><small>${esc(u.phone || "")} · с ${esc(fmtDate(u.created_at))}</small></div>
    ${roleSelect}
    ${self ? "<span></span>" : `<button type="button" class="btn sm ${u.banned ? "ghost" : "danger"}" data-admin-ban="${u.id}" data-banned="${u.banned ? 0 : 1}">${u.banned ? "Разблокировать" : "Заблокировать"}</button>`}
  </div>`;
}

async function loadAdminUsers() {
  const q = $("admin-user-search")?.value.trim() || "";
  const list = $("admin-users-list");
  if (!list) return;
  try {
    const {users} = await api(`/api/admin/users?q=${encodeURIComponent(q)}`);
    list.innerHTML = users.length ? users.map(adminUserRow).join("") : `<div class="empty">Никого не нашлось.</div>`;
  } catch (err) { list.innerHTML = `<div class="empty">${esc(explain(err, "Не получилось загрузить пользователей."))}</div>`; }
}

function renderAdminUsers() {
  $("admin-body").innerHTML = `<input type="text" class="people-search" id="admin-user-search" placeholder="Имя, почта или телефон…" autocomplete="off" maxlength="120">
    <div id="admin-users-list"><div class="empty">Загрузка…</div></div>`;
  loadAdminUsers();
}

function reportCard(r) {
  const excerpt = r.messages.length
    ? `<div class="excerpt">${r.messages.map(m => `<p class="${m.from_target ? "t" : ""}"><b>${m.from_target ? esc(r.target.name) : "Заявитель"}:</b> ${esc(m.text)}</p>`).join("")}</div>`
    : `<p class="muted small">Сообщений в диалоге нет (или они уже удалены по сроку хранения).</p>`;
  return `<div class="card" style="margin-bottom:10px">
    <div class="row between"><b>${esc(r.reporter.name)} → ${esc(r.target.name)}</b>
      <span class="row">${r.target.banned ? `<span class="pill bad">заблокирован</span>` : ""}
        <span class="pill">жалоб от разных людей: ${r.target.reporters}</span>
        ${r.resolved ? `<span class="pill ok">закрыта</span>` : ""}</span></div>
    <p class="muted small" style="margin:6px 0 0">${esc(fmtWhen(r.created_at))}${r.reason ? ` · Причина: ${esc(r.reason)}` : " · причина не указана"}</p>
    ${excerpt}
    <div class="actions">
      <button type="button" class="btn sm ${r.target.banned ? "ghost" : "danger"}" data-admin-ban="${r.target.id}" data-banned="${r.target.banned ? 0 : 1}">${r.target.banned ? "Разблокировать" : "Заблокировать"} ${esc(r.target.name)}</button>
      ${r.resolved ? "" : `<button type="button" class="btn ghost sm" data-admin-resolve="${r.id}">Закрыть жалобу</button>`}
    </div></div>`;
}

async function renderAdminReports() {
  const body = $("admin-body");
  body.innerHTML = `<div class="empty">Загрузка…</div>`;
  try {
    const {reports} = await api("/api/admin/reports");
    body.innerHTML = reports.length ? reports.map(reportCard).join("")
      : `<div class="empty">Открытых жалоб нет.</div>`;
  } catch (err) { body.innerHTML = `<div class="empty">${esc(explain(err, "Не получилось загрузить жалобы."))}</div>`; }
}

function renderAdminKeys() {
  $("admin-body").innerHTML = `<div class="card stack">
    <p style="margin:0">Преподаватели и отдел расписания регистрируются сами — по ключу-приглашению. Новый ключ сразу отменяет
      предыдущий, так что его можно менять хоть после каждой регистрации. Ключ показывается один раз и нигде не хранится.</p>
    <div class="actions">
      <button type="button" class="btn" data-admin-key="teacher">Новый ключ для преподавателей</button>
      <button type="button" class="btn ghost" data-admin-key="registrar">Новый ключ для отдела расписания</button>
    </div>
    <div id="admin-key-out"></div>
    <p class="muted small" style="margin:0">Уже зарегистрированному аккаунту роль можно сменить во вкладке «Пользователи».</p>
  </div>`;
}

async function renderAdminLeads() {
  const body = $("admin-body");
  body.innerHTML = `<div class="empty">Загрузка…</div>`;
  const kinds = {dtmm: "Билет на DTMM (Remus)", "open-day": "Волонтёр на Open Day (Hunters)"};
  try {
    const {leads} = await api("/api/admin/leads");
    body.innerHTML = leads.length ? leads.map(l => `<div class="card" style="margin-bottom:8px">
      <div class="row between"><b>${esc(l.name)} · ${esc(l.contact)}</b><span class="muted small">${esc(fmtWhen(l.created_at))}</span></div>
      <p class="muted small" style="margin:6px 0 0">${esc(kinds[l.event_id] || (l.event_id ? `Ивент: ${l.event_id}` : "Заявка с главной"))}</p>
      ${l.message ? `<p style="margin:6px 0 0">${esc(l.message)}</p>` : ""}</div>`).join("")
      : `<div class="empty">Заявок пока нет.</div>`;
  } catch (err) { body.innerHTML = `<div class="empty">${esc(explain(err, "Не получилось загрузить заявки."))}</div>`; }
}

async function renderAdminHikes() {
  const body = $("admin-body");
  body.innerHTML = `<div class="empty">Загрузка…</div>`;
  try {
    const {hikes} = await api("/api/admin/hike-signups");
    body.innerHTML = hikes.length ? hikes.map(h => `<div class="card" style="margin-bottom:10px">
      <h3>${esc(h.title)} · ${esc(fmtStart(h.start))}<span class="pill">${h.going} из ${h.capacity}${h.waitlist ? ` · ожидают: ${h.waitlist}` : ""}</span></h3>
      ${h.signups.length ? h.signups.map(s => `<div class="line"><span>${esc(s.full_name)}<small>${esc(s.phone)}${s.src === "web" ? " · с сайта" : " · из бота"}</small></span>
        <span class="pill ${s.status === "going" ? "ok" : "warn"}">${s.status === "going" ? "идёт" : "лист ожидания"}${s.checked_in ? " · спустился" : ""}</span></div>`).join("")
        : `<p class="muted small" style="margin:0">Пока никто не записался.</p>`}</div>`).join("")
      : `<div class="empty">Ближайших походов нет.</div>`;
  } catch (err) { body.innerHTML = `<div class="empty">${esc(explain(err, "Не получилось загрузить походы."))}</div>`; }
}

async function renderAdminDemo() {
  const body = $("admin-body");
  let count = 0;
  try { count = (await api("/api/admin/demo-users")).count; } catch {}
  body.innerHTML = `<div class="card stack">
    <p style="margin:0">Демо-аккаунты нужны, чтобы в разделе «Люди» было с кем познакомиться, пока платформа пустая. В «Людях» они выглядят как обычные аккаунты, войти под ними нельзя, в публичную статистику (цифры на главной) они не входят. Пользователям их не отличить, поэтому удалите их, когда придут настоящие студенты.</p>
    <p style="margin:0"><b>Сейчас демо-аккаунтов: ${count}</b></p>
    <div class="actions">
      <button type="button" class="btn" data-admin-demo="seed">Создать 350 демо-студентов</button>
      <button type="button" class="btn danger" data-admin-demo="delete">Удалить всех демо</button>
    </div>
    <p class="muted small" style="margin:0">Нажмите «Удалить всех демо» перед тем, как открыть платформу настоящим студентам.</p></div>
    <div class="card stack" style="margin-top:14px">
    <p style="margin:0"><b>Резервная копия базы</b> — все аккаунты, записи на события, заявки и оценки одним файлом. Скачивайте перед важными событиями и после каждого крупного обновления.</p>
    <div class="actions"><button type="button" class="btn" data-admin-backup>${ic("download")} Скачать резервную копию</button></div></div>`;
}

// ---------- продажи: заказы, метрики, отзывы ----------
const ORDER_STATUSES = [["new", "Новый"], ["paid", "Оплачен"], ["done", "Выполнен"], ["cancelled", "Отменён"]];
const STATUS_PILL = {new: "warn", paid: "acc", done: "ok", cancelled: "bad"};
async function renderAdminOrders() {
  const body = $("admin-body");
  body.innerHTML = `<div class="filters" style="margin-bottom:16px">${[["", "Все"], ...ORDER_STATUSES].map(([k, l]) =>
    `<button type="button" data-order-filter="${k}" class="${adminOrderFilter === k ? "on" : ""}">${l}</button>`).join("")}</div><div id="admin-orders"><div class="empty">Загрузка…</div></div>`;
  try {
    const {orders} = await api(`/api/admin/orders?status=${adminOrderFilter}`);
    $("admin-orders").innerHTML = orders.length ? orders.map(o => `<div class="urow order-row">
      <div><b>${esc(o.number)}</b> <span class="pill ${STATUS_PILL[o.status]}">${esc(o.status_name)}</span>
        ${o.client_paid && o.status === "new" ? `<span class="pill ok">покупатель отметил оплату</span>` : ""}
        <small>${esc(fmtDate(o.created_at))} · ${o.items.map(i => esc(i.title) + " × " + i.qty).join(", ")}</small></div>
      <div><span>${esc(o.name)}</span><small>${esc(o.phone)}${o.email ? " · " + esc(o.email) : ""}${o.comment ? " · «" + esc(o.comment) + "»" : ""}</small></div>
      <div><b>${money(o.total_kzt)}</b><small>${o.payment_method === "kaspi" ? "Kaspi" : "на месте / по счёту"}</small></div>
      <select data-order-status="${esc(o.number)}" aria-label="Статус заказа">${ORDER_STATUSES.map(([k, l]) => `<option value="${k}" ${o.status === k ? "selected" : ""}>${l}</option>`).join("")}</select>
    </div>`).join("") : `<div class="empty">Заказов${adminOrderFilter ? " с таким статусом" : ""} пока нет.</div>`;
  } catch (err) { $("admin-orders").innerHTML = `<div class="empty">${esc(explain(err, "Не получилось загрузить заказы."))}</div>`; }
}
// Метрики к защите: период переключается, те же цифры выгружаются в CSV (GET /api/admin/metrics?format=csv).
const METRIC_PERIODS = [7, 30, 90];
let adminMetricsDays = 30, adminMetricsRun = 0;
const pctText = v => String(v).replace(".", ",") + "%";
// График тянется по ширине карточки (координаты в процентах), поэтому 90 дней помещаются и на телефоне.
function metricsChart(m) {
  const n = m.by_day.length, step = 100 / n, bar = step * (n <= 30 ? .7 : .6);
  const max = Math.max(1, ...m.by_day.map(d => d.visitors));
  const bars = m.by_day.map((d, i) => {
    const h = Math.round(d.visitors / max * 120), x = i * step + (step - bar) / 2;
    return `<g><title>${fmtDate(d.day)}: посетителей ${d.visitors}, заказов ${d.orders}</title>
      <rect x="${x.toFixed(3)}%" y="${136 - h}" width="${bar.toFixed(3)}%" height="${h}" rx="2" fill="var(--acc)" opacity=".8"/>
      ${d.orders ? `<circle cx="${(x + bar / 2).toFixed(3)}%" cy="${136 - h - 7}" r="${n <= 30 ? 4 : 2.5}" fill="var(--acc2)"/>` : ""}</g>`;
  }).join("");
  return `<svg width="100%" height="160" style="max-width:${n * 48}px" role="img" aria-label="Посетители по дням: ${periodText(m)}">${bars}
    <line x1="0" y1="136.5" x2="100%" y2="136.5" stroke="var(--line)"/>
    <text x="0" y="154" font-size="12" fill="var(--mute)">${fmtDate(m.since)}</text>
    <text x="100%" y="154" font-size="12" fill="var(--mute)" text-anchor="end">${fmtDate(m.until)}</text></svg>`;
}
const periodText = m => `${fmtDate(m.since)} — ${fmtDate(m.until)}`;
function metricsView(m) {
  const tiles = [[m.visitors, "посетителей"], [m.signups, "регистраций"], [m.orders, "заказов"], [m.paid_orders, "оплачено заказов"],
    [money(m.revenue_kzt), "выручка"], [money(m.avg_check_kzt), "средний чек"],
    [m.rating_avg == null ? "—" : String(m.rating_avg).replace(".", ",") + " из 5", "средняя оценка"], [m.rating_count, "отзывов с оценкой"]];
  const top = Math.max(1, m.visitors, m.orders, m.paid_orders);
  const buyers = `${m.buyers} ${m.buyers % 10 === 1 && m.buyers % 100 !== 11 ? "покупатель" : m.buyers % 10 >= 2 && m.buyers % 10 <= 4 && (m.buyers % 100 < 12 || m.buyers % 100 > 14) ? "покупателя" : "покупателей"}`;
  const steps = [["Посетители", m.visitors, ""], ["Заказы", m.orders, `${buyers} — ${pctText(m.conversion_pct)} посетителей`],
    ["Оплачено", m.paid_orders, `${pctText(m.paid_conversion_pct)} заказов`]];
  return `<p class="muted small metrics-period">Период: ${periodText(m)}, ${m.days} дн. Регистрации — без демо-аккаунтов.</p>
    <div class="tiles">${tiles.map(([b, l]) => `<div><b>${b}</b><span>${l}</span></div>`).join("")}</div>
    <div class="card funnel"><h3>Конверсия: посещение → заказ → оплата</h3>
      ${steps.map(([label, value, share]) => `<div class="funnel-row"><span>${label}</span>
        <div class="funnel-bar"><i style="width:${Math.round(value / top * 100)}%"></i></div>
        <b>${value}</b><small>${share}</small></div>`).join("")}
      <p class="muted small">От посещения до оплаты доходит ${pctText(m.visit_paid_pct)} посетителей.${m.visitors ? "" : " Посещений за период нет, поэтому проценты равны нулю."}</p></div>
    <div class="card"><h3>Посетители по дням <span class="muted small">точка — был заказ</span></h3>
      <div class="metrics-chart">${metricsChart(m)}</div>
      <p class="muted small">Заказы за всё время по статусам: ${ORDER_STATUSES.map(([k, l]) => `${l.toLowerCase()} — ${m.status_counts[k]}`).join(", ")}. Посетитель — уникальный браузер за день: случайная метка в самом браузере, без cookie. Доля от посетителей считается по покупателям (один человек с тремя заказами — один покупатель) и не бывает больше 100%.</p></div>`;
}
async function loadAdminMetrics() {
  const box = $("admin-metrics"), run = ++adminMetricsRun;
  if (!box) return;
  document.querySelectorAll("[data-metrics-days]").forEach(b => b.classList.toggle("on", Number(b.dataset.metricsDays) === adminMetricsDays));
  try {
    const m = await api(`/api/admin/metrics?days=${adminMetricsDays}`);
    if (run !== adminMetricsRun || !$("admin-metrics")) return;   // пока грузилось, выбрали другой период или ушли с вкладки
    box.innerHTML = metricsView(m);
  } catch (err) {
    if (run === adminMetricsRun) box.innerHTML = `<div class="empty">${esc(explain(err, "Не получилось загрузить метрики."))}</div>`;
  }
}
function renderAdminMetrics() {
  $("admin-body").innerHTML = `<div class="row between metrics-bar">
      <div class="filters" role="group" aria-label="Период">${METRIC_PERIODS.map(d =>
        `<button type="button" data-metrics-days="${d}" class="${d === adminMetricsDays ? "on" : ""}">${d} дней</button>`).join("")}</div>
      <button type="button" class="btn ghost sm" data-metrics-csv>${ic("download")} Скачать CSV</button>
    </div>
    <div id="admin-metrics"><div class="empty">Загрузка…</div></div>`;
  loadAdminMetrics();
}
const FEEDBACK_KINDS = {order: "Оценка заказа", contact: "Сообщение с сайта", student: "Отзыв студента о Pople"};
async function renderAdminFeedback() {
  const body = $("admin-body");
  try {
    const {feedback} = await api("/api/admin/feedback");
    body.innerHTML = feedback.length ? feedback.map(f => `<div class="card fb-card" data-feedback-kind="${esc(f.kind)}" style="margin-bottom:10px">
      <div class="row between"><b>${esc(FEEDBACK_KINDS[f.kind] || "Отзыв")}${f.kind === "order" ? " " + esc(f.number || "") : ""}</b>
        <span class="muted small">${esc(fmtDate(f.created_at))}</span></div>
      ${f.rating ? `<p class="stars-static" style="font-size:20px" role="img" aria-label="Оценка ${f.rating} из 5">${stars(f.rating)}</p>` : ""}
      <p class="fb-text">${esc(f.message || "без комментария")}</p>
      <p class="muted small" style="margin:0">${esc(f.name || "Без подписи")}${f.contact ? " · " + esc(f.contact) : ""}</p></div>`).join("")
      : `<div class="empty">Отзывов и сообщений пока нет.</div>`;
  } catch (err) { body.innerHTML = `<div class="empty">${esc(explain(err, "Не получилось загрузить отзывы."))}</div>`; }
}

const ADMIN_TABS = {orders: renderAdminOrders, metrics: renderAdminMetrics, feedback: renderAdminFeedback, demo: renderAdminDemo, users: renderAdminUsers, reports: renderAdminReports, keys: renderAdminKeys, leads: renderAdminLeads, hikes: renderAdminHikes};

function showAdminTab(tab) {
  adminTab = tab in ADMIN_TABS ? tab : "orders";
  document.querySelectorAll("[data-admin-tab]").forEach(b => b.classList.toggle("on", b.dataset.adminTab === adminTab));
  $("admin-tiles").hidden = adminTab === "metrics";   // у метрик свои плитки за период — общую сводку не дублируем
  ADMIN_TABS[adminTab]();
}

function initAdmin() {
  definePage("admin", {auth: true, roles: ["admin"], enter() { loadAdminOverview(); showAdminTab(adminTab); }});

  document.addEventListener("input", e => {
    if (e.target.id !== "admin-user-search") return;
    clearTimeout(adminSearchTimer);
    adminSearchTimer = setTimeout(loadAdminUsers, 300);
  });

  document.addEventListener("change", async e => {
    const st = e.target.closest("[data-order-status]");
    if (st) {
      try {
        await api("/api/admin/orders/status", {method: "POST", body: {number: st.dataset.orderStatus, status: st.value}});
        toast(`Заказ ${st.dataset.orderStatus}: статус изменён, покупателю ушло письмо.`, "ok");
      } catch (err) { fail(err, "Не получилось изменить статус."); }
      renderAdminOrders();
      return;
    }
    const select = e.target.closest("[data-admin-role]");
    if (!select) return;
    try {
      const body = {user_id: Number(select.dataset.adminRole), role: select.value};
      if (select.value === "organizer") {   // организатору нужен клуб, которым он управляет
        const ids = siteClubs.map(c => `${c.id} — ${c.name}`).join("\n");
        body.club_id = (prompt(`Каким клубом управляет организатор? Введите id:\n${ids}`, "summit") || "").trim();
        if (!body.club_id) { loadAdminUsers(); return; }
      }
      await api("/api/admin/users/role", {method: "POST", body});
      toast(`Роль изменена: ${ROLE_NAMES[select.value]}.`, "ok");
      loadAdminOverview();
      if (Number(select.dataset.adminRole) === chatUser.id) refreshMe();
    } catch (err) {
      fail(err, "Не получилось изменить роль.", {409: "Нельзя снять роль с единственного администратора."});
    }
    loadAdminUsers();
  });

  document.addEventListener("click", async e => {
    const tabBtn = e.target.closest("[data-admin-tab]");
    if (tabBtn) { showAdminTab(tabBtn.dataset.adminTab); return; }
    const of = e.target.closest("[data-order-filter]");
    if (of) { adminOrderFilter = of.dataset.orderFilter; renderAdminOrders(); return; }
    const period = e.target.closest("[data-metrics-days]");
    if (period) { adminMetricsDays = Number(period.dataset.metricsDays); loadAdminMetrics(); return; }
    if (e.target.closest("[data-metrics-csv]")) {
      downloadFile(`/api/admin/metrics?days=${adminMetricsDays}&format=csv`, `pople-metrics-${adminMetricsDays}d-${new Date().toISOString().slice(0, 10)}.csv`);
      return;
    }

    const banBtn = e.target.closest("[data-admin-ban]");
    if (banBtn) {
      const banned = banBtn.dataset.banned === "1";
      if (banned && !await askConfirm("Аккаунт сразу потеряет доступ к сайту на всех устройствах.", {title: "Заблокировать?", ok: "Заблокировать", danger: true})) return;
      try {
        await api("/api/admin/users/ban", {method: "POST", body: {user_id: Number(banBtn.dataset.adminBan), banned}});
        toast(banned ? "Аккаунт заблокирован." : "Аккаунт разблокирован.", "ok");
        loadAdminOverview();
        showAdminTab(adminTab);
      } catch (err) { fail(err, "Не получилось."); }
      return;
    }
    const resolveBtn = e.target.closest("[data-admin-resolve]");
    if (resolveBtn) {
      try {
        await api("/api/admin/reports/resolve", {method: "POST", body: {report_id: Number(resolveBtn.dataset.adminResolve)}});
        loadAdminOverview();
        renderAdminReports();
      } catch (err) { fail(err, "Не получилось закрыть жалобу."); }
      return;
    }
    if (e.target.closest("[data-admin-backup]")) {
      try {
        const blob = await apiBlob("/api/admin/backup");
        const a = document.createElement("a");
        a.href = URL.createObjectURL(blob); a.download = `pople-backup-${new Date().toISOString().slice(0, 10)}.db`;
        document.body.appendChild(a); a.click(); a.remove();
        setTimeout(() => URL.revokeObjectURL(a.href), 2000);
        toast("Резервная копия скачана. Храните её в надёжном месте.", "ok");
      } catch (err) { fail(err, "Не получилось скачать резервную копию."); }
      return;
    }
    const demoBtn = e.target.closest("[data-admin-demo]");
    if (demoBtn) {
      const action = demoBtn.dataset.adminDemo;
      if (action === "delete" && !await askConfirm("Все демо-аккаунты исчезнут из раздела «Люди». Настоящие пользователи не пострадают.", {title: "Удалить демо-людей?", ok: "Удалить", danger: true})) return;
      try {
        const r = await api(`/api/admin/demo-users/${action}`, {method: "POST", body: action === "seed" ? {count: 350} : {}});
        toast(action === "seed" ? `Создано демо-людей: ${r.added}.` : `Удалено демо-людей: ${r.removed}.`, "ok");
        loadAdminOverview();
        renderAdminDemo();
      } catch (err) { fail(err, "Не получилось."); }
      return;
    }
    const keyBtn = e.target.closest("[data-admin-key]");
    if (keyBtn) {
      const role = keyBtn.dataset.adminKey;
      try {
        const {invite_key} = await api("/api/admin/invite-key", {method: "POST", body: {role}});
        $("admin-key-out").innerHTML = `<p class="small muted" style="margin:0 0 6px">Ключ для роли «${ROLE_NAMES[role]}» — передай его человеку лично. Прежний ключ больше не действует.</p>
          <div class="keybox" id="admin-key-value">${esc(invite_key)}</div>
          <button type="button" class="btn ghost sm" id="admin-key-copy" style="margin-top:10px">Скопировать</button>`;
      } catch (err) { fail(err, "Не получилось создать ключ."); }
      return;
    }
    if (e.target.closest("#admin-key-copy")) {
      try {
        await navigator.clipboard.writeText($("admin-key-value").textContent);
        toast("Ключ скопирован.", "ok");
      } catch { toast("Не получилось скопировать — выдели ключ и скопируй вручную."); }
    }
  });
}
