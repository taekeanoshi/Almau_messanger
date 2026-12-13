from bot.config import BASE_DIR
from bot.content import Content


def test_site_data_is_valid_for_bot():
    content = Content(BASE_DIR / "site" / "data")
    assert len(content.clubs) >= 10 and len(content.events) >= 10
    for ev in content.events:
        # id попадает в callback_data (лимит Telegram 64 байта) и в ссылку ?start=event_<id>
        assert ev.id.replace("-", "").isalnum() and len(f"buddy:{ev.id}".encode()) <= 64
        assert len(f"event_{ev.id}") <= 64
    assert content.event("halloween").host == "Lumos"


def test_past_events_are_marked_with_until():
    """У ивентов с датой есть поле until (ISO), по нему сайт и API скрывают прошедшие."""
    content = Content(BASE_DIR / "site" / "data")
    dated = [e for e in content.events if e.until]
    assert dated, "ожидаем хотя бы один ивент с until"
    assert all(len(e.until) == 10 and e.until[4] == "-" for e in dated)


SITE = BASE_DIR / "site"
OLD_PALETTE = ("#a78bfa", "#7c3aed", "#8b5cf6", "#5b31bd", "#0b0b0f", "#6d28d9")


def _brand_sources():
    files = [*(BASE_DIR / "bot").glob("*.py"), SITE / "index.html", SITE / "css" / "app.css", SITE / "manifest.json",
             *(SITE / "js").glob("*.js")]
    return [(f, f.read_text(encoding="utf-8")) for f in files]


def test_no_old_palette_and_no_emoji_in_interface():
    """Брендбук: без фиолетовой палитры старого бренда и без эмодзи — значки только из спрайта."""
    import re
    emoji = re.compile("[⌀-⏿①-➿⬀-⯿️\U0001F000-\U0001FAFF]")
    for path, text in _brand_sources():
        low = text.lower()
        assert not [c for c in OLD_PALETTE if c in low], f"старая палитра в {path.name}"
        found = [c for c in emoji.findall(text) if c not in "▾▴"]   # ▾▴ — стрелки раскрытия в CSS
        assert not found, f"эмодзи или символы-значки в {path.name}: {found}"


def test_club_email_button_uses_brand_colors():
    from bot.clubs import _email_html
    page = _email_html("Текст", "event/1")
    assert "background:#1f5e4a;color:#ffffff" in page


def test_every_sitemap_page_has_own_title_and_description():
    """У каждого адреса из sitemap.xml есть запись в PAGE_META (site/js/core.js), заголовки и описания не повторяются."""
    import re
    paths = re.findall(r"<loc>https://[^/]+/([^<]*)</loc>", (SITE / "sitemap.xml").read_text(encoding="utf-8"))
    core = (SITE / "js" / "core.js").read_text(encoding="utf-8")
    block = core[core.index("const PAGE_META = {"):core.index("function setPageMeta")]
    meta = {m[0]: (m[1], m[2]) for m in re.findall(r'^\s+(\w+): \["([^"]+)", "([^"]+)"\],$', block, re.M)}
    pages = [p or "home" for p in paths]
    assert len(pages) >= 18 and not [p for p in pages if p not in meta]
    assert len({meta[p][0] for p in pages}) == len(pages) and len({meta[p][1] for p in pages}) == len(pages)
    index = (SITE / "index.html").read_text(encoding="utf-8")
    assert not [p for p in pages if f'id="p-{p}"' not in index]
    # первый h1 документа — заголовок главной, а не приветствие из кабинета
    assert index.index('id="dash-hello"') > index.index('<div id="home-landing">')
