"""Продажи: каталог, заказ билета и тарифа, статусы, опрос после покупки, метрики."""
import asyncio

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
