"""Headless Edge regression test. Uses synthetic PDFs and a silent loopback TTS.

Run: python tests/pdf-reader-smoke.py
Never reads or changes the user's daily browser profile or API credentials.
"""
import io
import json
import os
import tempfile
import threading
import time
import textwrap
import wave
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import quote

from playwright.sync_api import sync_playwright
from reportlab.lib.pdfencrypt import StandardEncryption
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.cidfonts import UnicodeCIDFont
from reportlab.pdfgen import canvas

ROOT = Path(__file__).resolve().parents[1]
WORK = Path(tempfile.mkdtemp(prefix="studio-pdf-qa-"))
EVIDENCE = ROOT / "test-results" / "screenshots"
EVIDENCE.mkdir(parents=True, exist_ok=True)
pdfmetrics.registerFont(UnicodeCIDFont("STSong-Light"))
ENGLISH = "Native PDF reading works locally. This document checks text extraction, page navigation and speech playback without sending the PDF to a remote document viewer."
CHINESE = "原生PDF朗读测试：中文文字应该正确提取，文件在本机解析。"


def make_pdf(path, encrypted=False, blank=False, marker=""):
    out = canvas.Canvas(str(path), encrypt=StandardEncryption("test-password") if encrypted else None)
    if not blank:
        out.setFont("Helvetica", 14)
        out.drawString(48, 780, "Accessible Read " + marker)
        out.setFont("Helvetica", 11)
        for i, sentence in enumerate(textwrap.wrap(ENGLISH, 84)):
            out.drawString(48, 740 - i * 16, sentence)
        out.setFont("STSong-Light", 14)
        out.drawString(48, 660, CHINESE)
        out.bookmarkPage("intro", fit="XYZ", left=0, top=780)
        out.addOutlineEntry("使用说明", "intro", level=0)
        out.bookmarkHorizontalAbsolute("goals", 660)
        out.addOutlineEntry("学习目标", "goals", level=1)
    else:
        out.rect(50, 600, 400, 100, fill=1)
    out.showPage()
    if not encrypted and not blank:
        out.showPage()  # An empty middle page must not terminate continuous reading.
        out.setFont("STSong-Light", 14)
        out.drawString(48, 720, "第三页：跳过空白页后继续朗读。")
        out.bookmarkPage("chapter", fit="XYZ", left=0, top=740)
        out.addOutlineEntry("第三页：继续阅读", "chapter", level=0)
        out.showPage()
    out.save()


make_pdf(WORK / "mixed.pdf")
make_pdf(WORK / "second.pdf", marker="SECOND DOCUMENT")
make_pdf(WORK / "encrypted.pdf", encrypted=True)
make_pdf(WORK / "scan.pdf", blank=True)
long_pdf = canvas.Canvas(str(WORK / "long.pdf"))
for number in range(1, 117):
    long_pdf.setPageSize((842, 595) if number == 58 else (595, 842))
    long_pdf.setPageRotation(90 if number == 59 else 0)
    long_pdf.setFont("Helvetica", 14)
    long_pdf.drawString(48, 500, f"Long document page {number}. Native selection and scrolling.")
    long_pdf.showPage()
long_pdf.save()
(WORK / "invalid.pdf").write_bytes(b"not a PDF")
tts_requests = []
wav_buffer = io.BytesIO()
with wave.open(wav_buffer, "wb") as audio:
    audio.setnchannels(1)
    audio.setsampwidth(2)
    audio.setframerate(8000)
    audio.writeframes(bytes(8000 * 2 * 3))
SILENCE = wav_buffer.getvalue()


class Handler(BaseHTTPRequestHandler):
    def log_message(self, *_):
        pass

    def do_HEAD(self):
        self.do_GET(head=True)

    def do_GET(self, head=False):
        path = self.path.split("?")[0]
        if path == "/embedded":
            body = b'<html><body><h1>PDF attachment</h1><iframe src="/mixed.pdf"></iframe></body></html>'
            mime, code = "text/html", 200
        elif path == "/article":
            body = ('<html><body><main><h1>Regular article</h1><p>' + ENGLISH + '</p><p>' + CHINESE + '</p></main></body></html>').encode()
            mime, code = "text/html; charset=utf-8", 200
        elif path in ["/mixed.pdf", "/document.PDF", "/download", "/authenticated.pdf"]:
            code = 200 if path != "/authenticated.pdf" or "session=pdf-qa" in self.headers.get("Cookie", "") else 403
            body, mime = (WORK / "mixed.pdf").read_bytes(), "application/pdf"
        else:
            body, mime, code = b"missing", "text/plain", 404
        self.send_response(code)
        self.send_header("Content-Type", mime)
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        if not head:
            self.wfile.write(body)

    def do_POST(self):
        body = self.rfile.read(int(self.headers.get("Content-Length", "0")))
        tts_requests.append(json.loads(body))
        self.send_response(200)
        self.send_header("Content-Type", "audio/wav")
        self.send_header("Content-Length", str(len(SILENCE)))
        self.end_headers()
        self.wfile.write(SILENCE)


server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
threading.Thread(target=server.serve_forever, daemon=True).start()
BASE = "http://127.0.0.1:" + str(server.server_port)
results = []
errors = []
requests = []


def check(name, condition):
    assert condition, name
    results.append(name)
    print("PASS " + name, flush=True)


def wait_js(page, expression, timeout=30000):
    # wait_for_function uses an in-page eval, which MV3's CSP rejects in Edge.
    # Direct protocol evaluation preserves the extension's actual CSP.
    end = time.monotonic() + timeout / 1000
    while time.monotonic() < end:
        if page.evaluate(expression):
            return
        time.sleep(.1)
    raise AssertionError("Timed out: " + expression)


try:
    with sync_playwright() as pw:
        context = pw.chromium.launch_persistent_context(
            str(WORK / "profile"),
            executable_path=r"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe",
            headless=True,
            viewport={"width": 1280, "height": 900},
            args=[f"--disable-extensions-except={ROOT}", f"--load-extension={ROOT}", "--mute-audio"],
        )
        try:
            worker = context.service_workers[0] if context.service_workers else context.wait_for_event("serviceworker")
            extension = worker.url.split("/")[2]
            viewer = f"chrome-extension://{extension}/pdf-viewer.html"
            page = context.new_page()
            page.on("pageerror", lambda error: errors.append(str(error)))
            context.on("request", lambda request: requests.append(request.url))
            page.goto(viewer)
            wait_js(page, "document.getElementById('file-input').onchange !== null")
            page.locator("#file-input").set_input_files(str(WORK / "mixed.pdf"))
            wait_js(page, "document.querySelector('.pdf-page[data-page-number=\"1\"][data-loading=\"false\"] .sentence-trigger') !== null")
            check("local mixed PDF text", CHINESE in page.locator("#preview").inner_text())
            check("three pages", page.locator("#page-count").inner_text() == "3")
            check("original document without a duplicate sidebar", page.locator("#text-panel").count() == 0 and page.locator(".pdf-page").count() == 3)
            context.set_offline(True)
            page.locator("#file-input").set_input_files(str(WORK / "mixed.pdf"))
            wait_js(page, "!document.getElementById('document').hidden && document.querySelector('.pdf-page[data-page-number=\"1\"][data-loading=\"false\"] .sentence-trigger') !== null")
            check("offline PDF parsing", CHINESE in page.locator("#preview").inner_text())
            context.set_offline(False)
            page.screenshot(path=str(EVIDENCE / "PDF01-local-mixed.png"), full_page=True)
            tab_id = page.evaluate("async () => (await chrome.tabs.getCurrent()).id")

            check("reading uses the full viewport height", page.evaluate("Math.abs(document.getElementById('preview').getBoundingClientRect().top) < 1"))
            check("settings and playback controls are in the sidebar", page.evaluate("['settings','open-file','read','page-number'].every(id => document.getElementById('sidebar').contains(document.getElementById(id)))"))
            wait_js(page, "document.querySelectorAll('.outline-link').length === 3")
            check("PDF chapter hierarchy", page.locator("#outline-list ul .outline-link").count() == 1)
            disclosure = page.locator(".outline-disclosure").first
            disclosure.click()
            check("outline branch collapses", disclosure.get_attribute("aria-expanded") == "false")
            disclosure.click()
            page.locator(".outline-link").filter(has_text="学习目标").click()
            wait_js(page, "document.querySelector('.outline-link[aria-current=\"location\"]')?.textContent.includes('学习目标')")
            check("outline jumps within a page", page.evaluate("document.getElementById('preview').scrollTop > 150"))
            page.locator(".outline-link").filter(has_text="第三页").click()
            wait_js(page, "document.getElementById('page-number').value === '3'")
            check("outline chapter page navigation", True)
            page.locator(".outline-link").filter(has_text="使用说明").click()
            wait_js(page, "document.getElementById('page-number').value === '1'")
            initial_width = page.locator("#preview").evaluate("el => el.clientWidth")
            page.locator("#toggle-sidebar").click()
            wait_js(page, "document.body.dataset.sidebarCollapsed === 'true' && document.querySelector('.pdf-page').clientWidth === 960 && document.querySelector('.pdf-page[data-loading=\"false\"]') !== null")
            check("sidebar collapses to a narrow rail", page.locator("#sidebar").evaluate("el => el.offsetWidth") == 54)
            check("collapsed sidebar gives the document more width", page.locator("#preview").evaluate("el => el.clientWidth") > initial_width)
            page.screenshot(path=str(EVIDENCE / "PDF08-sidebar-collapsed.png"), full_page=True)
            page.locator("#rail-outline").click()
            wait_js(page, "document.body.dataset.sidebarCollapsed === 'false' && document.querySelector('.pdf-page').clientWidth < 960 && document.querySelector('.pdf-page[data-loading=\"false\"]') !== null")
            check("sidebar reopens", page.locator("#outline-section").is_visible())
            page.screenshot(path=str(EVIDENCE / "PDF07-sidebar-outline.png"), full_page=True)

            with context.expect_page() as voice_settings:
                page.locator("#settings").click()
            voice_settings.value.wait_for_url(f"chrome-extension://{extension}/options.html?studio=1")
            check("voice settings directly opens studio options", True)
            voice_settings.value.close()
            page.bring_to_front()

            def rpc(method, args=None, target=None):
                sender = worker if target else page
                return sender.evaluate("async ([method,args,target]) => chrome.runtime.sendMessage({dest:target || 'serviceWorker',method,args})", [method, args or [], target])

            check("blank page extract", rpc("getTexts", [1, True], f"pdfViewer:{tab_id}") == [])
            check("end of document", rpc("getTexts", [3, True], f"pdfViewer:{tab_id}") is None)
            check("quiet extraction preserves current page", page.locator("#page-number").input_value() == "1")
            page.locator("#next").click()
            wait_js(page, "document.getElementById('status').textContent.includes('OCR')")
            check("scan/blank OCR guidance", "OCR" in page.locator("#status").inner_text())
            page.locator("#next").click()
            wait_js(page, "document.querySelector('#page-number').value === '3' && document.querySelector('.pdf-page[data-page-number=\"3\"][data-loading=\"false\"]') !== null")
            page.locator("#previous").click()
            page.locator("#previous").click()
            wait_js(page, "document.querySelector('#page-number').value === '1' && document.querySelector('.pdf-page[data-page-number=\"1\"][data-loading=\"false\"]') !== null")

            page.evaluate("async base => chrome.storage.local.set({voiceName:'CustomAPI [PDF QA] Silent',volume:0,showHighlighting:0,useEmbeddedPlayer:false,customTtsProfiles:[{id:'pdf-qa',name:'PDF QA',enabled:true,provider:'openai-compatible',baseUrl:base+'/v1',model:'silent',voice:'silent',voiceLabel:'Silent',lang:'zh-CN',format:'wav'}]})", BASE)
            page.locator("#read").click()
            wait_js(page, "async () => (await bgPageInvoke('getPlaybackState')).state === 'PLAYING'", timeout=30000)
            check("real silent TTS request", len(tts_requests) > 0)
            wait_js(page, "document.querySelector('.reading-highlight') !== null")
            check("speech highlights the original PDF", True)
            wait_js(page, "!document.getElementById('pause').disabled")
            page.locator("#pause").click()
            wait_js(page, "async () => (await bgPageInvoke('getPlaybackState')).state === 'PAUSED'")
            check("pause playback", True)
            wait_js(page, "document.getElementById('pause').textContent === '继续'")
            page.locator("#pause").click()
            wait_js(page, "async () => (await bgPageInvoke('getPlaybackState')).state === 'PLAYING'")
            page.screenshot(path=str(EVIDENCE / "PDF02-playing.png"), full_page=True)
            wait_js(page, "document.querySelector('#page-number').value === '3'", timeout=45000)
            check("continuous reading skips blank page", True)
            page.locator("#stop").click()
            wait_js(page, "async () => (await bgPageInvoke('getPlaybackState')).state === 'STOPPED'")
            check("stop playback", True)
            page.locator("#page-number").fill("1")
            page.locator("#page-number").dispatch_event("change")
            wait_js(page, "document.querySelector('#page-number').value === '1' && document.querySelector('.pdf-page[data-page-number=\"1\"][data-loading=\"false\"]') !== null")
            page.locator(".sentence-trigger").first.focus()
            page.locator(".sentence-trigger").first.click()
            wait_js(page, "async () => (await bgPageInvoke('getPlaybackState')).state === 'PLAYING'")
            state = rpc("getPlaybackState")
            check("sentence speech is bound to the PDF tab", state["meta"]["tabId"] == tab_id and state["meta"]["mode"] == "single")
            rpc("stop")
            wait_js(page, "document.querySelector('.reading-highlight') === null")

            def select_text(needle):
                return page.evaluate("""needle => {
                    const span = Array.from(document.querySelectorAll('.pdf-page[data-page-number="1"] .textLayer span')).find(el => el.textContent.includes(needle));
                    const range = document.createRange();
                    const start = span.textContent.indexOf(needle);
                    range.setStart(span.firstChild, start);
                    range.setEnd(span.firstChild, start + needle.length);
                    const selection = getSelection();
                    selection.removeAllRanges(); selection.addRange(range);
                    return selection.toString();
                }""", needle)

            check("native glyph selection", select_text("PDF reading") == "PDF reading")
            page.locator("#selection-tools").wait_for(state="visible")
            check("selection toolbar includes the reading shortcut", page.locator('#read-selection kbd').inner_text() == 'Alt+S')
            tools_top = page.locator('#selection-tools').bounding_box()['y']
            page.evaluate("document.getElementById('preview').scrollTop += 24")
            wait_js(page, f"!document.getElementById('selection-tools').hidden && document.getElementById('selection-tools').getBoundingClientRect().top < {tools_top - 15}")
            check('selection toolbar follows the text when the document scrolls', True)
            page.evaluate("document.getElementById('preview').scrollTop -= 24")
            wait_js(page, f"document.getElementById('selection-tools').getBoundingClientRect().top > {tools_top - 5}")
            page.screenshot(path=str(EVIDENCE / "PDF10-selection-toolbar.png"), full_page=True)
            before_selection = len(tts_requests)
            page.locator("#read-selection").click()
            wait_js(page, "async () => (await bgPageInvoke('getPlaybackState')).state === 'PLAYING'")
            check("only selected words reach TTS", any(item.get("input", "").rstrip(".") == "PDF reading" for item in tts_requests[before_selection:]))
            wait_js(page, "document.querySelector('.reading-highlight') !== null")
            page.screenshot(path=str(EVIDENCE / "PDF05-native-selection-playing.png"), full_page=True)
            page.locator("#pause").click()
            wait_js(page, "async () => (await bgPageInvoke('getPlaybackState')).state === 'PAUSED'")
            page.set_viewport_size({"width": 1100, "height": 900})
            wait_js(page, "document.querySelector('.pdf-page').clientWidth < 800 && document.querySelector('.pdf-page[data-loading=\"false\"] .reading-highlight') !== null")
            check("selection speech highlight survives resize", True)
            page.set_viewport_size({"width": 1280, "height": 900})
            wait_js(page, "document.querySelector('.pdf-page').clientWidth > 800 && document.querySelector('.pdf-page[data-loading=\"false\"] .reading-highlight') !== null")
            rpc("stop")
            wait_js(page, "document.querySelector('.reading-highlight') === null")
            page.evaluate("document.getElementById('preview').scrollTop = 500")
            page.locator("#read").click()
            wait_js(page, "document.querySelector('.reading-highlight') !== null && document.getElementById('preview').scrollTop < 250")
            check("reading follows the original text into view", True)
            rpc("stop")
            select_text("reading works")
            page.locator("#selection-tools").wait_for(state="visible")
            before_continuation = len(tts_requests)
            page.locator("#read-from-selection").click()
            wait_js(page, "async () => (await bgPageInvoke('getPlaybackState')).state === 'PLAYING'")
            check("continue from the exact selection start", any(item.get("input", "").startswith("reading works locally.") for item in tts_requests[before_continuation:]))
            rpc("stop")

            glyph = page.locator('.pdf-page[data-page-number="1"] .textLayer span').filter(has_text="Native PDF").first
            glyph.hover()
            wait_js(page, "document.querySelector('.sentence-trigger.is-hovered') !== null")
            trigger = page.locator('.sentence-trigger.is-hovered')
            check("sentence speaker stays inside the paper beside the text", trigger.evaluate("el=>{const r=el.getBoundingClientRect(),p=el.closest('.pdf-page').getBoundingClientRect();return r.left>=p.left&&r.right<=p.right}"))
            button_bounds = trigger.bounding_box()
            page.mouse.move(button_bounds['x'] - 3, button_bounds['y'] + button_bounds['height']/2)
            page.wait_for_timeout(300)
            check("speaker survives moving through the gap beside the text", trigger.is_visible())
            page.mouse.move(button_bounds['x'] + button_bounds['width']/2, button_bounds['y'] + button_bounds['height']/2, steps=12)
            page.wait_for_timeout(1000)
            check("speaker stays available while the pointer is on it", trigger.is_visible())
            page.screenshot(path=str(EVIDENCE / "PDF11-sentence-speaker.png"), full_page=True)
            page.locator(".sentence-trigger.is-hovered").click()
            wait_js(page, "async () => (await bgPageInvoke('getPlaybackState')).state === 'PLAYING'")
            check("hover speaker can be reached and clicked", True)
            rpc("stop")

            select_text('PDF reading')
            page.locator('#selection-tools').wait_for(state='visible')
            page.keyboard.press('Escape')
            page.keyboard.press('Alt+s')
            wait_js(page, "async () => (await bgPageInvoke('getPlaybackState')).state === 'PLAYING'")
            state = rpc('getPlaybackState')
            check('PDF shortcut reads selected words with the toolbar closed', state['meta']['mode'] == 'selection' and ''.join(state['speechInfo']['texts']).rstrip('.') == 'PDF reading')
            rpc('stop')
            page.locator('#sentence-hints').uncheck()
            glyph.hover()
            check('sentence buttons can be hidden for shortcut-only reading', page.locator('.sentence-trigger:visible').count() == 0)
            page.keyboard.press('Alt+c')
            wait_js(page, "async () => (await bgPageInvoke('getPlaybackState')).state === 'PLAYING'")
            state = rpc('getPlaybackState')
            check('hover continuation shortcut works with sentence buttons hidden', state['meta']['mode'] == 'tab' and state['meta']['tabId'] == tab_id)
            rpc('stop')
            page.locator('#sentence-hints').check()

            page.evaluate("""async () => {
              const data=await chrome.storage.local.get('immersiveSettings');
              await chrome.storage.local.set({immersiveSettings:{...data.immersiveSettings,shortcuts:{...data.immersiveSettings?.shortcuts,readSelection:'Alt+K'}}});
            }""")
            wait_js(page, "document.querySelector('#read-selection kbd').textContent === 'Alt+K'")
            select_text('reading works')
            page.keyboard.press('Alt+k')
            wait_js(page, "async () => (await bgPageInvoke('getPlaybackState')).state === 'PLAYING'")
            state = rpc('getPlaybackState')
            check('PDF uses the customized webpage selection shortcut', state['meta']['mode'] == 'selection' and ''.join(state['speechInfo']['texts']).rstrip('.') == 'reading works')
            rpc('stop')
            page.evaluate("""async () => {
              const data=await chrome.storage.local.get('immersiveSettings');
              await chrome.storage.local.set({immersiveSettings:{...data.immersiveSettings,shortcuts:{...data.immersiveSettings.shortcuts,readSelection:'Alt+S'}}});
            }""")

            page.set_viewport_size({"width": 420, "height": 850})
            wait_js(page, "document.querySelector('.pdf-page').clientWidth < 420 && document.querySelector('.pdf-page[data-loading=\"false\"] .textLayer') !== null")
            check("narrow document layout", page.evaluate("document.documentElement.scrollWidth <= innerWidth && document.getElementById('preview').scrollWidth <= document.getElementById('preview').clientWidth"))
            select_text('PDF reading')
            page.locator('#selection-tools').wait_for(state='visible')
            check('narrow selection toolbar stays inside the reading viewport', page.locator('#selection-tools').evaluate("el=>{const r=el.getBoundingClientRect(),p=document.getElementById('preview').getBoundingClientRect();return r.left>=p.left&&r.right<=innerWidth&&r.top>=0&&r.bottom<=innerHeight}"))
            page.screenshot(path=str(EVIDENCE / "PDF12-mobile-selection.png"), full_page=True)
            page.evaluate('getSelection().removeAllRanges()')
            page.screenshot(path=str(EVIDENCE / "PDF06-mobile-document.png"), full_page=True)
            page.set_viewport_size({"width": 1280, "height": 900})
            wait_js(page, "document.querySelector('.pdf-page').clientWidth > 700 && document.querySelector('.pdf-page[data-loading=\"false\"] .textLayer') !== null")
            check("text selection survives viewport resize", select_text("PDF reading") == "PDF reading")
            page.evaluate("getSelection().removeAllRanges()")

            page.locator("#file-input").set_input_files(str(WORK / "long.pdf"))
            wait_js(page, "document.querySelectorAll('.pdf-page').length === 116 && document.querySelector('.sentence-trigger') !== null")
            page.locator("#page-number").fill("59")
            page.locator("#page-number").dispatch_event("change")
            wait_js(page, "document.querySelector('#page-number').value === '59' && document.querySelector('.pdf-page[data-page-number=\"59\"][data-loading=\"false\"]') !== null")
            check("long document renders nearby pages only", page.locator("#preview canvas").count() < 12)
            wait_js(page, "document.getElementById('outline-status').textContent.includes('按页跳转')")
            check("documents without outlines retain page navigation", page.locator(".outline-link").count() == 116)
            check("rotated text stays inside the original page", page.evaluate("""() => {
                const page = document.querySelector('.pdf-page[data-page-number="59"]');
                const bounds = page.getBoundingClientRect();
                const text = page.querySelector('.textLayer span').getBoundingClientRect();
                return text.left >= bounds.left - 2 && text.top >= bounds.top - 2 && text.right <= bounds.right + 2 && text.bottom <= bounds.bottom + 2;
            }"""))
            page.locator("#page-number").fill("116")
            page.locator("#page-number").dispatch_event("change")
            wait_js(page, "document.querySelector('.pdf-page[data-page-number=\"116\"][data-loading=\"false\"]') !== null")
            page.locator("#page-number").fill("1")
            page.locator("#page-number").dispatch_event("change")
            wait_js(page, "document.querySelector('.pdf-page[data-page-number=\"1\"][data-loading=\"false\"]') !== null")
            check("evicted original text can be selected again", select_text("Long document") == "Long document")
            page.evaluate("getSelection().removeAllRanges()")
            page.locator("#file-input").set_input_files(str(WORK / "mixed.pdf"))
            wait_js(page, "document.querySelectorAll('.pdf-page').length === 3 && document.querySelector('.sentence-trigger') !== null")

            second = context.new_page()
            second.goto(viewer)
            wait_js(second, "document.getElementById('file-input').onchange !== null")
            second.locator("#file-input").set_input_files(str(WORK / "second.pdf"))
            wait_js(second, "document.querySelector('.pdf-page[data-page-number=\"1\"][data-loading=\"false\"] .sentence-trigger') !== null")
            check("multiple viewers are isolated", "SECOND DOCUMENT" not in " ".join(rpc("getTexts", [0, True], f"pdfViewer:{tab_id}")))
            second.close()

            page.locator("#file-input").set_input_files(str(WORK / "invalid.pdf"))
            wait_js(page, "document.getElementById('status').dataset.error === 'true'")
            check("invalid PDF error", "损坏" in page.locator("#status").inner_text())
            page.locator("#file-input").set_input_files(str(WORK / "encrypted.pdf"))
            page.locator("#password-dialog").wait_for(state="visible")
            page.locator("#pdf-password").fill("wrong")
            page.locator("#password-form button[type=submit]").click()
            wait_js(page, "document.getElementById('password-hint').textContent.includes('不正确')")
            page.locator("#pdf-password").fill("test-password")
            page.locator("#password-form button[type=submit]").click()
            wait_js(page, "document.querySelector('.pdf-page[data-page-number=\"1\"][data-loading=\"false\"] .sentence-trigger') !== null && !document.getElementById('document').hidden")
            check("encrypted PDF and wrong-password recovery", True)
            page.locator("#file-input").set_input_files(str(WORK / "encrypted.pdf"))
            page.locator("#password-dialog").wait_for(state="visible")
            page.locator("#cancel-password").click()
            wait_js(page, "document.getElementById('status').dataset.error === 'true'")
            check("password cancellation is recoverable", True)
            page.locator("#file-input").set_input_files(str(WORK / "scan.pdf"))
            wait_js(page, "document.getElementById('status').textContent.includes('OCR')")
            check("image-only PDF guidance", "OCR" in page.locator("#status").inner_text())

            page.goto(viewer + "?url=" + quote(BASE + "/mixed.pdf"))
            wait_js(page, "document.querySelector('.pdf-page[data-page-number=\"1\"][data-loading=\"false\"] .sentence-trigger') !== null")
            check("online PDF", CHINESE in page.locator("#preview").inner_text())
            context.add_cookies([{"name": "session", "value": "pdf-qa", "url": BASE}])
            page.goto(viewer + "?url=" + quote(BASE + "/authenticated.pdf"))
            wait_js(page, "document.querySelector('.pdf-page[data-page-number=\"1\"][data-loading=\"false\"] .sentence-trigger') !== null")
            check("session cookies for online PDF", True)
            page.goto(viewer + "?url=" + quote(BASE + "/missing.pdf"))
            wait_js(page, "document.getElementById('status').dataset.error === 'true'")
            check("HTTP failure is visible", "404" in page.locator("#status").inner_text())
            page.goto(viewer)
            wait_js(page, "document.getElementById('file-input').onchange !== null")
            for path in ["/document.PDF?download=1#page=2", "/download", "/embedded"]:
                target = context.new_page()
                target.goto(BASE + path)
                target_id = page.evaluate("async url => (await chrome.tabs.query({})).find(tab=>tab.url===url).id", BASE + path)
                response = rpc("playTab", [target_id])
                if response and response.get("error"):
                    print("NATIVE ERROR " + json.dumps(response, ensure_ascii=False), flush=True)
                    print("TARGET URL " + target.url, flush=True)
                    target.screenshot(path=str(EVIDENCE / "PDF-native-failure.png"))
                check("native route " + path, not (response and response.get("error")))
                target.wait_for_url(viewer + "?url=**", timeout=20000)
                wait_js(target, "document.querySelector('.pdf-page[data-page-number=\"1\"][data-loading=\"false\"] .sentence-trigger') !== null")
                rpc("stop")
                target.close()

            page.goto(viewer)
            wait_js(page, "document.getElementById('file-input').onchange !== null")
            local_url = (WORK / "mixed.pdf").as_uri()
            allowed = page.evaluate("async () => chrome.extension.isAllowedFileSchemeAccess()")
            page.goto(viewer + "?url=" + quote(local_url))
            if allowed:
                wait_js(page, "document.querySelector('.pdf-page[data-page-number=\"1\"][data-loading=\"false\"] .sentence-trigger') !== null")
                check("file URL direct access", CHINESE in page.locator("#preview").inner_text())
            else:
                wait_js(page, "document.getElementById('status').dataset.error === 'true'")
                check("file access guidance without upload", "打开 PDF" in page.locator("#status").inner_text())
            page.goto(viewer)
            wait_js(page, "document.getElementById('file-input').onchange !== null")
            article = context.new_page()
            article.goto(BASE + "/article")
            article_id = page.evaluate("async url => (await chrome.tabs.query({})).find(tab=>tab.url===url).id", BASE + "/article")
            response = rpc("playTab", [article_id])
            check("explicit ordinary web reading starts without opening a text panel", not (response and response.get("error")))
            wait_js(page, "async () => (await bgPageInvoke('getPlaybackState')).state === 'PLAYING'")
            rpc("stop")
            article.close()
            with context.expect_page() as settings_opened:
                worker.evaluate("() => openOptionsPage()")
            action = settings_opened.value
            action.wait_for_url('**/options.html?studio=1')
            action.wait_for_load_state('networkidle')
            with context.expect_page() as opened:
                action.locator("#source-open-pdf").click()
            opened.value.wait_for_url(viewer)
            check("independent settings PDF entry", True)
            opened.value.close()
            action.close()
            page.bring_to_front()
            page.evaluate("async () => chrome.storage.local.set({themeMode:'dark'})")
            wait_js(page, "document.documentElement.dataset.raTheme === 'dark'")
            page.screenshot(path=str(EVIDENCE / "PDF04-dark-welcome.png"), full_page=True)
            page.set_viewport_size({"width": 420, "height": 850})
            page.screenshot(path=str(EVIDENCE / "PDF03-mobile-welcome.png"), full_page=True)
            check("narrow layout", page.evaluate("document.documentElement.scrollWidth <= innerWidth"))
            check("no third party PDF viewer", not any("lsdsoftware.com" in url and "pdf-viewer" in url for url in requests))
            actual_pdf = os.environ.get("PDF_READER_QA_DOCUMENT")
            if actual_pdf:
                page.set_viewport_size({"width": 1440, "height": 900})
                page.locator("#file-input").set_input_files(actual_pdf)
                wait_js(page, "document.querySelector('.pdf-page[data-loading=\"false\"] .textLayer') !== null")
                wait_js(page, "document.querySelectorAll('.outline-link').length > 0")
                page.locator("#toggle-sidebar").click() if page.evaluate("document.body.dataset.sidebarCollapsed === 'true'") else None
                chapter = page.locator(".outline-link").filter(has_text="知识点精讲").first
                if chapter.count():
                    chapter.click()
                    wait_js(page, "document.getElementById('page-number').value === '7' && document.querySelector('.pdf-page[data-page-number=\"7\"][data-loading=\"false\"]') !== null")
                    wait_js(page, "document.querySelector('.outline-link[aria-current=\"location\"]')?.textContent.includes('知识点精讲')")
                    check("actual textbook chapter destination", True)
                page.screenshot(path=str(EVIDENCE / "PDF09-actual-document-outline.png"), full_page=True)
                check("user document outline and original text load", True)
            check("no uncaught page errors", not errors)
        except Exception:
            print("LAST STATUS " + page.locator("#status").inner_text(), flush=True)
            page.screenshot(path=str(EVIDENCE / "PDF-failure.png"), full_page=True)
            raise
        finally:
            context.close()
finally:
    server.shutdown()
    server.server_close()
    report = {"passed": results, "page_errors": errors, "tts_requests": len(tts_requests), "work_directory": str(WORK), "screenshots": ["PDF01-local-mixed.png", "PDF02-playing.png", "PDF03-mobile-welcome.png", "PDF04-dark-welcome.png", "PDF05-native-selection-playing.png", "PDF06-mobile-document.png", "PDF07-sidebar-outline.png", "PDF08-sidebar-collapsed.png", "PDF10-selection-toolbar.png", "PDF11-sentence-speaker.png", "PDF12-mobile-selection.png"] + (["PDF09-actual-document-outline.png"] if os.environ.get("PDF_READER_QA_DOCUMENT") else [])}
    (EVIDENCE / "pdf-verification.json").write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding="utf-8")
    print(json.dumps(report, ensure_ascii=False), flush=True)
