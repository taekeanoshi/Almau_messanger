// Итоговая презентация экзамена «Стандарты и принципы проектного управления»: Pople, 12 слайдов, 16:9.
const pptxgen = require('pptxgenjs');
const path = require('path');
const SCR = '/home/user/Almau_messanger/docs/exam/screens/';
const P = new pptxgen(); P.layout = 'LAYOUT_WIDE'; // 13.33 x 7.5
P.title = 'Pople — итоговый экзамен по стандартам проектного управления';
P.author = 'Рыскали Диас, Зейнула Абулхаир, Байтерек Дияр, Хасанов Хамит';
const V = '5B31BD', VL = 'EDE9FE', D = '1B1530', G = '5B6170', W = 'FFFFFF', LINE = 'D9D6E8';
const CT = '1D4ED8', CB = 'BE185D', CC = '047857';        // T / B / C
const OK = '047857', WARN = 'B45309', BAD = 'BE123C';
const F = 'Calibri';
const TEAM_SHORT = 'Рыскали · Зейнула · Байтерек · Хасанов';
const T = (s, t, o) => s.addText(t, Object.assign({isTextBox: true, fontFace: F, color: D, margin: 0}, o));
const box = (s, x, y, w, h, o = {}) => s.addShape(P.shapes.ROUNDED_RECTANGLE, Object.assign(
  {x, y, w, h, rectRadius: 0.08, fill: {color: W}, line: {color: LINE, width: 1}}, o));
let n = 0;
function slide(title, sub, tag) {
  const s = P.addSlide(); s.background = {color: W}; n++;
  s.addShape(P.shapes.RECTANGLE, {x: 0, y: 0, w: 0.12, h: 7.5, fill: {color: V}, line: {color: V}});
  T(s, title, {x: 0.55, y: 0.32, w: tag ? 9.6 : 11.6, h: 0.6, fontSize: 28, bold: true, color: D});
  if (sub) T(s, sub, {x: 0.55, y: 0.92, w: 11.6, h: 0.4, fontSize: 14, color: G});
  if (tag) {
    s.addShape(P.shapes.ROUNDED_RECTANGLE, {x: 10.45, y: 0.4, w: 2.35, h: 0.42, rectRadius: 0.21, fill: {color: VL}, line: {color: V, width: 1}});
    T(s, tag, {x: 10.45, y: 0.4, w: 2.35, h: 0.42, fontSize: 12, bold: true, color: V, align: 'center', valign: 'middle'});
  }
  T(s, `Pople · ${TEAM_SHORT} · ${n} / 12`, {x: 0.55, y: 7.05, w: 8, h: 0.3, fontSize: 10, color: G});
  return s;
}
const num = (s, x, y, w, big, label, color = V) => {
  T(s, big, {x, y, w, h: 0.62, fontSize: 30, bold: true, color});
  T(s, label, {x, y: y + 0.6, w, h: 0.6, fontSize: 12, color: G, valign: 'top'});
};

// 1 ---------- титул
{
  const s = P.addSlide(); s.background = {color: '140F26'}; n++;
  s.addShape(P.shapes.RECTANGLE, {x: 0, y: 0, w: 0.12, h: 7.5, fill: {color: '8A5CFF'}, line: {color: '8A5CFF'}});
  T(s, 'ИТОГОВЫЙ ЭКЗАМЕН · СТАНДАРТЫ И ПРИНЦИПЫ ПРОЕКТНОГО УПРАВЛЕНИЯ', {x: 0.7, y: 0.8, w: 12, h: 0.4, fontSize: 13, color: 'B9A8FF', bold: true, charSpacing: 1});
  T(s, 'Pople', {x: 0.7, y: 1.5, w: 12, h: 1.4, fontSize: 80, bold: true, color: W});
  T(s, 'Билеты на события клубов, учёба и общение студентов AlmaU', {x: 0.7, y: 2.95, w: 12, h: 0.6, fontSize: 26, color: 'E4DEFF'});
  T(s, 'PMBOK, IPMA и Agile на реальном проекте · 06.10 — 19.12.2026 · Преподаватель: Жанбырбаева Саним', {x: 0.7, y: 3.6, w: 12, h: 0.5, fontSize: 16, color: 'B9A8FF'});
  const team = [['Байтерек Дияр', 'Руководитель проекта, владелец продукта'], ['Хасанов Хамит', 'Разработка: бэкенд и хостинг'],
    ['Зейнула Абулхаир', 'Исследование пользователей и пилот'], ['Рыскали Диас', 'Тестирование и связь с партнёрами']];
  team.forEach(([nm, r], i) => {
    const x = 0.7 + i * 3.05;
    s.addShape(P.shapes.ROUNDED_RECTANGLE, {x, y: 4.75, w: 2.9, h: 1.15, rectRadius: 0.08, fill: {color: '221A3D'}, line: {color: '3A2F63'}});
    T(s, nm, {x: x + 0.2, y: 4.88, w: 2.6, h: 0.42, fontSize: 17, bold: true, color: W});
    T(s, r, {x: x + 0.2, y: 5.3, w: 2.6, h: 0.5, fontSize: 11.5, color: 'C9C2E8', valign: 'top'});
  });
  T(s, [{text: 'Сайт: ', options: {color: 'B9A8FF'}}, {text: 'almau-messenger.vercel.app', options: {color: W, hyperlink: {url: 'https://almau-messenger.vercel.app'}}},
    {text: '     Код: ', options: {color: 'B9A8FF'}}, {text: 'github.com/taekeanoshi/almau_messanger', options: {color: W, hyperlink: {url: 'https://github.com/taekeanoshi/almau_messanger'}}}],
  {x: 0.7, y: 6.45, w: 10, h: 0.4, fontSize: 14});
  s.addImage({path: SCR + 'qr-site.png', x: 11.55, y: 6.0, w: 1.1, h: 1.1});
}

// 2 ---------- концепция и цель
{
  const s = slide('Концепция и цель проекта', 'Из Блока 1: реальная проблема студента AlmaU и наш ответ на неё');
  T(s, 'БЫЛО: 4–5 РАЗНЫХ ИНСТРУМЕНТОВ НА ОДНУ НЕДЕЛЮ', {x: 0.55, y: 1.55, w: 5.6, h: 0.35, fontSize: 12, bold: true, color: BAD});
  const was = [['Общение', 'Telegram-бот'], ['Расписание и оценки', 'Platonus'], ['Файлы с преподавателем', 'мессенджеры, почта'],
    ['Видеоуроки', 'нигде системно'], ['Прокторинг', 'сторонний сервис']];
  was.forEach(([a, b], i) => {
    const y = 1.98 + i * 0.62;
    box(s, 0.55, y, 5.6, 0.52, {line: {color: 'F3C4CF'}, fill: {color: 'FFF5F7'}});
    T(s, a, {x: 0.75, y, w: 3, h: 0.52, fontSize: 14, bold: true, valign: 'middle'});
    T(s, b, {x: 3.5, y, w: 2.55, h: 0.52, fontSize: 13, color: G, valign: 'middle', align: 'right'});
  });
  s.addShape(P.shapes.RIGHT_ARROW, {x: 6.35, y: 3.15, w: 0.6, h: 0.55, fill: {color: V}, line: {color: V}});
  T(s, 'СТАЛО: ОДИН АККАУНТ POPLE', {x: 7.15, y: 1.55, w: 5.6, h: 0.35, fontSize: 12, bold: true, color: OK});
  box(s, 7.15, 1.98, 5.65, 1.4, {fill: {color: VL}, line: {color: V, width: 1.5}});
  T(s, 'Учёба', {x: 7.4, y: 2.06, w: 5.2, h: 0.4, fontSize: 16, bold: true, color: V});
  T(s, 'расписание по учебному плану, оценки ТК/РК, посещаемость с авторетейком, задания, видеоуроки с тестами, экзамены с контролем', {x: 7.4, y: 2.45, w: 5.25, h: 0.9, fontSize: 12.5, valign: 'top'});
  box(s, 7.15, 3.5, 5.65, 1.2, {fill: {color: VL}, line: {color: V, width: 1.5}});
  T(s, 'Клубы и общение', {x: 7.4, y: 3.58, w: 5.2, h: 0.4, fontSize: 16, bold: true, color: V});
  T(s, 'билеты на события 5 клубов-партнёров, кабинет организатора, анонимный и прямой чат, «Найти компанию»', {x: 7.4, y: 3.97, w: 5.25, h: 0.7, fontSize: 12.5, valign: 'top'});
  box(s, 0.55, 5.25, 12.25, 1.55, {fill: {color: 'F7F6FB'}});
  T(s, 'ЦЕЛЬ (Блок 1)', {x: 0.8, y: 5.37, w: 3, h: 0.3, fontSize: 11, bold: true, color: V});
  T(s, 'Собрать социальную и учебную жизнь студента AlmaU в одном веб-приложении, доступном без установки отдельного клиента, с единым аккаунтом и без дублирования функций между разными системами.',
    {x: 0.8, y: 5.68, w: 11.8, h: 0.75, fontSize: 15, valign: 'top'});
  T(s, 'Для кого: студенты · преподаватели · отдел расписания · администрация · клубы-партнёры (Summit Seekers, Remus, Hunters, MOF, Mafia AlmaU)', {x: 0.8, y: 6.4, w: 11.8, h: 0.35, fontSize: 11.5, color: G});
}

// 3 ---------- стандарты: PMBOK, IPMA, Agile (РО1, РО2)
{
  const s = slide('Три стандарта и что мы взяли из каждого', 'Сравнение подходов по ключевым вопросам; последняя строка — применение в Pople', 'РО1 · РО2');
  const H = (t, c) => ({text: t, options: {bold: true, color: W, fill: {color: c}, align: 'center'}});
  const L = t => ({text: t, options: {bold: true, color: D, fill: {color: 'F3F1FA'}}});
  const rows = [
    [{text: '', options: {fill: {color: W}}}, H('PMBOK (PMI)', '1D4ED8'), H('IPMA ICB 4.0', 'BE185D'), H('Agile: Scrum и Kanban', '047857')],
    [L('Что описывает'), 'Процессы и области знаний управления проектом', 'Компетенции человека, который управляет проектом', 'Ценности и практики гибкой поставки результата'],
    [L('Структура'), 'PMBOK 6: 5 групп процессов, 10 областей знаний, 49 процессов. PMBOK 7: 12 принципов, 8 доменов', '29 элементов компетенций в 3 областях: Perspective (5), People (10), Practice (14)', 'Манифест: 4 ценности, 12 принципов. Scrum: спринт, обзор, ретроспектива. Kanban: поток и лимит WIP'],
    [L('Роли'), 'Руководитель проекта, спонсор, команда, заинтересованные стороны', 'Роли не задаёт: оценивает людей, уровни сертификации A–D', 'Владелец продукта, Scrum-мастер, разработчики'],
    [L('Контроль'), 'План и факт: содержание, сроки, стоимость, риски', 'Самооценка и оценка компетенций', 'Демо и ретроспектива в конце каждого спринта'],
    [{text: 'В Pople', options: {bold: true, color: W, fill: {color: V}}},
      {text: 'WBS из 7 пакетов, реестр рисков, план коммуникаций, KPI', options: {bold: true, fill: {color: VL}}},
      {text: 'Карта компетенций 4 участников, категории T / B / C, самооценка 1–5', options: {bold: true, fill: {color: VL}}},
      {text: 'Kanban с лимитом Doing ≤ 3, спринт 7–17.11 с демо клиенту и ретро', options: {bold: true, fill: {color: VL}}}],
  ];
  s.addTable(rows, {x: 0.55, y: 1.5, w: 12.25, colW: [1.75, 3.5, 3.5, 3.5], fontFace: F, fontSize: 12, color: D,
    border: {type: 'solid', color: LINE, pt: 0.75}, valign: 'middle', margin: 0.07, rowH: [0.42, 0.62, 0.95, 0.68, 0.62, 0.72]});
  box(s, 0.55, 5.85, 12.25, 1.0, {fill: {color: 'F7F6FB'}});
  T(s, 'НАШ ПОДХОД — ГИБРИД', {x: 0.8, y: 5.95, w: 4, h: 0.3, fontSize: 11, bold: true, color: V});
  T(s, 'Каскад только для фундамента (хостинг → API → схема БД), дальше Agile-итерации по модулю, IPMA — для ролей и компетенций. Чисто каскадный план не подошёл: требования менялись, вход переделывали 3 раза, бота заменили сайтом.',
    {x: 0.8, y: 6.25, w: 11.8, h: 0.55, fontSize: 12.5, valign: 'top'});
}

// 4 ---------- ключевые управленческие решения
{
  const s = slide('Ключевые управленческие решения', 'Каждое решение — ответ на конкретный повод; даты из истории проекта');
  const ev = [['06.10', 'Старт: Telegram-бот', 'Анонимный чат с подбором по интересам'],
    ['Октябрь', 'Переезд на сайт', 'API на Railway, сайт на Vercel, вход по почте'],
    ['Ноябрь', 'Volume для базы', 'Повод: база стиралась при каждом деплое (риск R1)'],
    ['7–17.11', 'Спринт для клиента', 'Summit Seekers: демо 14.11, оценка 6/10'],
    ['20.11', 'Бот удалён', 'Клиент заплатил 20 000 ₸ за инструменты клуба, а не за чат'],
    ['22.11', 'Учебный план AlmaU', '25 специальностей, 229 дисциплин из файлов вуза'],
    ['23–24.11', 'Система клубов', 'Кабинет организатора, запись, явка, письма'],
    ['12–14.12', 'Продажи на сайте', 'Билеты и тарифы, заказы со статусами, рассылка клубу']];
  const x0 = 1.45, x1 = 11.9, y = 2.85, step = (x1 - x0) / (ev.length - 1);
  s.addShape(P.shapes.LINE, {x: x0, y, w: x1 - x0, h: 0, line: {color: V, width: 3}});
  ev.forEach(([d, h, t], i) => {
    const x = x0 + i * step, upper = i % 2 === 0;
    s.addShape(P.shapes.OVAL, {x: x - 0.14, y: y - 0.14, w: 0.28, h: 0.28, fill: {color: i === 3 ? WARN : V}, line: {color: W, width: 2}});
    T(s, d, {x: x - 0.9, y: upper ? y - 0.52 : y + 0.22, w: 1.8, h: 0.35, fontSize: 13, bold: true, color: V, align: 'center'});
    const by = y + 0.62;
    T(s, h, {x: x - 0.95, y: upper ? 1.42 : by, w: 1.9, h: 0.35, fontSize: 12.5, bold: true, align: 'center'});
    T(s, t, {x: x - 0.95, y: upper ? 1.76 : by + 0.35, w: 1.9, h: 0.55, fontSize: 10.5, color: G, align: 'center', valign: 'top'});
  });
  const dec = [['Роли и доступ', 'Студент, преподаватель, отдел расписания, админ, организатор клуба; сотрудники — по ключу-приглашению'],
    ['Фокус после ретро', 'В спринт — только карточки цели; Doing ≤ 3; демо клиенту на 5-й день'],
    ['Данные — настоящие', 'Расписание из файлов учебного отдела AlmaU; демо-аккаунты не входят в статистику']];
  dec.forEach(([h, t], i) => {
    const x = 0.55 + i * 4.12;
    box(s, x, 4.7, 3.95, 2.1, {fill: {color: 'F7F6FB'}});
    T(s, h, {x: x + 0.2, y: 4.85, w: 3.6, h: 0.4, fontSize: 15, bold: true, color: V});
    T(s, t, {x: x + 0.2, y: 5.3, w: 3.6, h: 1.4, fontSize: 13, valign: 'top'});
  });
}

// 5 ---------- WBS и план коммуникаций
{
  const s = slide('Планирование: WBS и план коммуникаций', '7 пакетов работ, 26 результатов; полная схема — на слайде WBS Блока 3', 'РО3 · план');
  const pk = [['1', 'Ядро Telegram-бота', 'Дияр', '5B31BD'], ['2', 'Чат на сайте', 'Хамит, Абулхаир', '0F766E'], ['3', 'Афиша и клубы', 'Абулхаир, Диас', 'B45309'],
    ['4', 'Учёба и экзамены', 'Хамит, Диас', '1D4ED8'], ['5', 'Партнёр Summit Seekers', 'Абулхаир', 'BE123C'], ['6', 'Инфраструктура и качество', 'Хамит, Абулхаир', '047857'], ['7', 'Управление проектом', 'вся команда', '374151']];
  box(s, 2.0, 1.5, 3.2, 0.5, {fill: {color: V}, line: {color: V}});
  T(s, '0. Платформа Pople', {x: 2.0, y: 1.5, w: 3.2, h: 0.5, fontSize: 14, bold: true, color: W, align: 'center', valign: 'middle'});
  s.addShape(P.shapes.LINE, {x: 0.8, y: 2.0, w: 0, h: 4.7, line: {color: LINE, width: 2}});
  s.addShape(P.shapes.LINE, {x: 0.8, y: 2.0, w: 1.2, h: 0, line: {color: LINE, width: 2}});
  pk.forEach(([k, nm, o, c], i) => {
    const y = 2.2 + i * 0.66;
    s.addShape(P.shapes.LINE, {x: 0.8, y: y + 0.27, w: 0.3, h: 0, line: {color: LINE, width: 2}});
    box(s, 1.1, y, 5.1, 0.55, {line: {color: c, width: 1.5}});
    s.addShape(P.shapes.RECTANGLE, {x: 1.1, y, w: 0.5, h: 0.55, fill: {color: c}, line: {color: c}});
    T(s, k, {x: 1.1, y, w: 0.5, h: 0.55, fontSize: 15, bold: true, color: W, align: 'center', valign: 'middle'});
    T(s, nm, {x: 1.75, y, w: 2.6, h: 0.55, fontSize: 13, bold: true, valign: 'middle'});
    T(s, o, {x: 4.3, y, w: 1.8, h: 0.55, fontSize: 11.5, color: G, valign: 'middle', align: 'right'});
  });
  T(s, 'ПЛАН КОММУНИКАЦИЙ', {x: 6.8, y: 1.5, w: 6, h: 0.35, fontSize: 12, bold: true, color: V});
  const rows = [['Кто', 'Канал', 'Факт'],
    ['Клиент Summit Seekers (Ильяс)', 'Демо в конце спринта → после ретро на 5-й день', 'Демо 14.11, оценка 6/10'],
    ['Клубы-партнёры', 'Страница клуба, кабинет организатора, письма, рассылка в чате клуба', 'Рассылка 14.12: 5 участников зарегистрировались'],
    ['Преподаватель курса', 'Документы и защита каждого этапа', 'Блоки 1–3 и итоговый экзамен'],
    ['Команда', 'Kanban-доска, общий чат, GitHub', 'Ретроспектива спринта'],
    ['Студенты', 'Сайт, формы, письма и уведомления', '≈250 пользователей без демо (19.12)']];
  s.addTable(rows.map((r, i) => r.map(c => ({text: c, options: {bold: i === 0, color: i === 0 ? W : D, fill: {color: i === 0 ? V : (i % 2 ? W : 'F7F6FB')}}}))),
    {x: 6.8, y: 1.9, w: 6.0, colW: [1.85, 2.3, 1.85], fontFace: F, fontSize: 11, border: {type: 'solid', color: LINE, pt: 0.75}, rowH: 0.66, valign: 'middle', margin: 0.06});
}

// 6 ---------- риски
{
  const s = slide('Контроль рисков: реестр R1–R7', 'Вероятность × влияние; заливка — риск сработал в реальном проекте', 'РО3 · контроль');
  const gx = 1.6, gy = 1.75, cw = 1.75, ch = 1.45;
  const lv = ['Низкая', 'Средняя', 'Высокая'];
  for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) {
    const sev = r + c; const fill = sev >= 3 ? 'FDE8EC' : sev === 2 ? 'FEF3E2' : 'EEF7F1';
    s.addShape(P.shapes.RECTANGLE, {x: gx + c * cw, y: gy + (2 - r) * ch, w: cw, h: ch, fill: {color: fill}, line: {color: W, width: 2}});
  }
  lv.forEach((t, i) => {
    T(s, t, {x: gx + i * cw, y: gy + 3 * ch + 0.05, w: cw, h: 0.3, fontSize: 11, color: G, align: 'center'});
    T(s, t, {x: 0.55, y: gy + (2 - i) * ch, w: 1.0, h: ch, fontSize: 11, color: G, align: 'right', valign: 'middle'});
  });
  T(s, 'Вероятность →', {x: gx, y: gy + 3 * ch + 0.35, w: 3 * cw, h: 0.3, fontSize: 12, bold: true, color: G, align: 'center'});
  T(s, 'Влияние ↑', {x: 0.4, y: 1.35, w: 1.5, h: 0.3, fontSize: 12, bold: true, color: G});
  const risks = [['R1', 2, 2, true, 0], ['R2', 1, 2, false, -0.35], ['R4', 0, 2, false, 0], ['R5', 1, 2, false, 0.35], ['R3', 2, 1, true, -0.3], ['R6', 2, 1, false, 0.3], ['R7', 1, 1, false, 0]];
  risks.forEach(([id, p, im, fired, dx]) => {
    const x = gx + p * cw + cw / 2 - 0.3 + dx, y = gy + (2 - im) * ch + ch / 2 - 0.3;
    s.addShape(P.shapes.OVAL, {x, y, w: 0.6, h: 0.6, fill: {color: fired ? BAD : W}, line: {color: BAD, width: 2}});
    T(s, id, {x, y, w: 0.6, h: 0.6, fontSize: 13, bold: true, color: fired ? W : BAD, align: 'center', valign: 'middle'});
  });
  const list = [['R1', 'Потеря данных при обновлении сервера', 'Сработал → Volume на Railway, миграции, резервная копия', true],
    ['R3', 'Требования меняются', 'Сработал → бот удалён, учебный план и клубы через Backlog', true],
    ['R2', 'Злоупотребления в анонимном чате', 'Жалобы, блокировка, автобан, лимиты запросов', false],
    ['R4', 'Утечка персональных данных', 'Хеширование паролей и токенов', false],
    ['R5', 'Срыв интеграции с LMS', 'Расписание взято из файлов учебного отдела', false],
    ['R6', 'Заказчик недоступен', 'Журнал решений, разумные умолчания', false],
    ['R7', 'Команда теряет синхронность', 'Kanban, после ретро Doing ≤ 3', false]];
  list.forEach(([id, r, a, f], i) => {
    const y = 1.55 + i * 0.73;
    T(s, id, {x: 7.25, y, w: 0.6, h: 0.62, fontSize: 14, bold: true, color: f ? BAD : D, valign: 'middle'});
    T(s, [{text: r, options: {bold: true, breakLine: true}}, {text: a, options: {color: f ? BAD : G, fontSize: 11}}], {x: 7.85, y, w: 5.0, h: 0.62, fontSize: 12.5, valign: 'middle'});
  });
  T(s, 'Риски спринта: «продукт не устроит клиента» — сработал (6/10); «срыв сроков из-за роста объёма» — сработал (SOS, панель, страница клуба не успели).',
    {x: 0.55, y: 6.55, w: 12.3, h: 0.45, fontSize: 11.5, color: G, italic: true});
}

// 7 ---------- Kanban и спринт
{
  const s = slide('Мониторинг: Kanban-доска и спринт', 'Цифры — со слайдов Kanban и спринта Блока 3', 'РО3 · мониторинг');
  T(s, 'KANBAN-ДОСКА: 20 КАРТОЧЕК', {x: 0.55, y: 1.5, w: 6, h: 0.35, fontSize: 12, bold: true, color: V});
  const cols = [['Backlog', 4, '9CA3AF'], ['Doing', 2, WARN], ['Review', 2, '1D4ED8'], ['Done', 12, OK]];
  const bw = 0.3;
  cols.forEach(([nm, k, c], i) => {
    const y = 2.0 + i * 0.72;
    T(s, nm, {x: 0.55, y, w: 1.2, h: 0.5, fontSize: 13, bold: true, valign: 'middle'});
    s.addShape(P.shapes.RECTANGLE, {x: 1.8, y: y + 0.08, w: bw * k, h: 0.36, fill: {color: c}, line: {color: c}});
    T(s, String(k), {x: 1.85 + bw * k, y, w: 0.6, h: 0.5, fontSize: 15, bold: true, color: c, valign: 'middle'});
  });
  T(s, 'Правила после ретро: Doing ≤ 3 · новые задачи только через Backlog · каждая карточка Done → коммит и ссылка',
    {x: 0.55, y: 4.95, w: 6.2, h: 0.6, fontSize: 12, color: G});
  T(s, 'СПРИНТ № 1 «ПАРТНЁР SUMMIT SEEKERS» · 7–17.11', {x: 7.0, y: 1.5, w: 6, h: 0.35, fontSize: 12, bold: true, color: V});
  const fun = [['Взяли в спринт', 5, V], ['Дошли до Review', 1, '1D4ED8'], ['Done', 0, BAD]];
  fun.forEach(([t, k, c], i) => {
    const y = 2.0 + i * 0.72;
    T(s, t, {x: 7.0, y, w: 2.0, h: 0.5, fontSize: 13, bold: true, valign: 'middle'});
    if (k) s.addShape(P.shapes.RECTANGLE, {x: 9.05, y: y + 0.08, w: 0.6 * k, h: 0.36, fill: {color: c}, line: {color: c}});
    T(s, String(k), {x: 9.1 + 0.6 * k, y, w: 0.6, h: 0.5, fontSize: 15, bold: true, color: c, valign: 'middle'});
  });
  box(s, 7.0, 4.25, 5.8, 0.75, {fill: {color: 'FFF7ED'}, line: {color: 'F5C98B'}});
  T(s, [{text: 'Демо клиенту 14.11: ', options: {bold: true}}, {text: '6 / 10 — «продукт сырой»'}], {x: 7.2, y: 4.25, w: 5.5, h: 0.75, fontSize: 15, valign: 'middle'});
  const retro = [['Помогло', 'Чёткая цель от клуба; общий бэкенд бота и сайта', OK], ['Мешало', 'Учебный модуль параллельно; до Review дошла 1 карточка из 5', BAD], ['Меняем', 'Только карточки цели; Doing ≤ 3; демо клубу на 5-й день', V]];
  retro.forEach(([h, t, c], i) => {
    const x = 0.55 + i * 4.12;
    box(s, x, 5.55, 3.95, 1.3, {line: {color: c, width: 1.5}});
    T(s, h, {x: x + 0.2, y: 5.65, w: 3.6, h: 0.35, fontSize: 14, bold: true, color: c});
    T(s, t, {x: x + 0.2, y: 6.0, w: 3.6, h: 0.8, fontSize: 12.5, valign: 'top'});
  });
}

// 8 ---------- карта компетенций (обзор)
const comp = {
  'Байтерек Дияр': {role: 'Руководитель проекта · владелец продукта', wbs: 'WBS: 1, 7', items: [
    ['Связь с организатором клуба Summit Seekers Ильяс', 'B', '4 / 5', 'Первым клиентом с момента деплоя является он. Учли его просьбы и на основе них разрабатываем платформу.'],
    ['Хостинг в Railway', 'T', '3 / 5', 'Часть деплоя держалась на railway. Первый месяц держался на бесплатной основе но после нужно было оплатить чтобы он работал дальше. Появились изменения в бюджете'],
    ['Установление сроков', 'C', '4 / 5', 'Еженедельно устанавливаю дедлайны для новых задач. Делаю спринты в случае если мы не успеваем к еженедельному отчету по IT стартапу']]},
  'Хасанов Хамит': {role: 'Разработка · бэкенд и хостинг', wbs: 'WBS: 2, 4, 6, 7', items: [
    ['Пуш сервера и контроль', 'T', '5 / 5', 'Проект не мог работать без сервера, и при подключении и пуша были частые падения сервера с некоторыми потерями данных, все это сейчас исправлено и работает без нареканий и проблем'],
    ['Создание расписания занятий для студентов', 'T', '4 / 5', 'По началу проект основывался только на анонимные знакомства, общения. Сейчас же мы интегрируем наш проект с университетом где студенты могут общаться, получать оценки, смотреть свое расписание занятий и т.д'],
    ['SSL-сертификат', 'T', '4 / 5', 'Не было защиты у сайта, могли взломать сайт и данные студентов могли утечь. Сейчас создали защиту которая шифрует данные между сайтом и пользователями.']]},
  'Зейнула Абулхаир': {role: 'Исследование пользователей и пилот', wbs: 'WBS: 2, 3, 5, 6, 7', items: [
    ['Проведение соц.опросов', 'C', '5 / 5', 'Проект на каждом этапе должен получать фидбек от клиентской базы. Основная клиентская база являются студенты и клубы, с ними были проведение интервью, опросы и мини диалоги в которых мы выяснили почему студенты не ходят на события клубов а так же примерно поняли приемлемые цены для клубов.'],
    ['Недельный пилот', 'T', '3.5 / 5', 'На данный момент запустить пробную бету на неделю в нашей голове является хорошо развивающейся идеей и дорабатывается ведь по сути это первый пробный запуск и к нему нужно подойти ответственно и с умом дабы минимизировать операционные и репутационные риски.']]},
  'Рыскали Диас': {role: 'Тестирование и связь с партнёрами · с 26.11', wbs: 'WBS: 3, 4, 7', items: [
    ['Качество', 'T', '3 / 5', 'Я присоединился к проекту 26.11 тестирование пока не начато. Мой план пройти сценарий показа на телефоне и на компьютере, записать каждую ошибку и передать команде до защиты чтобы сайт не подвел на показе'],
    ['Стейкхолдеры', 'C', '2 / 5', 'Заявки клубов Remus, MOF и Hunters оставил заявку в «Кабинете клуба» но я пока не успел им ответить. Скоро свяжусь с каждым клубом и отвечу на заявки. А после ближайшего события клуба спрошу у участников как все прошло и передам отзывы команде']]},
};
const catColor = c => c === 'T' ? CT : c === 'B' ? CB : c === 'C' ? CC : '9CA3AF';
{
  const s = slide('Карта компетенций IPMA', 'Роль, пакеты WBS и выбранные компетенции каждого участника (из карт Блока 2)', 'РО2 · компетенции');
  Object.entries(comp).forEach(([nm, p], i) => {
    const x = 0.55 + i * 3.1, w = 2.95;
    box(s, x, 1.5, w, 5.15, {fill: {color: 'FBFAFE'}});
    T(s, nm, {x: x + 0.2, y: 1.62, w: w - 0.4, h: 0.45, fontSize: 17, bold: true, color: V});
    T(s, p.role, {x: x + 0.2, y: 2.07, w: w - 0.4, h: 0.55, fontSize: 11.5, color: G, valign: 'top'});
    T(s, p.wbs, {x: x + 0.2, y: 2.62, w: w - 0.4, h: 0.3, fontSize: 11, bold: true, color: D});
    p.items.forEach(([c, cat, sc], j) => {
      const y = 3.05 + j * 1.18;
      box(s, x + 0.15, y, w - 0.3, 1.05, {line: {color: catColor(cat), width: 1.5}});
      s.addShape(P.shapes.RECTANGLE, {x: x + 0.15, y, w: 0.42, h: 1.05, fill: {color: catColor(cat)}, line: {color: catColor(cat)}});
      T(s, cat, {x: x + 0.15, y, w: 0.42, h: 1.05, fontSize: 15, bold: true, color: W, align: 'center', valign: 'middle'});
      T(s, c, {x: x + 0.66, y: y + 0.06, w: w - 0.9, h: 0.62, fontSize: 11.5, bold: true, valign: 'top'});
      T(s, 'самооценка ' + sc, {x: x + 0.66, y: y + 0.7, w: w - 0.9, h: 0.3, fontSize: 11, color: G});
    });
  });
  T(s, [{text: 'T', options: {bold: true, color: CT}}, {text: ' — технические    '}, {text: 'B', options: {bold: true, color: CB}}, {text: ' — поведенческие    '},
    {text: 'C', options: {bold: true, color: CC}}, {text: ' — контекстуальные (в ICB 4.0: Practice, People, Perspective)'}],
  {x: 0.55, y: 6.7, w: 12.3, h: 0.3, fontSize: 11.5, color: G});
}

// 9–10 ---------- индивидуальный вклад (Таблица 2)
function contribSlide(names, startNo) {
  const s = slide('Индивидуальный вклад: ' + names.map(x => x.split(' ')[1]).join(' и '), 'Таблица 2 · «Проявление компетенции» и самооценку заполнили участники сами (Блок 2)', 'РО2 · вклад');
  const head = ['№', 'Участник', 'Компетенция IPMA', 'Кат.', 'Проявление компетенции в проекте', 'Само-\nоценка', 'Коммент.\nпреподавателя'];
  const rows = [head.map(h => ({text: h, options: {bold: true, color: W, fill: {color: V}}}))];
  let k = startNo;
  names.forEach(nm => comp[nm].items.forEach(([c, cat, sc, txt]) => {
    rows.push([String(k++), nm, c, {text: cat, options: {bold: true, color: catColor(cat), align: 'center'}}, txt, {text: sc, options: {align: 'center'}}, '']
      .map(v => typeof v === 'string' ? {text: v} : v));
  }));
  s.addTable(rows, {x: 0.55, y: 1.5, w: 12.25, colW: [0.4, 1.1, 2.1, 0.5, 5.85, 0.85, 1.45], fontFace: F, fontSize: 12.5,
    border: {type: 'solid', color: LINE, pt: 0.75}, valign: 'middle', margin: 0.06, autoPage: false});
}
contribSlide(['Байтерек Дияр', 'Хасанов Хамит'], 1);
contribSlide(['Зейнула Абулхаир', 'Рыскали Диас'], 7);

// 11 ---------- результаты и эффекты
{
  const s = slide('Результаты и эффекты', 'Официальный запуск, первый платящий клиент и пилот; данные на 14–19.12.2026');
  const kpi = [['20 000 ₸', 'первая выручка: Summit Seekers оплатил подключение клуба', OK], ['≈250', 'пользователей на сайте без демо-аккаунтов (19.12, «Админка»)', OK],
    ['5', 'участников Summit Seekers зарегистрировались после рассылки 14.12', OK], ['8 из 10', 'студентов пилота подтвердили «Приду»', V],
    ['151', 'автотест, проверка на каждый коммит в GitHub', V], ['6 / 10', 'оценка клиента на демо 14.11', WARN]];
  kpi.forEach(([b, l, c], i) => num(s, 0.55 + (i % 2) * 2.85, 1.5 + Math.floor(i / 2) * 1.55, 2.7, b, l, c));
  T(s, 'Билеты через сайт пока не продавались: первые 5 покупателей — на поход Summit Seekers. Демо-аккаунты в цифры не входят.', {x: 0.55, y: 6.2, w: 5.6, h: 0.6, fontSize: 11.5, color: G, italic: true});
  const pics = [['01-home-1920.png', 'Главная: билет за 3 клика', 1920 / 1080], ['06-pricing-1920.png', 'Тарифы для клубов', 1920 / 1080],
    ['05-cabinet-orders-1920.png', 'Кабинет клуба: заказы (тестовый)', 1920 / 1080], ['02-tickets-390.png', 'Билеты на телефоне', 390 / 844]];
  pics.forEach(([f, cap, ratio], i) => {
    const x = 6.45 + (i % 2) * 3.25, y = 1.5 + Math.floor(i / 2) * 2.62, w = 3.1, h = 2.0;
    s.addImage({path: SCR + f, x, y, w, h, sizing: {type: 'cover', w, h}});
    s.addShape(P.shapes.RECTANGLE, {x, y, w, h, fill: {type: 'none'}, line: {color: LINE, width: 1}});
    T(s, cap, {x, y: y + 2.03, w, h: 0.3, fontSize: 11, color: G});
  });
  T(s, 'Скриншоты сайта, 13–14.12.2026', {x: 6.45, y: 6.75, w: 6.3, h: 0.25, fontSize: 9.5, color: G, italic: true});
}

// 12 ---------- рекомендации и ИИ
{
  const s = slide('Рекомендации по развитию', 'Из плана команды и решений ретроспективы');
  const recs = [['Сейчас', 'Ближайшие шаги', ['Первые продажи: поход Summit Seekers, 5 покупателей', 'Реквизиты Kaspi на сервере, онлайн-оплата после ИП', 'Удалить демо-аккаунты', 'Регистрация только с почтой вуза'], V],
    ['Для клубов', 'Summit Seekers и партнёры', ['Первый клуб на тарифе «Клуб» 5 000 ₸ в месяц', 'Комиссия 3–5% с проданного билета', 'QR-билеты на входе', 'SOS и напоминания о походах — долг спринта'], WARN],
    ['Дальше', 'Масштаб', ['Свой домен (pople.kz)', 'PostgreSQL вместо SQLite', 'Другие вузы: свой админ у каждого', 'Казахский язык, учебные группы'], OK]];
  recs.forEach(([h, sub, items, c], i) => {
    const x = 0.55 + i * 4.12;
    box(s, x, 1.5, 3.95, 3.85, {line: {color: c, width: 1.5}});
    s.addShape(P.shapes.RECTANGLE, {x, y: 1.5, w: 3.95, h: 0.12, fill: {color: c}, line: {color: c}});
    T(s, h, {x: x + 0.25, y: 1.72, w: 3.5, h: 0.42, fontSize: 18, bold: true, color: c});
    T(s, sub, {x: x + 0.25, y: 2.12, w: 3.5, h: 0.32, fontSize: 12, color: G});
    T(s, items.map(t => ({text: t, options: {bullet: {indent: 14}, breakLine: true, paraSpaceAfter: 6}})), {x: x + 0.25, y: 2.6, w: 3.5, h: 2.7, fontSize: 14, valign: 'top'});
  });
  box(s, 0.55, 5.55, 12.25, 1.35, {fill: {color: 'F7F6FB'}});
  T(s, 'AI TRANSPARENCY', {x: 0.8, y: 5.65, w: 4, h: 0.3, fontSize: 11, bold: true, color: V});
  T(s, 'Инструмент: Claude Code (Anthropic). Использовали для кода платформы, разбора файлов расписания, оформления слайдов и сбора фактов из репозитория. Аналитические разделы записки, «Проявление компетенции» и самооценка — ответы команды; ИИ только оформил их, без новых выводов. Результаты ИИ проверяли и правили Хасанов Хамит и Байтерек Дияр. Подробно — раздел о прозрачности в аналитической записке.',
    {x: 0.8, y: 5.95, w: 11.8, h: 0.9, fontSize: 12, valign: 'top'});
}

P.writeFile({fileName: process.argv[2] || 'deck.pptx'}).then(f => console.log('ok', f));
