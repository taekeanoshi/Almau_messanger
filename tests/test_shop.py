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
from bot.shop import parse_price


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
            org = await _login(client, "summit.demo@example.com", "PopleClub2026")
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
            org = await _login(client, "summit.demo@example.com", "PopleClub2026")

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
        client, _ = make()
        async with client:
            cat = await (await client.get("/api/shop/catalog")).json()
            summit = next(t for t in cat["tickets"] if t["event"]["club"] == "summit")
            first = await _buy(client, summit["id"])
            evil = await _buy(client, summit["id"], qty=1, name='=HYPERLINK("http://evil.example";"клик")',
                              phone="8 701 555 12 34")
            org = await _login(client, "summit.demo@example.com", "PopleClub2026")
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
            assert by_number[evil][3].startswith("'=HYPERLINK") and good[4] == "'+7 701 555 12 34"
            assert not any(cell[:1] in ("=", "+", "-", "@") for r in rows for cell in r)
    run(go())
