"""Продажи: каталог, заказ билета и тарифа, статусы, опрос после покупки, метрики."""
import asyncio
import csv
import io

from aiohttp.test_utils import TestClient, TestServer

from bot.api import build_app
from bot.config import BASE_DIR
from bot.content import Content
from bot.db import Database
from bot.demo_club import seed_demo_club
from bot.demo_people import seed_demo_people
from bot.shop import FEEDBACK_PER_IP, parse_price


def make():
    db = Database(":memory:")
    content = Content(BASE_DIR / "site" / "data")
    seed_demo_people(db, 30)
    seed_demo_club(db)
    return TestClient(TestServer(build_app(db, content, admin_token="tok"))), db


def run(coro):
    return asyncio.run(coro)


def order_body(product_id, **extra):
    body = {"product_id": product_id, "qty": 2, "name": "Айжан Нурланова", "phone": "+7 701 555 12 34",
            "email": "aizhan@uni.kz", "payment_method": "onsite", "consent": True}
    body.update(extra)
    return body


def test_parse_price():
    assert parse_price("3 000 ₸") == 3000 and parse_price("5000") == 5000
    assert parse_price("Бесплатно") is None and parse_price("Уточняется") is None and parse_price("") is None


def test_catalog_has_plans_and_paid_tickets_only():
    async def go():
        client, _ = make()
        async with client:
            cat = await (await client.get("/api/shop/catalog")).json()
            assert [p["price_kzt"] for p in cat["plans"]] == [5000, 10000]
            assert cat["tickets"] and all(t["price_kzt"] > 0 and t["event"] for t in cat["tickets"])
            assert not any("мафия" in t["title"].lower() for t in cat["tickets"])   # бесплатное событие — не товар
            assert cat["payment"]["kaspi"] is None and cat["payment"]["onsite"] is True
    run(go())


def test_order_flow_statuses_feedback_and_metrics(monkeypatch):
    monkeypatch.setenv("KASPI_PHONE", "+7 700 000 00 00")

    async def go():
        client, db = make()
        async with client:
            cat = await (await client.get("/api/shop/catalog")).json()
            ticket = cat["tickets"][0]
            await client.post("/api/track", json={})

            # валидация: ошибки по полям, без согласия заказ не создаётся
            resp = await client.post("/api/shop/orders", json=order_body(ticket["id"], name="", phone="12", consent=False))
            assert resp.status == 400
            assert set((await resp.json())["errors"]) == {"name", "phone", "consent"}
            # honeypot
            assert (await client.post("/api/shop/orders", json=order_body(ticket["id"], website="spam"))).status == 400
            # больше мест, чем есть
            assert (await client.post("/api/shop/orders", json=order_body(ticket["id"], qty=10_000))).status == 400

            resp = await client.post("/api/shop/orders", json=order_body(ticket["id"], payment_method="kaspi"))
            assert resp.status == 201, await resp.text()
            data = await resp.json()
            number, token = data["number"], data["token"]
            assert data["order"]["status"] == "new" and data["order"]["total_kzt"] == ticket["price_kzt"] * 2
            # письмо покупателю в очереди
            assert db.conn.execute("SELECT COUNT(*) FROM email_outbox WHERE to_email = 'aizhan@uni.kz'").fetchone()[0] == 1

            # заказ виден только по ссылке с токеном
            assert (await client.get(f"/api/shop/orders/{number}?t=wrong")).status == 404
            view = await (await client.get(f"/api/shop/orders/{number}?t={token}")).json()
            assert view["order"]["items"][0]["qty"] == 2
            paid = await (await client.post(f"/api/shop/orders/{number}/paid", json={"t": token})).json()
            assert paid["order"]["client_paid"] and paid["order"]["status"] == "new"

            # места уменьшились
            cat2 = await (await client.get("/api/shop/catalog")).json()
            assert next(t for t in cat2["tickets"] if t["id"] == ticket["id"])["left"] == ticket["left"] - 2

            # статусы меняет только админ
            student = await (await client.post("/api/chat/login", json={"email": "student.demo@example.com",
                                                                        "password": "PopleStudent2026"})).json()
            sh = {"Authorization": f"Bearer {student['token']}"}
            assert (await client.post("/api/admin/orders/status", headers=sh, json={"number": number, "status": "paid"})).status == 403
            db.conn.execute("UPDATE web_users SET role = 'admin' WHERE email = 'student.demo@example.com'")
            for status in ("paid", "done"):
                resp = await client.post("/api/admin/orders/status", headers=sh, json={"number": number, "status": status})
                assert (await resp.json())["order"]["status"] == status
            orders = await (await client.get("/api/admin/orders?status=done", headers=sh)).json()
            assert [o["number"] for o in orders["orders"]] == [number]

            # опрос после покупки: оценка обязательна
            assert (await client.post("/api/shop/feedback", json={"order": number, "t": token, "rating": 9})).status == 400
            assert (await client.post("/api/shop/feedback", json={"order": number, "t": token, "rating": 5,
                                                                   "message": "Всё чётко"})).status == 201
            # обратная связь с сайта
            assert (await client.post("/api/shop/feedback", json={"name": "Д", "contact": "", "message": ""})).status == 400
            assert (await client.post("/api/shop/feedback", json={"name": "Дана", "contact": "@dana", "message": "Хотим подключить клуб",
                                                                   "consent": True})).status == 201

            m = await (await client.get("/api/admin/metrics?days=7", headers=sh)).json()
            assert m["orders"] == 1 and m["paid_orders"] == 1 and m["revenue_kzt"] == ticket["price_kzt"] * 2
            assert m["avg_check_kzt"] == ticket["price_kzt"] * 2 and m["visitors"] == 1 and m["conversion_pct"] == 100.0
            assert m["rating_avg"] == 5 and len(m["by_day"]) == 7

            # покупатель может отменить только новый заказ
            assert (await client.post(f"/api/shop/orders/{number}/cancel", json={"t": token})).status == 409
    run(go())


def test_plan_order_is_single_and_kaspi_requires_config():
    async def go():
        client, _ = make()
        async with client:
            plan = (await (await client.get("/api/shop/catalog")).json())["plans"][0]
            resp = await client.post("/api/shop/orders", json=order_body(plan["id"], payment_method="kaspi"))
            assert resp.status == 400 and "payment_method" in (await resp.json())["errors"]
            resp = await client.post("/api/shop/orders", json=order_body(plan["id"], qty=5))
            data = await resp.json()
            assert data["order"]["total_kzt"] == 5000 and data["order"]["items"][0]["qty"] == 1
            resp = await client.post(f"/api/shop/orders/{data['number']}/cancel", json={"t": data["token"]})
            assert (await resp.json())["order"]["status"] == "cancelled"
    run(go())


# ---------- заказы клуба в кабинете организатора ----------

async def _login(client, email, password):
    resp = await client.post("/api/chat/login", json={"email": email, "password": password})
    assert resp.status == 200, await resp.text()
    return {"Authorization": f"Bearer {(await resp.json())['token']}"}


async def _organizer(client, db):
    """Организатор Summit Seekers без ограничений демо-входа — как настоящий организатор клуба."""
    db.conn.execute("UPDATE web_users SET is_demo = 0 WHERE email = 'summit.demo@example.com'")
    return await _login(client, "summit.demo@example.com", "PopleClub2026")


async def _buy(client, product_id, **extra):
    resp = await client.post("/api/shop/orders", json=order_body(product_id, **extra))
    assert resp.status == 201, await resp.text()
    return (await resp.json())["number"]


async def _club_shop(client):
    """Гость покупает билет Summit Seekers, билет Remus и тариф. Возвращает номера заказов и билет Summit."""
    cat = await (await client.get("/api/shop/catalog")).json()
    summit = next(t for t in cat["tickets"] if t["event"]["club"] == "summit")
    remus = next(t for t in cat["tickets"] if t["event"]["club"] == "remus")
    return {"summit": await _buy(client, summit["id"]),
            "remus": await _buy(client, remus["id"], name="Чужой Покупатель", email="other@uni.kz"),
            "plan": await _buy(client, cat["plans"][0]["id"], name="Клубный Тариф")}, summit


def test_organizer_sees_only_own_club_ticket_orders():
    async def go():
        client, db = make()
        async with client:
            numbers, summit = await _club_shop(client)
            org = await _organizer(client, db)
            resp = await client.get("/api/organizer/orders", headers=org)
            assert resp.status == 200, await resp.text()
            orders = (await resp.json())["orders"]
            assert [o["number"] for o in orders] == [numbers["summit"]]      # ни чужого клуба, ни тарифа
            o = orders[0]
            assert o["name"] == "Айжан Нурланова" and o["phone"] == "+7 701 555 12 34" and o["qty"] == 2
            assert o["total_kzt"] == summit["price_kzt"] * 2 and o["payment_method"] == "onsite"
            assert o["status"] == "new" and o["status_name"] == "новый" and o["created_at"]
            assert o["event"]["id"] == summit["event"]["id"] and o["title"] == summit["event"]["title"]
            assert "email" not in o and "comment" not in o

            # организатор другого клуба видит только свой заказ
            uid = db.conn.execute("SELECT id FROM web_users WHERE email = 'summit.demo@example.com'").fetchone()["id"]
            db.set_web_user_role_by_id(uid, "organizer", "remus")
            orders = (await (await client.get("/api/organizer/orders", headers=org)).json())["orders"]
            assert [o["number"] for o in orders] == [numbers["remus"]]
            csv_text = await (await client.get("/api/organizer/orders?format=csv", headers=org)).text()
            assert numbers["remus"] in csv_text and numbers["summit"] not in csv_text

            # админ открывает кабинет любого клуба через ?club=
            db.set_web_user_role_by_id(uid, "admin", "")
            orders = (await (await client.get("/api/organizer/orders?club=summit", headers=org)).json())["orders"]
            assert [o["number"] for o in orders] == [numbers["summit"]]
    run(go())


def test_organizer_marks_payment_only_for_own_club():
    async def go():
        client, db = make()
        async with client:
            numbers, _ = await _club_shop(client)
            org = await _organizer(client, db)

            # чужой заказ и заказ тарифа отметить нельзя, статус не меняется
            for foreign in (numbers["remus"], numbers["plan"], "P-0000-0000"):
                assert (await client.post(f"/api/organizer/orders/{foreign}/paid", headers=org)).status == 404
            assert {r["status"] for r in db.conn.execute("SELECT status FROM orders")} == {"new"}

            before = db.conn.execute("SELECT COUNT(*) FROM email_outbox WHERE to_email = 'aizhan@uni.kz'").fetchone()[0]
            resp = await client.post(f"/api/organizer/orders/{numbers['summit']}/paid", headers=org)
            assert resp.status == 200, await resp.text()
            paid = (await resp.json())["order"]
            assert paid["status"] == "paid" and paid["status_name"] == "оплачен" and paid["number"] == numbers["summit"]
            row = db.conn.execute("SELECT status, paid_at FROM orders WHERE number = ?", (numbers["summit"],)).fetchone()
            assert row["status"] == "paid" and row["paid_at"]
            # покупателю ушло то же письмо, что и при смене статуса админом
            mails = db.conn.execute("SELECT subject, html FROM email_outbox WHERE to_email = 'aizhan@uni.kz'").fetchall()
            assert len(mails) == before + 1 and "оплачен" in mails[-1]["subject"] and "Оплата получена" in mails[-1]["html"]
            # повторно отметить нельзя
            assert (await client.post(f"/api/organizer/orders/{numbers['summit']}/paid", headers=org)).status == 409
            assert db.conn.execute("SELECT status FROM orders WHERE number = ?", (numbers["remus"],)).fetchone()[0] == "new"
    run(go())


def test_organizer_orders_closed_for_student_and_guest():
    async def go():
        client, db = make()
        async with client:
            numbers, _ = await _club_shop(client)
            student = await _login(client, "student.demo@example.com", "PopleStudent2026")
            for headers, status in ((student, 403), ({}, 401), ({"Authorization": "Bearer nope"}, 401)):
                assert (await client.get("/api/organizer/orders", headers=headers)).status == status
                assert (await client.get("/api/organizer/orders?format=csv", headers=headers)).status == status
                assert (await client.get("/api/organizer/orders?club=summit", headers=headers)).status == status
                resp = await client.post(f"/api/organizer/orders/{numbers['summit']}/paid", headers=headers)
                assert resp.status == status
            assert db.conn.execute("SELECT status FROM orders WHERE number = ?", (numbers["summit"],)).fetchone()[0] == "new"
            # организатор без клуба тоже не проходит
            uid = db.conn.execute("SELECT id FROM web_users WHERE email = 'student.demo@example.com'").fetchone()["id"]
            db.set_web_user_role_by_id(uid, "organizer", "")
            assert (await client.get("/api/organizer/orders", headers=student)).status == 403
    run(go())


def test_organizer_orders_csv_opens_in_excel_and_escapes_formulas():
    async def go():
        client, db = make()
        async with client:
            cat = await (await client.get("/api/shop/catalog")).json()
            summit = next(t for t in cat["tickets"] if t["event"]["club"] == "summit")
            first = await _buy(client, summit["id"])
            evil = await _buy(client, summit["id"], qty=1, name='=HYPERLINK("http://evil.example";"клик")',
                              phone="8 701 555 12 34")
            org = await _organizer(client, db)
            resp = await client.get("/api/organizer/orders?format=csv", headers=org)
            assert resp.status == 200 and resp.content_type == "text/csv"
            assert "attachment" in resp.headers["Content-Disposition"] and "zakazy-summit.csv" in resp.headers["Content-Disposition"]
            raw = await resp.read()
            assert raw.startswith(b"\xef\xbb\xbf")                       # BOM: Excel читает как UTF-8
            rows = list(csv.reader(io.StringIO(raw.decode("utf-8-sig")), delimiter=";"))
            assert rows[0] == ["Номер", "Дата заказа", "Событие", "Имя", "Телефон", "Количество", "Сумма, ₸", "Оплата", "Статус"]
            by_number = {r[0]: r for r in rows[1:]}
            assert set(by_number) == {first, evil}
            good = by_number[first]
            assert good[2] == summit["event"]["title"] and good[3] == "Айжан Нурланова" and good[5] == "2"
            assert good[6] == str(summit["price_kzt"] * 2) and good[7] == "на месте" and good[8] == "новый"
            # ни одна ячейка не начинается с символа формулы
            # телефон — без «+» и без апострофа; набранный через 8 сохранён как +7
            assert by_number[evil][3].startswith("'=HYPERLINK") and good[4] == "7 701 555 12 34"
            assert by_number[evil][4] == "7 701 555 12 34"
            assert not any(cell[:1] in ("=", "+", "-", "@") for r in rows for cell in r)
    run(go())


# ---------- метрики к защите и отзывы студентов ----------

async def _as_admin(client, db):
    headers = await _login(client, "student.demo@example.com", "PopleStudent2026")
    db.conn.execute("UPDATE web_users SET role = 'admin' WHERE email = 'student.demo@example.com'")
    return headers


def _real_user(db, email, phone, days_ago=0):
    user_id = db.create_web_user("Алия", "Сейткали", phone, email, "h", "s", "f", "2", "ИТ", "")
    if days_ago:
        db.conn.execute("UPDATE web_users SET created_at = datetime('now', ?) WHERE id = ?", (f"-{days_ago} days", user_id))
    return user_id


def test_metrics_empty_period_has_no_division_by_zero():
    async def go():
        client, db = make()
        async with client:
            admin = await _as_admin(client, db)
            for days in (7, 30, 90):
                m = await (await client.get(f"/api/admin/metrics?days={days}", headers=admin)).json()
                assert m["days"] == days and len(m["by_day"]) == days and m["since"] <= m["until"]
                assert m["visitors"] == m["orders"] == m["paid_orders"] == m["revenue_kzt"] == m["avg_check_kzt"] == 0
                assert m["conversion_pct"] == m["paid_conversion_pct"] == m["visit_paid_pct"] == 0.0
                assert m["rating_avg"] is None and m["rating_count"] == 0
                assert m["signups"] == 0                      # в базе только демо-аккаунты — их не считаем
    run(go())


def test_metrics_period_signups_and_conversion():
    async def go():
        client, db = make()
        async with client:
            admin = await _as_admin(client, db)
            shop = client.app["shop"]
            _real_user(db, "today@uni.kz", "+77011110001")
            _real_user(db, "old@uni.kz", "+77011110002", days_ago=40)
            fresh_demo = _real_user(db, "fresh.demo@uni.kz", "+77011110003")
            db.conn.execute("UPDATE web_users SET is_demo = 1 WHERE id = ?", (fresh_demo,))   # демо в регистрации не идёт
            # четыре посетителя сегодня, один 20 дней назад
            for visitor in "abcd":
                shop.track(visitor)
            db.conn.execute("INSERT INTO page_views (day, visitor) VALUES (date('now', '-20 days'), 'old')")
            # два заказа, один оплачен
            cat = await (await client.get("/api/shop/catalog")).json()
            ticket = cat["tickets"][0]
            first, second = await _buy(client, ticket["id"]), await _buy(client, ticket["id"], phone="+7 702 555 12 34")
            await client.post("/api/admin/orders/status", headers=admin, json={"number": first, "status": "paid"})
            # оценка сегодня и старая оценка, которая в неделю не попадает
            shop.add_feedback(kind="student", rating=4)
            db.conn.execute("INSERT INTO feedback (kind, rating, created_at) VALUES ('student', 1, '2020-01-01T10:00:00+05:00')")

            week = await (await client.get("/api/admin/metrics?days=7", headers=admin)).json()
            assert week["visitors"] == 4 and week["signups"] == 1
            assert week["orders"] == 2 and week["paid_orders"] == 1 and week["revenue_kzt"] == ticket["price_kzt"] * 2
            assert week["conversion_pct"] == 50.0 and week["paid_conversion_pct"] == 50.0 and week["visit_paid_pct"] == 25.0
            assert week["rating_avg"] == 4 and week["rating_count"] == 1
            assert second and week["status_counts"]["new"] == 1

            quarter = await (await client.get("/api/admin/metrics?days=90", headers=admin)).json()
            assert quarter["visitors"] == 5 and quarter["signups"] == 2
            assert quarter["conversion_pct"] == 40.0 and quarter["visit_paid_pct"] == 20.0
            # период зажат в 1..90 дней, мусор в параметре не роняет сервер
            assert (await (await client.get("/api/admin/metrics?days=9999", headers=admin)).json())["days"] == 90
            assert (await (await client.get("/api/admin/metrics?days=abc", headers=admin)).json())["days"] == 30
    run(go())


def test_metrics_csv_download_is_admin_only():
    async def go():
        client, db = make()
        async with client:
            assert (await client.get("/api/admin/metrics?days=7&format=csv")).status == 401
            student = await _login(client, "student.demo@example.com", "PopleStudent2026")
            assert (await client.get("/api/admin/metrics?days=7&format=csv", headers=student)).status == 403
            organizer = await _login(client, "summit.demo@example.com", "PopleClub2026")
            assert (await client.get("/api/admin/metrics?days=7&format=csv", headers=organizer)).status == 403

            db.conn.execute("UPDATE web_users SET role = 'admin' WHERE email = 'student.demo@example.com'")
            client.app["shop"].track("v1")
            client.app["shop"].track("v2")
            client.app["shop"].track("v3")
            ticket = (await (await client.get("/api/shop/catalog")).json())["tickets"][0]
            await _buy(client, ticket["id"])
            resp = await client.get("/api/admin/metrics?days=7&format=csv", headers=student)
            assert resp.status == 200 and resp.content_type == "text/csv"
            assert "pople-metrics-7d-" in resp.headers["Content-Disposition"]
            raw = await resp.read()
            assert raw.startswith(b"\xef\xbb\xbf")                     # BOM: Excel открывает кириллицу без кракозябр
            rows = list(csv.reader(io.StringIO(raw.decode("utf-8-sig")), delimiter=";"))
            assert rows[0] == ["Метрика", "Значение", "Период"]
            values = {r[0]: r[1] for r in rows[1:]}
            assert values["Уникальные посетители"] == "3" and values["Заказы"] == "1" and values["Оплаченные заказы"] == "0"
            assert values["Регистрации (без демо-аккаунтов)"] == "0" and values["Выручка, ₸"] == "0"
            assert values["Конверсия посещение → заказ, %"] == "33,3" and values["Конверсия заказ → оплата, %"] == "0,0"
            assert values["Средняя оценка (из 5)"] == "" and values["Отзывов с оценкой"] == "0"
            m = await (await client.get("/api/admin/metrics?days=7", headers=student)).json()
            assert {r[2] for r in rows[1:]} == {f"{m['since']} — {m['until']} (7 дн.)"}
    run(go())


def test_student_feedback_from_feedback_page():
    async def go():
        client, db = make()
        async with client:
            post = lambda **body: client.post("/api/shop/feedback", json={"kind": "student", **body})
            # оценка обязательна и только от 1 до 5
            for bad in ({}, {"rating": 0}, {"rating": 6}, {"rating": "пять"}):
                resp = await post(liked="Удобная афиша", **bad)
                assert resp.status == 400 and "rating" in (await resp.json())["errors"]
            # слишком длинный ответ не обрезаем молча, а просим сократить
            resp = await post(rating=5, liked="а" * 501, blockers="б" * 501)
            assert resp.status == 400 and set((await resp.json())["errors"]) == {"liked", "blockers"}
            # honeypot
            assert (await post(rating=5, liked="Спам", website="http://spam")).status == 400
            assert db.conn.execute("SELECT COUNT(*) FROM feedback").fetchone()[0] == 0

            # отзыв с именем; вход в аккаунт к отзыву не привязывается
            student = await _login(client, "student.demo@example.com", "PopleStudent2026")
            resp = await client.post("/api/shop/feedback", headers=student, json={
                "kind": "student", "rating": 4, "liked": "  Афиша и запись\nв один клик ", "blockers": "Нет тёмной темы", "name": "Данияр"})
            assert resp.status == 201 and (await resp.json()) == {"ok": True}
            # отзыв без имени и без текста — достаточно оценки
            assert (await post(rating=2)).status == 201
            rows = db.conn.execute("SELECT * FROM feedback ORDER BY id").fetchall()
            assert [r["kind"] for r in rows] == ["student", "student"]
            assert rows[0]["rating"] == 4 and rows[0]["name"] == "Данияр" and rows[0]["user_id"] is None
            assert rows[0]["message"] == "Понравилось: Афиша и запись в один клик\nМешает: Нет тёмной темы"
            assert rows[1]["rating"] == 2 and rows[1]["name"] == "" and rows[1]["message"] == ""

            # админ видит отзывы на вкладке и в средней оценке, остальным вкладка закрыта
            assert (await client.get("/api/admin/feedback")).status == 401
            assert (await client.get("/api/admin/feedback", headers=student)).status == 403
            db.conn.execute("UPDATE web_users SET role = 'admin' WHERE email = 'student.demo@example.com'")
            listed = (await (await client.get("/api/admin/feedback", headers=student)).json())["feedback"]
            assert [(f["kind"], f["rating"]) for f in listed] == [("student", 2), ("student", 4)]
            m = await (await client.get("/api/admin/metrics?days=7", headers=student)).json()
            assert m["rating_avg"] == 3 and m["rating_count"] == 2
    run(go())


def test_student_feedback_shares_rate_limit_with_other_feedback():
    async def go():
        client, _ = make()
        async with client:
            statuses = [(await client.post("/api/shop/feedback", json={"kind": "student", "rating": 5})).status for _ in range(FEEDBACK_PER_IP[0] + 1)]
            assert statuses == [201] * FEEDBACK_PER_IP[0] + [429]
            # лимит общий с формой контактов: с этого адреса больше не принимаем ничего
            resp = await client.post("/api/shop/feedback", json={"name": "Дана", "contact": "@dana", "message": "Привет, команда",
                                                                 "consent": True})
            assert resp.status == 429
    run(go())


# ---------- находки ревью перед экзаменом ----------

def test_demo_organizer_sees_masked_phones_and_cannot_mark_payment(monkeypatch):
    """Пароль демо-организатора лежит в открытом репозитории: под ним не видны телефоны и нельзя отметить оплату."""
    monkeypatch.delenv("DEMO_LOGIN_PASSWORD", raising=False)

    async def go():
        client, db = make()
        async with client:
            numbers, _ = await _club_shop(client)
            demo = await _login(client, "summit.demo@example.com", "PopleClub2026")
            body = await (await client.get("/api/organizer/orders", headers=demo)).json()
            o = body["orders"][0]
            assert body["demo_limited"] is True and o["phone"] == "+7 701 ••• •• 34" and o["can_mark_paid"] is False
            csv_text = await (await client.get("/api/organizer/orders?format=csv", headers=demo)).text()
            assert "555" not in csv_text and "7 701 ••• •• 34" in csv_text
            mails = db.conn.execute("SELECT COUNT(*) FROM email_outbox").fetchone()[0]
            assert (await client.post(f"/api/organizer/orders/{numbers['summit']}/paid", headers=demo)).status == 403
            assert db.conn.execute("SELECT status FROM orders WHERE number = ?", (numbers["summit"],)).fetchone()[0] == "new"
            assert db.conn.execute("SELECT COUNT(*) FROM email_outbox").fetchone()[0] == mails

            # свой пароль на сервере (DEMO_LOGIN_PASSWORD) снимает ограничение
            monkeypatch.setenv("DEMO_LOGIN_PASSWORD", "own-secret")
            body = await (await client.get("/api/organizer/orders", headers=demo)).json()
            assert body["demo_limited"] is False and body["orders"][0]["phone"] == "+7 701 555 12 34"
            assert body["orders"][0]["can_mark_paid"] is True
            assert (await client.post(f"/api/organizer/orders/{numbers['summit']}/paid", headers=demo)).status == 200
    run(go())


def test_organizer_cannot_confirm_kaspi_transfer(monkeypatch):
    """Перевод на Kaspi идёт на счёт платформы: его подтверждает админ, а не организатор клуба."""
    monkeypatch.setenv("KASPI_PHONE", "+7 700 000 00 00")

    async def go():
        client, db = make()
        async with client:
            cat = await (await client.get("/api/shop/catalog")).json()
            summit = next(t for t in cat["tickets"] if t["event"]["club"] == "summit")
            number = await _buy(client, summit["id"], payment_method="kaspi")
            org = await _organizer(client, db)
            o = (await (await client.get("/api/organizer/orders", headers=org)).json())["orders"][0]
            assert o["payment_method"] == "kaspi" and o["can_mark_paid"] is False
            assert (await client.post(f"/api/organizer/orders/{number}/paid", headers=org)).status == 409
            assert db.conn.execute("SELECT status FROM orders WHERE number = ?", (number,)).fetchone()[0] == "new"
            admin = await _as_admin(client, db)
            resp = await client.post("/api/admin/orders/status", headers=admin, json={"number": number, "status": "paid"})
            assert resp.status == 200 and (await resp.json())["order"]["status"] == "paid"
    run(go())


def test_conversion_never_exceeds_100_and_counts_buyers():
    async def go():
        client, db = make()
        async with client:
            admin = await _as_admin(client, db)
            ticket = (await (await client.get("/api/shop/catalog")).json())["tickets"][0]
            client.app["shop"].track("one")
            numbers = [await _buy(client, ticket["id"], qty=1) for _ in range(3)]          # один покупатель, три заказа
            other = await _buy(client, ticket["id"], qty=1, phone="+7 702 000 00 01")      # второй покупатель без посещения
            for number in (numbers[0], other):
                await client.post("/api/admin/orders/status", headers=admin, json={"number": number, "status": "paid"})
            m = await (await client.get("/api/admin/metrics?days=7", headers=admin)).json()
            assert m["visitors"] == 1 and m["orders"] == 4 and m["buyers"] == 2 and m["paid_orders"] == 2
            assert m["conversion_pct"] == 100.0 and m["visit_paid_pct"] == 100.0 and m["paid_conversion_pct"] == 50.0
    run(go())


def test_track_counts_browsers_not_addresses():
    async def go():
        client, db = make()
        async with client:
            count = lambda: db.conn.execute("SELECT COUNT(*) FROM page_views").fetchone()[0]
            headers = {"X-Forwarded-For": "203.0.113.7", "User-Agent": "Same/1.0"}
            for vid in ("a" * 22, "b" * 22, "a" * 22):          # два браузера за одним адресом, один зашёл дважды
                assert (await client.post("/api/track", json={"v": vid}, headers=headers)).status == 200
            assert count() == 2
            # без метки или с мусором вместо неё — как раньше, по адресу и браузеру
            for body in ({}, {"v": "x"}, {"v": 5}):
                assert (await client.post("/api/track", json=body, headers=headers)).status == 200
            assert (await client.post("/api/track", data="не json", headers=headers)).status == 200
            assert count() == 3
    run(go())


def test_orders_survive_broken_numbers_and_shared_wifi():
    async def go():
        client, _ = make()
        async with client:
            ticket = (await (await client.get("/api/shop/catalog")).json())["tickets"][0]
            post = lambda path, raw: client.post(path, data=raw, headers={"Content-Type": "application/json"})
            # Infinity и 1e400 в числовых полях — ошибка в форме, а не 500
            resp = await post("/api/shop/feedback", '{"kind": "student", "rating": Infinity}')
            assert resp.status == 400 and "rating" in (await resp.json())["errors"]
            assert (await post("/api/shop/feedback", '{"kind": "student", "rating": 1e400}')).status == 400
            assert (await post("/api/shop/orders", '{"product_id": Infinity}')).status == 404
            resp = await post("/api/shop/orders", '{"product_id": %d, "qty": Infinity, "name": "Айжан", "phone": "+7 701 555 12 34", '
                                                  '"payment_method": "onsite", "consent": true}' % ticket["id"])
            assert resp.status == 400 and "qty" in (await resp.json())["errors"]
            # аудитория за одним Wi-Fi: больше десяти попыток заказа в час с одного адреса проходят
            for _ in range(12):
                assert (await client.post("/api/shop/orders", json=order_body(ticket["id"], qty=0))).status == 400
            assert (await client.post("/api/shop/orders", json=order_body(ticket["id"], qty=1))).status == 201
    run(go())


def test_phone_typed_with_8_is_saved_as_plus_7():
    async def go():
        client, db = make()
        async with client:
            plan = (await (await client.get("/api/shop/catalog")).json())["plans"][0]
            for typed, saved in (("8 700 111 22 33", "+77001112233"), ("700 111 22 33", "+77001112233"),
                                 ("+7 700 111 22 33", "+7 700 111 22 33"), ("77001112233", "+77001112233")):
                number = await _buy(client, plan["id"], phone=typed)
                assert db.conn.execute("SELECT phone FROM orders WHERE number = ?", (number,)).fetchone()[0] == saved
    run(go())


def test_rolled_demo_event_starts_ticket_sales_from_zero():
    """Демо-событие перенесли на новую дату: заказы на прошедшую дату не занимают места и не выдаются за новые."""
    async def go():
        client, db = make()
        async with client:
            cat = await (await client.get("/api/shop/catalog")).json()
            summit = next(t for t in cat["tickets"] if t["event"]["id"] == "summit-weekend")
            old = await _buy(client, summit["id"], qty=3)
            db.conn.execute("UPDATE hikes SET start_at = '2020-01-04T07:00' WHERE id = 'summit-weekend'")
            db.conn.commit()
            seed_demo_club(db)                                  # перезапуск сервера: дата уезжает вперёд
            cat = await (await client.get("/api/shop/catalog")).json()
            fresh = next(t for t in cat["tickets"] if t["event"]["id"] == "summit-weekend")
            assert fresh["id"] != summit["id"] and fresh["left"] == fresh["event"]["capacity"] - fresh["event"]["going"]
            org = await _organizer(client, db)
            orders = (await (await client.get("/api/organizer/orders", headers=org)).json())["orders"]
            assert [o["number"] for o in orders] == [old] and orders[0]["event"] is None     # заказ остался, без новой даты
            assert orders[0]["title"] == "Билет: Поход выходного дня"
    run(go())
