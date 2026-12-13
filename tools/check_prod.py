#!/usr/bin/env python3
"""Проверка прода одной командой: отвечает ли API и пускает ли он сайт (CORS).

Запуск из корня репозитория:

    python3 tools/check_prod.py
    python3 tools/check_prod.py --site https://другой-адрес-сайта --api https://другой-адрес-api

Скрипт только читает: два GET-запроса (/api/shop/catalog и /api/events) с заголовком Origin сайта.
Код возврата 0, если оба ответа 200 и Access-Control-Allow-Origin равен адресу сайта или "*";
иначе 1. Нужна только стандартная библиотека Python.
"""
from __future__ import annotations

import argparse
import json
import sys
import urllib.error
import urllib.request

SITE = "https://almau-messenger.vercel.app"
API = "https://almaumessanger-production.up.railway.app"
PATHS = ("/api/shop/catalog", "/api/events")
TIMEOUT = 20


def fetch(url: str, origin: str) -> tuple[int | None, str, bytes, str]:
    """Возвращает (статус, Access-Control-Allow-Origin, тело, текст ошибки)."""
    req = urllib.request.Request(url, headers={"Origin": origin, "Accept": "application/json",
                                               "User-Agent": "check_prod/1.0"})
    try:
        with urllib.request.urlopen(req, timeout=TIMEOUT) as resp:
            return resp.status, resp.headers.get("Access-Control-Allow-Origin", ""), resp.read(), ""
    except urllib.error.HTTPError as exc:  # ответ пришёл, но не 2xx
        return exc.code, exc.headers.get("Access-Control-Allow-Origin", ""), exc.read(), ""
    except (urllib.error.URLError, OSError) as exc:  # нет связи, DNS, TLS, таймаут
        return None, "", b"", str(getattr(exc, "reason", exc))


def main() -> int:
    parser = argparse.ArgumentParser(description="Проверка прода: статус API и CORS для сайта.")
    parser.add_argument("--site", default=SITE, help=f"адрес сайта (Origin), по умолчанию {SITE}")
    parser.add_argument("--api", default=API, help=f"адрес API, по умолчанию {API}")
    args = parser.parse_args()
    site, api = args.site.rstrip("/"), args.api.rstrip("/")

    print(f"Сайт (Origin): {site}")
    print(f"API:           {api}")
    print()

    ok = True
    bodies: dict[str, bytes] = {}
    for path in PATHS:
        status, allow, body, error = fetch(api + path, site)
        if status is None:
            print(f"{path}: нет ответа ({error})  [ОШИБКА]")
            ok = False
            continue
        problems = []
        if status != 200:
            problems.append("статус не 200")
        if allow not in (site, "*"):
            problems.append("CORS не пускает этот сайт")
        verdict = "ОК" if not problems else "ОШИБКА: " + ", ".join(problems)
        print(f"{path}: статус {status}, Access-Control-Allow-Origin: {allow or '(нет заголовка)'}  [{verdict}]")
        if problems:
            ok = False
        if status == 200:
            bodies[path] = body

    print()
    catalog_raw = bodies.get("/api/shop/catalog")
    if catalog_raw is not None:
        try:
            catalog = json.loads(catalog_raw)
            tickets, plans = catalog["tickets"], catalog["plans"]
            kaspi = (catalog.get("payment") or {}).get("kaspi")
        except (ValueError, KeyError, TypeError, AttributeError) as exc:
            print(f"Каталог: ответ не разобрать ({exc.__class__.__name__})  [ОШИБКА]")
            ok = False
        else:
            # Реквизиты Kaspi не печатаем: только включён или нет.
            print(f"Билетов: {len(tickets)}")
            print(f"Тарифов: {len(plans)}")
            print(f"Kaspi:   {'включён' if kaspi else 'выключен (оплата только на месте)'}")
    events_raw = bodies.get("/api/events")
    if events_raw is not None:
        try:
            events = json.loads(events_raw)
            print(f"Событий: {len(events)}")
        except (ValueError, TypeError) as exc:
            print(f"События: ответ не разобрать ({exc.__class__.__name__})  [ОШИБКА]")
            ok = False

    print()
    print("Итог: всё в порядке." if ok else "Итог: есть проблемы, смотрите строки с пометкой ОШИБКА.")
    return 0 if ok else 1


if __name__ == "__main__":
    sys.exit(main())
