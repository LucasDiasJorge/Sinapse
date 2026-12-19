"""Refaz os prints do README: carrega a extensão num Chrome sem tela, importa o arquivo de demonstração e fotografa as telas.

    node scripts/demo-data.mjs
    python scripts/demo-screenshots.py extension demo/sinapse-demo.json docs/screenshots

Precisa do Playwright (pip install playwright) e de um Chrome em /usr/bin/google-chrome (ajuste executable_path)."""
import json, sys, tempfile, pathlib
from playwright.sync_api import sync_playwright

EXT = pathlib.Path(sys.argv[1]).resolve()
DEMO = pathlib.Path(sys.argv[2]).resolve()
OUT = pathlib.Path(sys.argv[3]).resolve()
OUT.mkdir(parents=True, exist_ok=True)
data = json.loads(DEMO.read_text())

VIEWS = [  # (arquivo, rota, tema)
    ("painel", "#/painel", "dark"),
    ("biblioteca", "#/biblioteca", "dark"),
    ("grafo", "#/grafo", "dark"),
    ("projetos", "#/projetos", "dark"),
    ("semana", "#/semana", "dark"),
    ("painel-claro", "#/painel", "light"),
]

with sync_playwright() as p, tempfile.TemporaryDirectory() as profile:
    ctx = p.chromium.launch_persistent_context(
        profile,
        executable_path="/usr/bin/google-chrome",
        headless=False,
        viewport={"width": 1440, "height": 900},
        device_scale_factor=1,
        args=["--headless=new", "--no-sandbox", "--disable-gpu",
              f"--disable-extensions-except={EXT}", f"--load-extension={EXT}"],
    )
    sw = ctx.service_workers[0] if ctx.service_workers else ctx.wait_for_event("serviceworker", timeout=20000)
    ext_id = sw.url.split("/")[2]
    page = ctx.new_page()
    base = f"chrome-extension://{ext_id}/app/app.html"
    page.goto(base)
    page.wait_for_timeout(1500)
    result = page.evaluate(
        """async (data) => {
            const { importData } = await import(chrome.runtime.getURL('lib/db.js'));
            return await importData(data, { mode: 'replace' });
        }""", data)
    print("import:", {k: v for k, v in result.items() if v})
    first = data["items"][0]["id"]
    for name, route, theme in VIEWS:
        page.evaluate("t => localStorage.setItem('estudoteca:theme', t)", theme)
        page.evaluate("() => localStorage.setItem('estudoteca:font', 'system')")
        page.goto(base + route)
        page.reload()
        page.wait_for_timeout(2500 if name == "grafo" else 1200)
        page.screenshot(path=str(OUT / f"{name}.png"))
        print("ok", name, page.title())
    page.evaluate("t => localStorage.setItem('estudoteca:theme', t)", "dark")
    page.evaluate("() => localStorage.setItem('estudoteca:font', 'system')")
    page.goto(base + f"#/item/{first}")
    page.reload()
    page.wait_for_timeout(1500)
    page.screenshot(path=str(OUT / "estudo.png"))
    print("ok estudo")
    ctx.close()
