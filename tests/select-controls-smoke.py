"""Real extension dropdown interactions, isolated Edge profile, no speech API.
Run: python tests/select-controls-smoke.py
"""
import json
import tempfile
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
WORK = Path(tempfile.mkdtemp(prefix="studio-select-qa-"))
EVIDENCE = ROOT / "test-results" / "screenshots"
EVIDENCE.mkdir(parents=True, exist_ok=True)
checks, errors = [], []


class Handler(BaseHTTPRequestHandler):
    def log_message(self, *_):
        pass

    def do_GET(self):
        body = '<!doctype html><meta charset="utf-8"><title>选择控件验证</title><main style="margin:40px;font:20px/2 system-ui"><p>第一句话。第二句话。</p></main>'.encode()
        self.send_response(200)
        self.send_header("Content-Type", "text/html; charset=utf-8")
        self.end_headers()
        self.wfile.write(body)


def check(name, condition):
    assert condition, name
    checks.append(name)
    print("PASS", name, flush=True)


def wait(page, expression, timeout=15):
    end = time.monotonic() + timeout
    while time.monotonic() < end:
        if page.evaluate(expression):
            return
        page.wait_for_timeout(80)
    raise AssertionError("Timed out: " + expression)


def styled(select):
    return select.evaluate("el => getComputedStyle(el).appearance === 'base-select' && getComputedStyle(el,'::picker(select)').borderRadius === '12px'")


server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
threading.Thread(target=server.serve_forever, daemon=True).start()
try:
    with sync_playwright() as p:
        context = p.chromium.launch_persistent_context(
            str(WORK / "profile"),
            executable_path=r"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe",
            headless=True,
            viewport={"width": 1280, "height": 900},
            args=[f"--disable-extensions-except={ROOT}", f"--load-extension={ROOT}", "--mute-audio"],
        )
        try:
            context.on("page", lambda page: page.on("pageerror", lambda error: errors.append(str(error))))
            worker = context.service_workers[0] if context.service_workers else context.wait_for_event("serviceworker")
            extension = worker.url.split("/")[2]
            article = context.new_page()
            article.goto(f"http://127.0.0.1:{server.server_port}")
            article.wait_for_load_state("networkidle")
            article.wait_for_selector("ra-block-trigger")
            check("new profiles default to hover speakers", article.locator("ra-block-trigger").evaluate_all("els=>els.length===2 && els.every(el=>el.dataset.raMode==='hover')"))
            tab_id = worker.evaluate("async url => (await chrome.tabs.query({url}))[0].id", article.url)
            popup = context.new_page()
            popup.set_viewport_size({"width": 440, "height": 590})
            popup.goto(f"chrome-extension://{extension}/action.html?tab={tab_id}")
            wait(popup, "document.getElementById('status').textContent.includes('已连接')")
            mode = popup.locator("#mode")
            check("popup defaults to hover", mode.input_value() == "hover")
            check("mode and voice share the styled picker", styled(mode) and styled(popup.locator("#voice")))
            mode.click()
            wait(popup, "document.getElementById('mode').matches(':open')")
            check("selected option uses an accent fill and checkmark", mode.locator("option:checked").evaluate("el=>getComputedStyle(el).fontWeight==='600' && getComputedStyle(el).backgroundColor!=='rgba(0, 0, 0, 0)' && getComputedStyle(el,'::checkmark').color==='rgb(217, 119, 87)'"))
            popup.screenshot(path=str(EVIDENCE / "SELECT01-popup-light.png"))
            popup.get_by_role("option", name="常驻", exact=True).click()
            wait(article, "document.querySelector('ra-block-trigger').dataset.raMode==='always'")
            popup.reload()
            wait(popup, "document.getElementById('status').textContent.includes('已连接')")
            check("explicit always selection persists across reopening", mode.input_value() == "always")
            mode.focus()
            mode.press("Space")
            popup.keyboard.press("Home")
            popup.keyboard.press("Enter")
            wait(article, "document.querySelector('ra-block-trigger').dataset.raMode==='hover'")
            check("keyboard selection updates the page", mode.input_value() == "hover")
            worker.evaluate("() => chrome.storage.local.set({themeMode:'dark'})")
            wait(popup, "document.documentElement.dataset.theme==='dark'")
            mode.click()
            wait(popup, "document.getElementById('mode').matches(':open')")
            check("dark picker follows the popup surface", mode.evaluate("el=>getComputedStyle(el,'::picker(select)').backgroundColor===getComputedStyle(el).backgroundColor"))
            popup.screenshot(path=str(EVIDENCE / "SELECT02-popup-dark.png"))
            popup.keyboard.press("Escape")
            worker.evaluate("() => chrome.storage.local.set({themeMode:'light'})")

            # New options inserted after page startup receive the same styling.
            popup.evaluate("""() => {
              const select=document.getElementById('voice');
              select.add(new Option('长名称语音：用于检查动态选项与窄屏换行 Voice with an intentionally long name','select-qa'));
            }""")
            popup.locator("#voice").select_option("select-qa")
            wait(popup, "document.getElementById('voice').value==='select-qa'")
            check("long voice labels stay inside the popup", popup.evaluate("document.body.scrollWidth===440 && document.getElementById('voice').getBoundingClientRect().right<=innerWidth"))
            popup.locator("#voice").click()
            wait(popup, "document.getElementById('voice').matches(':open')")
            popup.screenshot(path=str(EVIDENCE / "SELECT03-voice-list.png"))
            popup.keyboard.press("Escape")
            worker.evaluate("() => chrome.storage.local.set({voiceName:''})")

            settings = context.new_page()
            settings.goto(f"chrome-extension://{extension}/options.html")
            settings.wait_for_load_state("networkidle")
            check("every settings dropdown uses the same picker", settings.locator("select").evaluate_all("els=>els.length>=7 && els.every(el=>getComputedStyle(el).appearance==='base-select')"))
            settings.locator("#voices").click()
            wait(settings, "document.getElementById('voices').matches(':open')")
            settings.screenshot(path=str(EVIDENCE / "SELECT04-settings-voices.png"))
            settings.keyboard.press("Escape")
            settings.locator("[data-tab='custom-tts']").click()
            settings.locator("#btn-add-blank-profile").click()
            settings.locator("#ed-format").wait_for(state="visible")
            settings.locator("#ed-format").select_option("wav")
            check("API format dropdown still updates its value", settings.locator("#ed-format").input_value() == "wav")
            settings.locator("#ed-provider").click()
            wait(settings, "document.getElementById('ed-provider').matches(':open')")
            settings.screenshot(path=str(EVIDENCE / "SELECT05-api-provider.png"))
            settings.keyboard.press("Escape")
            check("Escape closes the provider menu without dismissing the editor", settings.locator("#ed-format").is_visible())

            advanced = context.new_page()
            advanced.goto(f"chrome-extension://{extension}/advanced-options.html")
            advanced.locator("#word-replacements-table select").wait_for(state="visible")
            rule_type = advanced.locator("#word-replacements-table select")
            check("dynamically created advanced dropdown is styled", styled(rule_type))
            rule_type.select_option("regex")
            check("dynamic advanced options remain selectable", rule_type.input_value() == "regex")

            article.bring_to_front()
            article.locator(".ra-fab-btn").click()
            panel_voice = article.locator(".ra-panel select")
            panel_voice.wait_for(state="visible")
            check("in-page shadow panel uses the shared picker", styled(panel_voice))
            panel_voice.click()
            check("in-page voice picker opens", panel_voice.evaluate("el=>el.matches(':open')"))
            article.screenshot(path=str(EVIDENCE / "SELECT06-page-panel.png"))
            article.keyboard.press("Escape")
            check("Escape closes the voice menu without dismissing the page panel", article.locator(".ra-panel").is_visible())
            check("select changes produce no JavaScript errors", not errors)
        finally:
            context.close()
finally:
    server.shutdown()
    server.server_close()
    (WORK / "result.json").write_text(json.dumps({"checks": checks, "errors": errors}, ensure_ascii=False, indent=2), encoding="utf-8")
    print("Evidence:", WORK, flush=True)
