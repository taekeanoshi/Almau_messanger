"""CORS: сайт на Vercel должен получать ответы API, даже если CORS_ORIGIN на сервере задан старый."""
import asyncio

from aiohttp.test_utils import TestClient, TestServer

from bot.api import build_app
from bot.config import BASE_DIR
from bot.content import Content
from bot.db import Database

SITE = "https://almau-messenger.vercel.app"
OLD = "https://almaumessanger-site.vercel.app"


def check(cors, cases):
    async def go():
        app = build_app(Database(":memory:"), Content(BASE_DIR / "site" / "data"), cors_origin=cors)
        async with TestClient(TestServer(app)) as client:
            for origin, method, expected in cases:
                resp = await client.request(method, "/health", headers={"Origin": origin})
                got = resp.headers.get("Access-Control-Allow-Origin")
                assert (got == expected) if expected else (got != origin), (origin, method, got)
                if cors != "*":
                    assert resp.headers.get("Vary") == "Origin"
    asyncio.run(go())


def test_site_is_allowed_even_with_old_origin():
    check(OLD, [(SITE, "GET", SITE), (SITE, "OPTIONS", SITE), (OLD, "GET", OLD),
                ("https://evil.example", "GET", None)])


def test_comma_separated_list():
    check("https://a.example, https://b.example/",
          [("https://b.example", "GET", "https://b.example"), ("https://a.example", "OPTIONS", "https://a.example"),
           (SITE, "GET", SITE), ("https://c.example", "GET", None)])


def test_star_stays_star():
    check("*", [("https://any.example", "GET", "*")])
