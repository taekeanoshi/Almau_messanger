"""Продажи Pople: билеты на платные события клубов и тарифы для клубов.

Путь покупки: товар → форма заказа → оплата (перевод на Kaspi или на месте) → страница заказа
со статусом → письмо покупателю и уведомление владельцу. Статусы заказа:
new (новый) → paid (оплачен) → done (выполнен), либо cancelled (отменён).

Онлайн-эквайринга пока нет (нужен ИП): покупатель переводит деньги на Kaspi по реквизитам из
переменных окружения и нажимает «Я оплатил(а)», администратор сверяет перевод и ставит «оплачен».
Организатор клуба видит заказы на билеты своих событий в кабинете (/api/organizer/orders), может
отметить оплату и выгрузить список в CSV; тарифы и заказы других клубов ему не видны.
Когда появится Kaspi Pay или CloudPayments, меняется только способ оплаты — заказы и статусы те же.

Переменные окружения:
  KASPI_PHONE, KASPI_RECEIVER  — номер и имя получателя перевода (без них Kaspi не предлагается)
  KASPI_PAY_URL                — ссылка на оплату Kaspi Pay, если есть магазин
  ORDERS_EMAIL                 — куда слать письма о новых заказах владельцу
  TELEGRAM_BOT_TOKEN, TELEGRAM_CHAT_ID — уведомления владельцу в Telegram
"""
import asyncio
import csv
import hashlib
import html
import io
import logging
import os
import re
import secrets
import sqlite3
from datetime import datetime, time, timedelta, timezone

import aiohttp
from aiohttp import web

from bot.clubs import _organizer_club
from bot.db import Database
from bot.hikes import TZ, now as hikes_now
from bot.ratelimit import client_ip, enforce
from bot.web_chat import _bearer_token, read_json_body, require_session

logger = logging.getLogger(__name__)

SITE_URL = os.getenv("SITE_URL", "https://almau-messenger.vercel.app").rstrip("/")
STATUSES = ("new", "paid", "done", "cancelled")
STATUS_NAMES = {"new": "новый", "paid": "оплачен", "done": "выполнен", "cancelled": "отменён"}
PAYMENT_METHODS = ("kaspi", "onsite")
PAYMENT_NAMES = {"kaspi": "Kaspi", "onsite": "на месте"}
# Что пишем покупателю, когда статус заказа меняют админ или организатор клуба.
STATUS_MESSAGES = {"paid": "Оплата получена, заказ подтверждён.",
                   "done": "Заказ выполнен. Спасибо, что выбрали Pople! "
                           "Оцените покупку от 1 до 5 на странице заказа — это займёт 10 секунд.",
                   "cancelled": "Заказ отменён."}
CSV_FORMULA_START = ("=", "+", "-", "@", "\t", "\r")
MAX_QTY = 10
# Лимиты с запасом на общий Wi-Fi вуза: у всей аудитории один внешний адрес.
ORDERS_PER_IP = (60, 60 * 60)          # не больше 60 заказов в час с одного IP
FEEDBACK_PER_IP = (200, 60 * 60)
TRACK_PER_IP = (120, 60)
STUDENT_ANSWER_MAX = 500               # длина ответа на вопрос формы /feedback

PLANS = [
    {"slug": "plan-club", "title": "Тариф «Клуб»", "price_kzt": 5000,
     "description": "На месяц: кабинет организатора, запись с лимитом мест и листом ожидания, "
                    "письмо участникам за сутки «Приду / Не смогу», отметка явки, выгрузка в CSV."},
    {"slug": "plan-partner", "title": "Тариф «Партнёр»", "price_kzt": 10000,
     "description": "Всё из тарифа «Клуб» и своя страница клуба на Pople, заявки на билеты "
                    "из формы клуба, место в разделе «Партнёры» и отчёт по явке за месяц."},
]

SCHEMA = """
CREATE TABLE IF NOT EXISTS products (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    slug        TEXT NOT NULL UNIQUE,
    kind        TEXT NOT NULL,                 -- 'ticket' | 'plan'
    title       TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    price_kzt   INTEGER NOT NULL,
    hike_id     TEXT,                          -- для билета: событие клуба (таблица hikes)
    club_id     TEXT,
    active      INTEGER NOT NULL DEFAULT 1,
    created_at  TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS orders (
    id             INTEGER PRIMARY KEY AUTOINCREMENT,
    number         TEXT NOT NULL UNIQUE,
    token_hash     TEXT NOT NULL,              -- ссылка на заказ без входа: /order/<номер>?t=<токен>
    user_id        INTEGER,
    name           TEXT NOT NULL,
    phone          TEXT NOT NULL,
    email          TEXT NOT NULL DEFAULT '',
    comment        TEXT NOT NULL DEFAULT '',
    payment_method TEXT NOT NULL,
    status         TEXT NOT NULL DEFAULT 'new',
    total_kzt      INTEGER NOT NULL,
    src            TEXT NOT NULL DEFAULT '',
    created_at     TEXT NOT NULL,
    client_paid_at TEXT,
    paid_at        TEXT,
    done_at        TEXT,
    cancelled_at   TEXT
);
CREATE TABLE IF NOT EXISTS order_items (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    order_id   INTEGER NOT NULL,
    product_id INTEGER NOT NULL,
    title      TEXT NOT NULL,
    price_kzt  INTEGER NOT NULL,
    qty        INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS feedback (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    kind       TEXT NOT NULL,                  -- 'order' (опрос после покупки) | 'contact' (обратная связь)
                                               -- | 'student' (отзыв о платформе со страницы /feedback)
    order_id   INTEGER,
    user_id    INTEGER,
    rating     INTEGER,
    name       TEXT NOT NULL DEFAULT '',
    contact    TEXT NOT NULL DEFAULT '',
    message    TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS page_views (
    day     TEXT NOT NULL,
    visitor TEXT NOT NULL,                     -- обезличенный хеш, не IP
    PRIMARY KEY (day, visitor)
);
CREATE INDEX IF NOT EXISTS idx_orders_status ON orders(status);
CREATE INDEX IF NOT EXISTS idx_order_items_order ON order_items(order_id);
"""

PRICE_RE = re.compile(r"\d[\d\s ]*")
VISITOR_RE = re.compile(r"^[A-Za-z0-9_-]{16,64}$")
PHONE_PLAIN_RE = re.compile(r"^\+[0-9 ()-]+$")
EMAIL_RE = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")


def _stamp() -> str:
    return hikes_now().isoformat(timespec="seconds")


def parse_price(text: str) -> int | None:
    """«3 000 ₸» → 3000; «Бесплатно», «Уточняется» → None."""
    m = PRICE_RE.search(text or "")
    if not m:
        return None
    value = int(re.sub(r"\D", "", m.group()))
    return value if value > 0 else None


def hash_token(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


def payment_config() -> dict:
    phone, receiver, url = (os.getenv(k, "").strip() for k in ("KASPI_PHONE", "KASPI_RECEIVER", "KASPI_PAY_URL"))
    kaspi = {"phone": phone, "receiver": receiver, "pay_url": url} if (phone or url) else None
    return {"kaspi": kaspi, "onsite": True}


class Shop:
    def __init__(self, conn: sqlite3.Connection) -> None:
        self.conn = conn
        conn.executescript(SCHEMA)

    # ---------- товары ----------
    def sync_products(self, hikes) -> None:
        """Тарифы — постоянные товары; билеты — по одному на каждое будущее платное событие клуба."""
        stamp = _stamp()
        with self.conn:
            for p in PLANS:
                self.conn.execute(
                    """INSERT INTO products (slug, kind, title, description, price_kzt, active, created_at)
                       VALUES (?, 'plan', ?, ?, ?, 1, ?)
                       ON CONFLICT(slug) DO UPDATE SET title = excluded.title, description = excluded.description,
                                                       price_kzt = excluded.price_kzt, active = 1""",
                    (p["slug"], p["title"], p["description"], p["price_kzt"], stamp))
            live = set()
            for h in hikes.upcoming():
                price = parse_price(h.price)
                if price is None or h.status != "open":
                    continue
                slug = f"ticket-{h.id}"
                live.add(slug)
                self.conn.execute(
                    """INSERT INTO products (slug, kind, title, description, price_kzt, hike_id, club_id, active, created_at)
                       VALUES (?, 'ticket', ?, ?, ?, ?, ?, 1, ?)
                       ON CONFLICT(slug) DO UPDATE SET title = excluded.title, description = excluded.description,
                                                       price_kzt = excluded.price_kzt, active = 1""",
                    (slug, f"Билет: {h.title}", h.route, price, h.id, h.club_id, stamp))
            for row in self.conn.execute("SELECT slug FROM products WHERE kind = 'ticket' AND active = 1").fetchall():
                if row["slug"] not in live:
                    self.conn.execute("UPDATE products SET active = 0 WHERE slug = ?", (row["slug"],))

    def product(self, product_id: int) -> sqlite3.Row | None:
        return self.conn.execute("SELECT * FROM products WHERE id = ?", (product_id,)).fetchone()

    def product_by_slug(self, slug: str) -> sqlite3.Row | None:
        return self.conn.execute("SELECT * FROM products WHERE slug = ?", (slug,)).fetchone()

    def active_products(self, kind: str | None = None) -> list[sqlite3.Row]:
        if kind:
            return self.conn.execute("SELECT * FROM products WHERE active = 1 AND kind = ? ORDER BY price_kzt, id",
                                     (kind,)).fetchall()
        return self.conn.execute("SELECT * FROM products WHERE active = 1 ORDER BY kind, price_kzt, id").fetchall()

    def tickets_sold(self, product_id: int) -> int:
        row = self.conn.execute(
            """SELECT COALESCE(SUM(i.qty), 0) FROM order_items i JOIN orders o ON o.id = i.order_id
               WHERE i.product_id = ? AND o.status != 'cancelled'""", (product_id,)).fetchone()
        return int(row[0])

    # ---------- заказы ----------
    def _new_number(self) -> str:
        for _ in range(20):
            number = f"P-{hikes_now():%y%m}-{secrets.randbelow(9000) + 1000}"
            if not self.conn.execute("SELECT 1 FROM orders WHERE number = ?", (number,)).fetchone():
                return number
        raise RuntimeError("не удалось подобрать номер заказа")

    def create_order(self, *, product: sqlite3.Row, qty: int, name: str, phone: str, email: str,
                     payment_method: str, comment: str = "", user_id: int | None = None, src: str = "") -> tuple[sqlite3.Row, str]:
        token = secrets.token_urlsafe(18)
        number = self._new_number()
        total = product["price_kzt"] * qty
        with self.conn:
            cur = self.conn.execute(
                """INSERT INTO orders (number, token_hash, user_id, name, phone, email, comment, payment_method,
                                       status, total_kzt, src, created_at)
                   VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'new', ?, ?, ?)""",
                (number, hash_token(token), user_id, name, phone, email, comment, payment_method, total, src, _stamp()))
            self.conn.execute("INSERT INTO order_items (order_id, product_id, title, price_kzt, qty) VALUES (?, ?, ?, ?, ?)",
                              (cur.lastrowid, product["id"], product["title"], product["price_kzt"], qty))
        return self.order(number), token

    def order(self, number: str) -> sqlite3.Row | None:
        return self.conn.execute("SELECT * FROM orders WHERE number = ?", (number,)).fetchone()

    def items(self, order_id: int) -> list[sqlite3.Row]:
        return self.conn.execute(
            """SELECT i.*, p.kind, p.hike_id, p.club_id FROM order_items i LEFT JOIN products p ON p.id = i.product_id
               WHERE i.order_id = ? ORDER BY i.id""", (order_id,)).fetchall()

    def set_status(self, number: str, status: str) -> sqlite3.Row | None:
        column = {"paid": "paid_at", "done": "done_at", "cancelled": "cancelled_at"}.get(status)
        with self.conn:
            if column:
                self.conn.execute(f"UPDATE orders SET status = ?, {column} = COALESCE({column}, ?) WHERE number = ?",
                                  (status, _stamp(), number))
            else:
                self.conn.execute("UPDATE orders SET status = ? WHERE number = ?", (status, number))
        return self.order(number)

    def mark_client_paid(self, number: str) -> None:
        with self.conn:
            self.conn.execute("UPDATE orders SET client_paid_at = COALESCE(client_paid_at, ?) WHERE number = ?",
                              (_stamp(), number))

    def list_orders(self, status: str = "", limit: int = 200) -> list[sqlite3.Row]:
        if status:
            return self.conn.execute("SELECT * FROM orders WHERE status = ? ORDER BY id DESC LIMIT ?",
                                     (status, limit)).fetchall()
        return self.conn.execute("SELECT * FROM orders ORDER BY id DESC LIMIT ?", (limit,)).fetchall()

    def club_orders(self, club_id: str, number: str = "", limit: int = 500) -> list[sqlite3.Row]:
        """Заказы на билеты событий клуба, по строке на заказ. Тарифы (kind = 'plan') сюда не попадают.
        number — только этот заказ: так проверяется, что заказ принадлежит клубу."""
        return self.conn.execute(
            """SELECT o.*, SUM(i.qty) AS qty, SUM(i.qty * i.price_kzt) AS club_total_kzt,
                      MIN(i.title) AS item_title, MIN(p.hike_id) AS hike_id
               FROM orders o JOIN order_items i ON i.order_id = o.id JOIN products p ON p.id = i.product_id
               WHERE p.kind = 'ticket' AND p.club_id = ? AND (? = '' OR o.number = ?)
               GROUP BY o.id ORDER BY o.id DESC LIMIT ?""", (club_id, number, number, limit)).fetchall()

    # ---------- отзывы и посещения ----------
    def add_feedback(self, *, kind: str, rating: int | None = None, message: str = "", name: str = "",
                     contact: str = "", order_id: int | None = None, user_id: int | None = None) -> int:
        with self.conn:
            cur = self.conn.execute(
                """INSERT INTO feedback (kind, order_id, user_id, rating, name, contact, message, created_at)
                   VALUES (?, ?, ?, ?, ?, ?, ?, ?)""",
                (kind, order_id, user_id, rating, name, contact, message, _stamp()))
        return cur.lastrowid

    def order_feedback(self, order_id: int) -> sqlite3.Row | None:
        return self.conn.execute("SELECT * FROM feedback WHERE kind = 'order' AND order_id = ? ORDER BY id DESC LIMIT 1",
                                 (order_id,)).fetchone()

    def track(self, visitor: str) -> None:
        with self.conn:
            self.conn.execute("INSERT OR IGNORE INTO page_views (day, visitor) VALUES (?, ?)",
                              (hikes_now().date().isoformat(), visitor))

    def metrics(self, days: int = 30) -> dict:
        """Цифры за последние days дней, считая сегодня. Проценты считаются только при ненулевом знаменателе."""
        today = hikes_now().date()
        first = today - timedelta(days=days - 1)
        since = first.isoformat()
        # web_users.created_at хранится в UTC, остальное — по времени Алматы: начало периода переводим в UTC
        since_utc = datetime.combine(first, time.min, TZ).astimezone(timezone.utc).isoformat(timespec="seconds")
        q = lambda sql, *a: self.conn.execute(sql, a).fetchone()[0] or 0
        # Доля не бывает больше 100%: счётчик посещений режут блокировщики, а заказы считаются все.
        pct = lambda part, whole: min(100.0, round(part / whole * 100, 1)) if whole else 0.0
        visitors = q("SELECT COUNT(*) FROM page_views WHERE day >= ?", since)
        signups = q("SELECT COUNT(*) FROM web_users WHERE is_demo = 0 AND created_at >= ?", since_utc)
        orders = q("SELECT COUNT(*) FROM orders WHERE substr(created_at, 1, 10) >= ?", since)
        # Для доли от посетителей считаем покупателей, а не заказы: один человек может оформить несколько заказов.
        buyers = q("SELECT COUNT(DISTINCT phone) FROM orders WHERE substr(created_at, 1, 10) >= ?", since)
        paid_buyers = q("SELECT COUNT(DISTINCT phone) FROM orders WHERE status IN ('paid', 'done') "
                        "AND substr(created_at, 1, 10) >= ?", since)
        paid = q("SELECT COUNT(*) FROM orders WHERE status IN ('paid', 'done') AND substr(created_at, 1, 10) >= ?", since)
        revenue = q("SELECT SUM(total_kzt) FROM orders WHERE status IN ('paid', 'done') AND substr(created_at, 1, 10) >= ?", since)
        rating = self.conn.execute("SELECT AVG(rating), COUNT(rating) FROM feedback WHERE rating IS NOT NULL "
                                   "AND substr(created_at, 1, 10) >= ?", (since,)).fetchone()
        by_day = []
        for i in range(days - 1, -1, -1):
            day = (today - timedelta(days=i)).isoformat()
            by_day.append({
                "day": day,
                "visitors": q("SELECT COUNT(*) FROM page_views WHERE day = ?", day),
                "orders": q("SELECT COUNT(*) FROM orders WHERE substr(created_at, 1, 10) = ?", day),
            })
        return {
            "days": days, "since": since, "until": today.isoformat(),
            "visitors": visitors, "signups": signups, "orders": orders, "paid_orders": paid, "revenue_kzt": revenue,
            "avg_check_kzt": round(revenue / paid) if paid else 0,
            "buyers": buyers,
            "conversion_pct": pct(buyers, visitors),         # посетитель → покупатель с заказом
            "paid_conversion_pct": pct(paid, orders),         # заказ → оплата
            "visit_paid_pct": pct(paid_buyers, visitors),     # посетитель → покупатель с оплаченным заказом
            "rating_avg": round(rating[0], 2) if rating[0] is not None else None, "rating_count": rating[1],
            "status_counts": {s: q("SELECT COUNT(*) FROM orders WHERE status = ?", s) for s in STATUSES},
            "by_day": by_day,
        }


# ---------- письма и уведомления ----------

def _queue_email_to(db: Database, to_email: str, subject: str, lines: list[str], button: tuple[str, str] | None = None) -> None:
    if not to_email or to_email.endswith("@example.com"):
        return
    body = "".join(f"<p>{html.escape(line)}</p>" for line in lines)
    if button:
        body += (f'<p><a href="{html.escape(button[1])}" style="display:inline-block;padding:12px 20px;background:#1f5e4a;'
                 f'color:#fff;border-radius:10px;text-decoration:none;font-weight:700">{html.escape(button[0])}</a></p>')
    page = (f'<div style="font-family:Arial,sans-serif;font-size:16px;line-height:1.5;color:#1d1b17">{body}'
            f'<p style="color:#6b655a;font-size:13px">Pople — студенческая платформа AlmaU.</p></div>')
    with db.conn:
        db.conn.execute("INSERT INTO email_outbox (to_email, subject, html, created_at) VALUES (?, ?, ?, ?)",
                        (to_email, subject[:150], page, _stamp()))


async def _telegram(text: str) -> None:
    token, chat = os.getenv("TELEGRAM_BOT_TOKEN", ""), os.getenv("TELEGRAM_CHAT_ID", "")
    if not token or not chat:
        return
    try:
        async with aiohttp.ClientSession() as session:
            await session.post(f"https://api.telegram.org/bot{token}/sendMessage", json={"chat_id": chat, "text": text},
                               timeout=aiohttp.ClientTimeout(total=10))
    except Exception as exc:   # уведомление владельцу не должно ломать заказ
        logger.warning("Telegram-уведомление не ушло: %s", exc)


def notify_owner(db: Database, subject: str, lines: list[str]) -> None:
    owner = os.getenv("ORDERS_EMAIL", "").strip()
    if owner:
        _queue_email_to(db, owner, subject, lines, ("Открыть заказы", SITE_URL + "/admin"))
    try:
        asyncio.get_running_loop().create_task(_telegram(subject + "\n" + "\n".join(lines)))
    except RuntimeError:
        pass


def order_link(number: str, token: str) -> str:
    return f"{SITE_URL}/order/{number}?t={token}"


def _money(v: int) -> str:
    return f"{v:,}".replace(",", " ") + " ₸"


# ---------- HTTP ----------

def _optional_user(request: web.Request) -> int | None:
    token = _bearer_token(request)
    return request.app["db"].web_session_user(token) if token else None


def _require_admin(request: web.Request) -> int:
    user_id = require_session(request)
    row = request.app["db"].get_web_user(user_id)
    if row is None or row["role"] != "admin":
        raise web.HTTPForbidden(reason="admin role required")
    return user_id


def _hike_info(db: Database, hike_id: str | None) -> dict | None:
    h = db.hikes.get(hike_id) if hike_id else None
    if h is None:
        return None
    going, _ = db.hikes.counts(h.id)
    return {"id": h.id, "title": h.title, "start": h.start_at, "club": h.club_id, "kind": h.kind,
            "meeting_point": h.meeting_point, "capacity": h.capacity, "going": going}


def _public_product(db: Database, shop: Shop, p: sqlite3.Row) -> dict:
    out = {"id": p["id"], "slug": p["slug"], "kind": p["kind"], "title": p["title"],
           "description": p["description"], "price_kzt": p["price_kzt"], "active": bool(p["active"])}
    if p["kind"] == "ticket":
        event = _hike_info(db, p["hike_id"])
        out["event"] = event
        if event:
            out["left"] = max(0, event["capacity"] - event["going"] - shop.tickets_sold(p["id"]))
    return out


def _public_order(db: Database, shop: Shop, o: sqlite3.Row) -> dict:
    items = shop.items(o["id"])
    fb = shop.order_feedback(o["id"])
    return {
        "number": o["number"], "status": o["status"], "status_name": STATUS_NAMES[o["status"]],
        "total_kzt": o["total_kzt"], "payment_method": o["payment_method"], "name": o["name"],
        "phone": o["phone"], "email": o["email"], "created_at": o["created_at"],
        "client_paid": bool(o["client_paid_at"]),
        "items": [{"title": i["title"], "price_kzt": i["price_kzt"], "qty": i["qty"], "kind": i["kind"],
                   "event": _hike_info(db, i["hike_id"])} for i in items],
        "feedback": {"rating": fb["rating"], "message": fb["message"]} if fb else None,
        "payment": payment_config(),
    }


def _order_by_token(request: web.Request, number: str, token: str) -> sqlite3.Row:
    shop: Shop = request.app["shop"]
    order = shop.order(number)
    if order is None or not token or not secrets.compare_digest(order["token_hash"], hash_token(token)):
        raise web.HTTPNotFound(reason="order not found")
    return order


async def catalog(request: web.Request) -> web.Response:
    db: Database = request.app["db"]
    shop: Shop = request.app["shop"]
    shop.sync_products(db.hikes)
    products = [_public_product(db, shop, p) for p in shop.active_products()]
    return web.json_response({
        "plans": [p for p in products if p["kind"] == "plan"],
        "tickets": sorted([p for p in products if p["kind"] == "ticket"], key=lambda p: (p.get("event") or {}).get("start", "")),
        "payment": payment_config(),
    })


async def get_product(request: web.Request) -> web.Response:
    db: Database = request.app["db"]
    shop: Shop = request.app["shop"]
    shop.sync_products(db.hikes)
    key = request.match_info["product"]
    p = shop.product(int(key)) if key.isdigit() else shop.product_by_slug(key)
    if p is None:
        raise web.HTTPNotFound(reason="product not found")
    return web.json_response({"product": _public_product(db, shop, p), "payment": payment_config()})


def _field(data: dict, key: str, limit: int) -> str:
    return re.sub(r"\s+", " ", str(data.get(key, "") or "")).strip()[:limit]


async def create_order(request: web.Request) -> web.Response:
    db: Database = request.app["db"]
    shop: Shop = request.app["shop"]
    data = await read_json_body(request)
    if data.get("website"):                      # honeypot: поле скрыто, люди его не заполняют
        raise web.HTTPBadRequest(reason="spam")
    enforce(request, f"orders-ip:{client_ip(request)}", *ORDERS_PER_IP)

    errors = {}
    try:
        product = shop.product(int(data.get("product_id")))
    except (TypeError, ValueError, OverflowError):
        product = None
    if product is None or not product["active"]:
        raise web.HTTPNotFound(reason="product not found")
    try:
        qty = int(data.get("qty", 1))
    except (TypeError, ValueError, OverflowError):
        qty = 0
    if product["kind"] == "plan":
        qty = 1
    if not 1 <= qty <= MAX_QTY:
        errors["qty"] = f"от 1 до {MAX_QTY}"
    name, phone = _field(data, "name", 80), _field(data, "phone", 20)
    email, comment = _field(data, "email", 120).lower(), _field(data, "comment", 500)
    method = _field(data, "payment_method", 10)
    if len(name) < 2:
        errors["name"] = "укажите имя"
    digits = re.sub(r"\D", "", phone)
    if not phone.startswith("+"):               # «8 700 111 22 33» и «700 111 22 33» — тот же номер, что +7 700 111 22 33
        if len(digits) == 11 and digits[0] == "8":
            digits = "7" + digits[1:]
        elif len(digits) == 10:
            digits = "7" + digits
    if not 10 <= len(digits) <= 12:
        errors["phone"] = "телефон в формате +7 700 123 45 67"
    if email and not EMAIL_RE.match(email):
        errors["email"] = "проверьте почту"
    if method not in PAYMENT_METHODS or (method == "kaspi" and payment_config()["kaspi"] is None):
        errors["payment_method"] = "выберите способ оплаты"
    if data.get("consent") is not True:
        errors["consent"] = "нужно согласие с офертой и обработкой данных"
    if product["kind"] == "ticket" and "qty" not in errors:
        left = _public_product(db, shop, product).get("left", 0)
        if qty > left:
            errors["qty"] = f"осталось мест: {left}"
    if errors:
        return web.json_response({"ok": False, "errors": errors}, status=400)

    user_id = _optional_user(request)
    order, token = shop.create_order(product=product, qty=qty, name=name, phone="+" + digits if not phone.startswith("+") else phone,
                                     email=email, payment_method=method, comment=comment, user_id=user_id,
                                     src=_field(data, "src", 40))
    link = order_link(order["number"], token)
    pay_line = ("Оплата: перевод на Kaspi — реквизиты на странице заказа." if method == "kaspi"
                else "Оплата на месте" + (" при входе на событие." if product["kind"] == "ticket" else " — менеджер свяжется для счёта."))
    _queue_email_to(db, email, f"Заказ {order['number']} принят — Pople",
                    [f"{name}, спасибо! Заказ {order['number']} принят.",
                     f"{product['title']} × {qty} = {_money(order['total_kzt'])}.", pay_line,
                     "Статус заказа и оплата — по ссылке ниже. Сохраните её."], ("Открыть заказ", link))
    notify_owner(db, f"Новый заказ {order['number']} на {_money(order['total_kzt'])}",
                 [f"{product['title']} × {qty}", f"{name}, {order['phone']}, {email or 'без почты'}",
                  f"Оплата: {'Kaspi' if method == 'kaspi' else 'на месте'}"])
    return web.json_response({"ok": True, "number": order["number"], "token": token,
                              "order": _public_order(db, shop, order)}, status=201)


async def view_order(request: web.Request) -> web.Response:
    order = _order_by_token(request, request.match_info["number"], request.query.get("t", ""))
    return web.json_response({"order": _public_order(request.app["db"], request.app["shop"], order)})


async def order_paid(request: web.Request) -> web.Response:
    data = await read_json_body(request)
    order = _order_by_token(request, request.match_info["number"], str(data.get("t", "")))
    shop: Shop = request.app["shop"]
    if order["status"] != "new":
        raise web.HTTPConflict(reason="order is not new")
    shop.mark_client_paid(order["number"])
    notify_owner(request.app["db"], f"Покупатель отметил оплату: заказ {order['number']}",
                 [f"Сумма {_money(order['total_kzt'])}. Сверьте перевод в Kaspi и поставьте статус «оплачен»."])
    return web.json_response({"order": _public_order(request.app["db"], shop, shop.order(order["number"]))})


async def order_cancel(request: web.Request) -> web.Response:
    data = await read_json_body(request)
    order = _order_by_token(request, request.match_info["number"], str(data.get("t", "")))
    shop: Shop = request.app["shop"]
    if order["status"] != "new":
        raise web.HTTPConflict(reason="only a new order can be cancelled by the buyer")
    shop.set_status(order["number"], "cancelled")
    notify_owner(request.app["db"], f"Покупатель отменил заказ {order['number']}", [f"Сумма {_money(order['total_kzt'])}."])
    return web.json_response({"order": _public_order(request.app["db"], shop, shop.order(order["number"]))})


async def post_feedback(request: web.Request) -> web.Response:
    data = await read_json_body(request)
    if data.get("website"):
        raise web.HTTPBadRequest(reason="spam")
    enforce(request, f"feedback-ip:{client_ip(request)}", *FEEDBACK_PER_IP)
    shop: Shop = request.app["shop"]
    message = _field(data, "message", 1000)
    number = _field(data, "order", 20)
    errors = {}
    if number:
        order = _order_by_token(request, number, str(data.get("t", "")))
        try:
            rating = int(data.get("rating"))
        except (TypeError, ValueError, OverflowError):
            rating = 0
        if not 1 <= rating <= 5:
            return web.json_response({"ok": False, "errors": {"rating": "поставьте оценку от 1 до 5"}}, status=400)
        shop.add_feedback(kind="order", rating=rating, message=message, order_id=order["id"], user_id=order["user_id"],
                          name=order["name"], contact=order["phone"])
        return web.json_response({"ok": True}, status=201)
    if data.get("kind") == "student":
        # Отзыв о платформе со страницы /feedback: оценка обязательна, ответы и имя — по желанию.
        # user_id не сохраняем: на странице обещано, что отзыв к аккаунту не привязывается.
        try:
            rating = int(data.get("rating"))
        except (TypeError, ValueError, OverflowError):
            rating = 0
        if not 1 <= rating <= 5:
            return web.json_response({"ok": False, "errors": {"rating": "поставьте оценку от 1 до 5"}}, status=400)
        answers = {"liked": str(data.get("liked", "") or ""), "blockers": str(data.get("blockers", "") or "")}
        for key, text in answers.items():
            if len(text.strip()) > STUDENT_ANSWER_MAX:
                errors[key] = f"не длиннее {STUDENT_ANSWER_MAX} знаков"
        if errors:
            return web.json_response({"ok": False, "errors": errors}, status=400)
        liked, blockers = _field(answers, "liked", STUDENT_ANSWER_MAX), _field(answers, "blockers", STUDENT_ANSWER_MAX)
        parts = [f"{label}: {text}" for label, text in (("Понравилось", liked), ("Мешает", blockers)) if text]
        name = _field(data, "name", 80)
        shop.add_feedback(kind="student", rating=rating, message="\n".join(parts), name=name)
        notify_owner(request.app["db"], "Новый отзыв о Pople", [f"Оценка {rating} из 5" + (f", {name}" if name else ""), *parts])
        return web.json_response({"ok": True}, status=201)
    name, contact = _field(data, "name", 80), _field(data, "contact", 120)
    if len(name) < 2:
        errors["name"] = "укажите имя"
    if len(contact) < 5:
        errors["contact"] = "телефон, почта или ник в Telegram"
    if len(message) < 5:
        errors["message"] = "напишите пару слов"
    if data.get("consent") is not True:
        errors["consent"] = "нужно согласие на обработку данных"
    if errors:
        return web.json_response({"ok": False, "errors": errors}, status=400)
    shop.add_feedback(kind="contact", message=message, name=name, contact=contact, user_id=_optional_user(request))
    notify_owner(request.app["db"], "Новое сообщение с сайта", [f"{name}, {contact}", message])
    return web.json_response({"ok": True}, status=201)


async def track(request: web.Request) -> web.Response:
    """Посетитель — случайная метка, которую сайт хранит в браузере (не cookie). Так люди за одним Wi-Fi
    не склеиваются в одного. Старые вкладки без метки считаем по-прежнему: адрес и браузер. В базу идёт только хеш."""
    enforce(request, f"track-ip:{client_ip(request)}", *TRACK_PER_IP)
    day = hikes_now().date().isoformat()
    try:
        data = await request.json() if request.can_read_body else {}
    except ValueError:
        data = {}
    vid = data.get("v") if isinstance(data, dict) else None
    if isinstance(vid, str) and VISITOR_RE.match(vid):
        raw = f"v|{vid}|{day}"
    else:
        raw = f"{client_ip(request)}|{request.headers.get('User-Agent', '')}|{day}"
    request.app["shop"].track(hashlib.sha256(raw.encode()).hexdigest()[:20])
    return web.json_response({"ok": True})


async def admin_orders(request: web.Request) -> web.Response:
    _require_admin(request)
    db: Database = request.app["db"]
    shop: Shop = request.app["shop"]
    status = request.query.get("status", "")
    if status and status not in STATUSES:
        raise web.HTTPBadRequest(reason="unknown status")
    out = []
    for o in shop.list_orders(status):
        item = _public_order(db, shop, o)
        item["comment"] = o["comment"]
        out.append(item)
    return web.json_response({"orders": out})


def change_status(db: Database, shop: Shop, number: str, status: str) -> sqlite3.Row:
    """Меняет статус заказа и ставит письмо покупателю в очередь. Одна логика для админа и организатора клуба."""
    order = shop.set_status(number, status)
    if status in STATUS_MESSAGES:
        _queue_email_to(db, order["email"], f"Заказ {number}: {STATUS_NAMES[status]} — Pople",
                        [f"{order['name']}, {STATUS_MESSAGES[status]}", f"Сумма: {_money(order['total_kzt'])}."])
    return order


async def admin_set_status(request: web.Request) -> web.Response:
    _require_admin(request)
    db: Database = request.app["db"]
    shop: Shop = request.app["shop"]
    data = await read_json_body(request)
    number, status = _field(data, "number", 20), _field(data, "status", 12)
    if status not in STATUSES:
        raise web.HTTPBadRequest(reason="unknown status")
    if shop.order(number) is None:
        raise web.HTTPNotFound(reason="order not found")
    order = change_status(db, shop, number, status)
    return web.json_response({"order": _public_order(db, shop, order)})


# ---------- заказы клуба в кабинете организатора ----------

def demo_limited(user) -> bool:
    """Демо-организатор с паролем по умолчанию: пароль лежит в открытом репозитории, под ним может войти кто угодно.
    Такой вход не видит телефоны покупателей целиком и не отмечает оплату. Свой пароль (DEMO_LOGIN_PASSWORD) снимает ограничение."""
    return bool(user["is_demo"]) and not os.getenv("DEMO_LOGIN_PASSWORD", "")


def mask_phone(phone: str) -> str:
    """«+7 701 555 12 34» → «+7 701 ••• •• 34»: видно, что телефон есть, но позвонить по нему нельзя."""
    keep_head, total, seen, out = 4, len(re.sub(r"\D", "", phone)), 0, []
    for ch in phone:
        if ch.isdigit():
            seen += 1
            out.append(ch if seen <= keep_head or seen > total - 2 else "•")
        else:
            out.append(ch)
    return "".join(out)


def _club_order(db: Database, o: sqlite3.Row, limited: bool = False) -> dict:
    """Заказ глазами организатора: только то, что нужно на входе. Почту и комментарий покупателя не отдаём.
    can_mark_paid — может ли этот вход отметить оплату: только оплату на месте (перевод на Kaspi идёт на счёт
    платформы, его сверяет админ) и не из общедоступного демо-входа."""
    event = _hike_info(db, o["hike_id"])
    return {
        "number": o["number"], "name": o["name"], "phone": mask_phone(o["phone"]) if limited else o["phone"], "qty": o["qty"],
        "can_mark_paid": o["status"] == "new" and o["payment_method"] == "onsite" and not limited,
        "total_kzt": o["club_total_kzt"], "payment_method": o["payment_method"],
        "status": o["status"], "status_name": STATUS_NAMES[o["status"]],
        "client_paid": bool(o["client_paid_at"]), "created_at": o["created_at"],
        "event": {"id": event["id"], "title": event["title"], "start": event["start"]} if event else None,
        "title": event["title"] if event else o["item_title"],
    }


def csv_phone(phone: str) -> str:
    """Телефон для CSV без «+» в начале: «+77015551234» → «7 701 555 12 34». Иначе защита от формул ставит
    апостроф перед каждым номером, а Excel показывает его как обычный символ."""
    if not PHONE_PLAIN_RE.match(phone):
        return phone
    digits = re.sub(r"\D", "", phone)
    if len(digits) == 11:
        return f"{digits[0]} {digits[1:4]} {digits[4:7]} {digits[7:9]} {digits[9:]}"
    return phone


def csv_cell(value):
    """Текст, который Excel принял бы за формулу (начинается с = + - @), получает апостроф в начале."""
    if isinstance(value, str) and value.startswith(CSV_FORMULA_START):
        return "'" + value
    return value


async def organizer_orders(request: web.Request) -> web.Response:
    """Заказы на билеты событий клуба. ?format=csv — тот же список файлом для Excel."""
    user, club_id = _organizer_club(request)
    db: Database = request.app["db"]
    shop: Shop = request.app["shop"]
    limited = demo_limited(user)
    orders = [_club_order(db, o, limited) for o in shop.club_orders(club_id)]
    if request.query.get("format") == "csv":
        buf = io.StringIO()
        writer = csv.writer(buf, delimiter=";")
        writer.writerow(["Номер", "Дата заказа", "Событие", "Имя", "Телефон", "Количество", "Сумма, ₸", "Оплата", "Статус"])
        for o in orders:
            writer.writerow([csv_cell(v) for v in (
                o["number"], o["created_at"].replace("T", " ")[:16], o["title"], o["name"], csv_phone(o["phone"]), o["qty"],
                o["total_kzt"], PAYMENT_NAMES.get(o["payment_method"], o["payment_method"]), o["status_name"])])
        return web.Response(body=("\ufeff" + buf.getvalue()).encode("utf-8"), content_type="text/csv", charset="utf-8",
                            headers={"Content-Disposition": f'attachment; filename="zakazy-{club_id}.csv"'})
    return web.json_response({"orders": orders, "demo_limited": limited})


async def organizer_order_paid(request: web.Request) -> web.Response:
    """Организатор отмечает оплату на месте для заказа своего клуба. Чужой заказ и заказ тарифа — 404,
    как чужое событие. Перевод на Kaspi идёт на счёт платформы — его подтверждает админ (409).
    Общедоступный демо-вход оплату не отмечает (403): покупателю ушло бы письмо «Оплата получена»."""
    user, club_id = _organizer_club(request)
    if demo_limited(user):
        raise web.HTTPForbidden(reason="demo account cannot mark payment")
    db: Database = request.app["db"]
    shop: Shop = request.app["shop"]
    number = request.match_info["number"]
    found = shop.club_orders(club_id, number=number)
    if not found:
        raise web.HTTPNotFound(reason="order not found")
    if found[0]["status"] != "new":
        raise web.HTTPConflict(reason="order is not new")
    if found[0]["payment_method"] != "onsite":
        raise web.HTTPConflict(reason="kaspi transfer is confirmed by admin")
    change_status(db, shop, number, "paid")
    return web.json_response({"order": _club_order(db, shop.club_orders(club_id, number=number)[0])})


def _decimal(value) -> str:
    """Число для CSV с запятой: так его понимает Excel с русскими настройками."""
    return str(value).replace(".", ",")


def metrics_rows(m: dict) -> list[tuple[str, object]]:
    """Строки выгрузки метрик: название и значение. Тот же состав, что на плитках во вкладке «Метрики»."""
    return [
        ("Уникальные посетители", m["visitors"]),
        ("Регистрации (без демо-аккаунтов)", m["signups"]),
        ("Заказы", m["orders"]),
        ("Оплаченные заказы", m["paid_orders"]),
        ("Выручка, ₸", m["revenue_kzt"]),
        ("Средний чек, ₸", m["avg_check_kzt"]),
        ("Конверсия посещение → заказ, %", _decimal(m["conversion_pct"])),
        ("Конверсия заказ → оплата, %", _decimal(m["paid_conversion_pct"])),
        ("Конверсия посещение → оплата, %", _decimal(m["visit_paid_pct"])),
        ("Средняя оценка (из 5)", "" if m["rating_avg"] is None else _decimal(m["rating_avg"])),
        ("Отзывов с оценкой", m["rating_count"]),
    ]


async def admin_metrics(request: web.Request) -> web.Response:
    _require_admin(request)
    try:
        days = max(1, min(int(request.query.get("days", 30)), 90))
    except ValueError:
        days = 30
    m = request.app["shop"].metrics(days)
    if request.query.get("format") == "csv":
        period = f"{m['since']} — {m['until']} ({days} дн.)"
        buf = io.StringIO()
        writer = csv.writer(buf, delimiter=";")
        writer.writerow(["Метрика", "Значение", "Период"])
        for label, value in metrics_rows(m):
            writer.writerow([label, value, period])
        return web.Response(body=("\ufeff" + buf.getvalue()).encode("utf-8"), content_type="text/csv", charset="utf-8",
                            headers={"Content-Disposition": f'attachment; filename="pople-metrics-{days}d-{m["until"]}.csv"'})
    return web.json_response(m)


async def admin_feedback(request: web.Request) -> web.Response:
    _require_admin(request)
    rows = request.app["shop"].conn.execute(
        """SELECT f.*, o.number FROM feedback f LEFT JOIN orders o ON o.id = f.order_id
           ORDER BY f.id DESC LIMIT 200""").fetchall()
    return web.json_response({"feedback": [{k: r[k] for k in r.keys()} for r in rows]})


def setup_shop(app: web.Application) -> None:
    db: Database = app["db"]
    shop = Shop(db.conn)
    shop.sync_products(db.hikes)
    app["shop"] = shop
    r = app.router
    r.add_get("/api/shop/catalog", catalog)
    r.add_get("/api/shop/products/{product}", get_product)
    r.add_post("/api/shop/orders", create_order)
    r.add_get("/api/shop/orders/{number}", view_order)
    r.add_post("/api/shop/orders/{number}/paid", order_paid)
    r.add_post("/api/shop/orders/{number}/cancel", order_cancel)
    r.add_post("/api/shop/feedback", post_feedback)
    r.add_post("/api/track", track)
    r.add_get("/api/admin/orders", admin_orders)
    r.add_post("/api/admin/orders/status", admin_set_status)
    r.add_get("/api/admin/metrics", admin_metrics)
    r.add_get("/api/admin/feedback", admin_feedback)
    r.add_get("/api/organizer/orders", organizer_orders)
    r.add_post("/api/organizer/orders/{number}/paid", organizer_order_paid)
