"""Puts the data bar, the in-page server and the real title into the built index.html."""

import pathlib
import re
import sys

page = pathlib.Path(sys.argv[1])
html = page.read_text()
html = re.sub(r"<title>.*?</title>", "<title>Księgowość: książki jednoosobowej firmy</title>", html)
html = re.sub(r'<meta name="description"[^>]*>', "", html)
html = html.replace(
    "</head>",
    '<meta name="description" content="Podatki, ZUS i terminy jednoosobowej firmy. Dane zostają w Twojej przeglądarce.">\n'
    '<link rel="stylesheet" href="ui.css">\n<link rel="stylesheet" href="site.css">\n<script type="module" src="server.js"></script>\n</head>',
)
html = html.replace("<body>", '<body>\n<div id="bar"><small>Dane tylko w tej przeglądarce</small></div>\n<div id="app"></div>')
page.write_text(html)

# The data bar above the app: Flutter draws into #app instead of the whole page.
boot = page.with_name("flutter_bootstrap.js")
js, count = re.subn(
    r"_flutter\.loader\.load\(\{\s*serviceWorkerSettings:.*?\}\s*\}\);",
    '_flutter.loader.load({config:{hostElement:document.getElementById("app")}});',
    boot.read_text(),
    flags=re.DOTALL,
)
if count != 1:
    sys.exit(f"page.py: {count} Flutter loader calls found, expected 1")
boot.write_text(js)
