"""Writes the four html files: the overview and the map, in both languages.

    python3 scripts/pages.py
"""
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SITE = "https://eye.tripolilabs.com/"
WORDS = {
    "en": ("Eye in orbit", "How Tripoli, Lebanon is doing, seen from space: brown water, fires, night lights, lost green and heat. Checked every day, free to download.", "Map"),
    "ar": ("طرابلس من الفضاء", "كيف حال طرابلس كما تُرى من الفضاء: المياه البنّية والحرائق وأضواء الليل والأخضر الذي اختفى والحرارة. نتابعها كل يوم، والبيانات متاحة للجميع.", "الخريطة"),
}
PAGE = """<!doctype html>
<html lang="{lang}" dir="{dir}">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
    <meta name="theme-color" content="#0c2231" />
    <title>{title}</title>
    <meta name="description" content="{text}" />
    <link vite-ignore rel="canonical" href="{site}{path}" />
    <link vite-ignore rel="alternate" hreflang="en" href="{site}{en}" />
    <link vite-ignore rel="alternate" hreflang="ar" href="{site}{ar}" />
    <link rel="icon" href="/favicon.svg" type="image/svg+xml" />
    <link rel="icon" href="/favicon.ico" sizes="32x32" />
    <link rel="apple-touch-icon" href="/apple-touch-icon.png" />
    <link vite-ignore rel="alternate" type="application/atom+xml" title="{name}" href="{site}data/alerts/{lang}.xml" />
    <meta property="og:type" content="website" />
    <meta property="og:title" content="{title}" />
    <meta property="og:description" content="{text}" />
    <meta property="og:url" content="{site}{path}" />
    <meta property="og:image" content="{site}share.jpg" />
    <meta property="og:image:width" content="1200" />
    <meta property="og:image:height" content="630" />
    <meta name="twitter:card" content="summary_large_image" />
  </head>
  <body>
    <div id="app"></div>
    <script type="module" src="/src/{script}.ts"></script>
  </body>
</html>
"""
for lang, (name, text, word) in WORDS.items():
    for page, script in (("", "overview"), ("map/", "main")):
        path = ("ar/" if lang == "ar" else "") + page
        out = ROOT / path / "index.html"
        out.parent.mkdir(parents=True, exist_ok=True)
        out.write_text(PAGE.format(lang=lang, name=name, dir="rtl" if lang == "ar" else "ltr", title=f"{word} | {name}" if page else name, text=text,
                                   site=SITE, path=path, en=page, ar="ar/" + page, script=script))
