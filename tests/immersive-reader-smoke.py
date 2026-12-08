"""Real MV3 extension regression, isolated Edge profile and silent local TTS.
Run: python tests/immersive-reader-smoke.py
"""
import io
import sys
import json
import tempfile
import threading
import time
import wave
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
WORK = Path(tempfile.mkdtemp(prefix="studio-sentence-qa-"))
calls, checks, errors = [], [], []
audio = io.BytesIO()
with wave.open(audio, "wb") as wav:
    wav.setnchannels(1)
    wav.setsampwidth(2)
    wav.setframerate(8000)
    wav.writeframes(bytes(8000 * 2 * 10))

HTML = """<!doctype html><html lang="zh-CN"><meta charset="utf-8">
<style>body{margin:40px;font:18px/2 system-ui;max-width:800px}button{padding:8px}strong{color:#966}#bottom{margin-top:2400px}</style>
<main><h1>网页逐句朗读</h1><p id="sentences">第一句话。第二句包含<strong>重点</strong>和<a href="/leave">链接</a>。第三句话！</p>
<p id="react">框架原来的第一句。原来的第二句。</p>
<button id="next" onclick="document.querySelector('#sentences').innerHTML='下一步已经更新。新的第二句话！';history.pushState({},'', '/step2')">下一步</button>
<input value="输入框不加喇叭"><div contenteditable="true">这里是可编辑的内容。</div>
<p id="hidden" hidden>隐藏文字不应该朗读。</p><p id="bottom">滚动后才识别这一句话。底部的第二句。</p></main>
<script>window.frameworkText=document.querySelector('#react').firstChild;</script></html>"""


class Handler(BaseHTTPRequestHandler):
    def log_message(self, *_):
        pass

    def do_GET(self):
        if self.path == '/_next/static-runtime.js':
            self.send_response(200); self.send_header('Content-Type','application/javascript'); self.end_headers()
            self.wfile.write(b"setTimeout(()=>{document.querySelector('main').__reactFiber$fixture={};window.hydrated=true},400)")
            return
        if self.path == '/_next/never-runtime.js':
            self.send_response(200); self.send_header('Content-Type','application/javascript'); self.end_headers()
            self.wfile.write(b"window.staticPage=true")
            return
        if self.path == '/_next/fake-runtime.js':
            body = b"setTimeout(()=>{window.beforeHydration=!!document.querySelector('ra-block-trigger,read-aloud-immersive-root');document.querySelectorAll('main p,main h1').forEach(el=>el.__reactFiber$fixture={});window.hydrated=true},400)"
            self.send_response(200)
            self.send_header('Content-Type', 'application/javascript')
            self.end_headers()
            self.wfile.write(body)
            return
        source = HTML.replace('<style>', '<script defer src="/_next/fake-runtime.js"></script><style>') if self.path == '/hydrating' else HTML
        if self.path in ['/static-markup','/never-ready']:
            runtime = 'static-runtime' if self.path == '/static-markup' else 'never-runtime'
            source = HTML.replace('<style>', f'<script defer src="/_next/{runtime}.js"></script><style>')
        body = source.encode()
        self.send_response(200)
        self.send_header("Content-Type", "text/html; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_POST(self):
        body = json.loads(self.rfile.read(int(self.headers.get("Content-Length", "0"))))
        calls.append(body)
        if body.get("input", "").startswith("失败"):
            self.send_response(503)
            self.end_headers()
            self.wfile.write(b"temporary test failure")
            return
        self.send_response(200)
        self.send_header("Content-Type", "audio/wav")
        clip = audio.getvalue()
        if body.get('input', '').startswith('连读验证'):
            short = io.BytesIO()
            with wave.open(short, 'wb') as wav:
                wav.setnchannels(1); wav.setsampwidth(2); wav.setframerate(8000); wav.writeframes(bytes(8000 * 2))
            clip = short.getvalue()
        self.send_header("Content-Length", str(len(clip)))
        self.end_headers()
        self.wfile.write(clip)


server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
threading.Thread(target=server.serve_forever, daemon=True).start()
BASE = f"http://127.0.0.1:{server.server_port}"


def check(name, value):
    assert value, name
    checks.append(name)
    print("PASS", name, flush=True)


def wait(page, expression, timeout=15000):
    page.wait_for_function(expression, timeout=timeout)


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
            requests = []
            context.on("request", lambda request: requests.append(request.url))
            worker.evaluate("""async base => chrome.storage.local.set({voiceName:'CustomAPI [Sentence QA] Silent',volume:0,showHighlighting:2,useEmbeddedPlayer:false,customTtsProfiles:[{id:'sentence-qa',name:'Sentence QA',enabled:true,provider:'openai-compatible',baseUrl:base+'/v1',model:'silent',voice:'silent',voiceLabel:'Silent',lang:'zh-CN',format:'wav'}]})""", BASE)

            check("extension renamed", worker.evaluate("chrome.runtime.getManifest().name") in ("Accessible Read", "无障碍听读", "無障礙聽讀"))
            check("upstream OAuth permission removed", worker.evaluate("!chrome.runtime.getManifest().oauth2 && !chrome.runtime.getManifest().permissions.includes('identity')"))
            check("retired service IPC removed", worker.evaluate("['reportIssue','authWavenet','managePiperVoices','manageSupertonicVoices','managePocketTtsVoices','manageNghiTtsVoices'].every(name=>!(name in handlers))"))
            migrated = worker.evaluate("""async () => {
              await chrome.storage.local.set({apiServiceMigration:0,voiceName:'Piper retired',authToken:'expired',piperVoices:[{voiceName:'Piper retired'}],preferredVoices:{zh:'Piper retired',en:'CustomAPI [Sentence QA] Silent'}});
              await migrateApiOnlySettings();
              const result=await chrome.storage.local.get(null);
              await chrome.storage.local.set({voiceName:'CustomAPI [Sentence QA] Silent'});
              return result;
            }""")
            check("migration clears retired account and voice cache", migrated.get("voiceName") == "" and "authToken" not in migrated and "piperVoices" not in migrated)
            check("migration preserves user API profiles and preferences", len(migrated.get("customTtsProfiles", [])) == 1 and migrated.get("preferredVoices") == {"en": "CustomAPI [Sentence QA] Silent"})
            settings_page = context.new_page()
            settings_page.on("pageerror", lambda err: errors.append(str(err)))
            settings_page.goto(f"chrome-extension://{extension}/options.html")
            settings_page.wait_for_load_state("networkidle")
            check("renamed settings have API onboarding", settings_page.locator(".ra-sidebar-title").inner_text() == "无障碍听读" and settings_page.locator("#account-info, #btn-manage-piper").count() == 0)
            settings_page.locator("#btn-configure-api").click()
            check("API configuration entry works", settings_page.locator("#panel-custom-tts").is_visible())
            check("voice list contains configured API and no retired voices", settings_page.locator("#voices option").evaluate_all("items=>items.some(x=>x.value==='CustomAPI [Sentence QA] Silent') && !items.some(x=>/^Piper |^Supertonic |^PocketTTS |^NghiTTS |^@piper$/.test(x.value))"))
            settings_page.close()

            def rpc(method, args=None):
                return worker.evaluate("async ([method,args]) => {try {return await handlers[method].apply({},args)} catch(e) {return {error:e.message}}}", [method, args or []])

            page = context.new_page()
            page.on("pageerror", lambda err: errors.append(str(err)))
            page.goto(BASE)
            page.wait_for_load_state("networkidle")
            page.wait_for_selector("#sentences ra-block-trigger")
            tab = worker.evaluate("async base => (await chrome.tabs.query({url:base+'/*'}))[0].id", BASE)
            check("three sentence speakers preserve formatting", page.locator("#sentences ra-block-trigger").count() == 3 and page.locator("#sentences strong").inner_text() == "重点")
            check("offscreen content waits for scrolling", page.locator("#bottom ra-block-trigger").count() == 0)
            check("editable and hidden text untouched", page.locator("[contenteditable] ra-block-trigger, #hidden ra-block-trigger").count() == 0)
            check("activation does not request speech", len(calls) == 0)
            check("toolbar uses the quick popup and native options use a tab", worker.evaluate("async () => (await chrome.action.getPopup({})).endsWith('/action.html') && chrome.runtime.getManifest().options_ui.open_in_tab === true"))
            source_window = worker.evaluate("id=>chrome.tabs.get(id).then(tab=>tab.windowId)",tab)
            window_count = worker.evaluate("async()=>(await chrome.windows.getAll()).length")
            popup = context.new_page()
            popup.on('pageerror',lambda err:errors.append(str(err)))
            popup.goto(f'chrome-extension://{extension}/action.html?tab={tab}')
            popup.wait_for_function("() => (document.querySelector('#status').textContent.includes('已连接'))")
            check("opening toolbar popup stays silent and creates no settings page", len(calls) == 0 and popup.locator('#source-read-page, #highlight, #btnPlay').count() == 0 and not any('/options.html?studio=1' in p.url for p in context.pages))
            check("popup roots have a concrete wide width", popup.evaluate("document.documentElement.getBoundingClientRect().width === 440 && document.body.getBoundingClientRect().width === 440"))
            popup.locator('body').screenshot(path=str(WORK/'popup-light.png'))
            popup.locator('#mode').select_option('hover')
            wait(page,"document.querySelector('#sentences ra-block-trigger').dataset.raMode === 'hover'")
            popup.locator('#mode').select_option('always')
            worker.evaluate("() => chrome.storage.local.set({themeMode:'dark'})")
            popup.wait_for_function("() => (document.documentElement.dataset.theme === 'dark')")
            popup.locator('body').screenshot(path=str(WORK/'popup-dark.png'))
            worker.evaluate("() => chrome.storage.local.set({themeMode:'light'})")
            with context.expect_page() as opened:
                popup.locator('#options').click()
            settings = opened.value
            settings.on("pageerror",lambda err:errors.append(str(err)))
            settings.wait_for_url('**/options.html?studio=1')
            settings.wait_for_load_state('networkidle')
            settings.wait_for_function("() => (document.querySelector('#source-page-status').textContent.includes('已连接'))")
            current = settings.evaluate("async() => chrome.tabs.getCurrent()")
            check("full settings opens in the source browser without a new window", current['windowId'] == source_window and worker.evaluate("async()=>(await chrome.windows.getAll()).length") == window_count)
            reused = rpc('openOptionsPage',[tab])
            check("repeated full-settings requests reuse the same tab", reused['tabId'] == current['id'] and reused['windowId'] == source_window)
            popup.close()
            settings.set_viewport_size({"width":1200,"height":800})
            settings.screenshot(path=str(WORK / "settings-light.png"))
            check("large settings has no horizontal overflow", settings.evaluate("document.documentElement.scrollWidth <= innerWidth"))
            settings.locator("[data-tab='immersive']").click()
            settings.locator("#imm-paragraph-mode [data-value='hover']").click()
            wait(page, "document.querySelector('#sentences ra-block-trigger').dataset.raMode === 'hover'")
            settings.locator("#imm-paragraph-mode [data-value='always']").click()
            with context.expect_page() as pdf_opened:
                settings.locator("#source-open-pdf").click()
            pdf_page = pdf_opened.value
            pdf_page.wait_for_load_state("networkidle")
            check("PDF tool opens native reader from the large settings window", "/pdf-viewer.html" in pdf_page.url)
            pdf_page.close()
            settings.locator("[data-tab='custom-tts']").click()
            check("custom API remains available in full settings", settings.locator("#panel-custom-tts").is_visible())
            settings.locator("[data-tab='voice']").click()
            worker.evaluate("() => chrome.storage.local.set({themeMode:'dark'})")
            settings.wait_for_function("() => (document.documentElement.dataset.raTheme === 'dark')")
            settings.screenshot(path=str(WORK / "settings-dark.png"))
            worker.evaluate("() => chrome.storage.local.set({themeMode:'light'})")
            settings.locator("#source-read-page").click()
            deadline = time.time() + 15
            while time.time() < deadline and rpc("getPlaybackState").get("state") != "PLAYING":
                page.wait_for_timeout(100)
            whole = rpc("getPlaybackState")
            check("explicit full-page read remains available without text preview", whole.get("state") == "PLAYING" and whole["meta"]["mode"] == "continuous" and whole["meta"]["totalBlocks"] > 1)
            rpc("stop")
            settings.close()
            page.evaluate("""() => {
              const p = document.createElement('p'); p.id='busy';p.textContent='更新期间也要显示喇叭。第二句话。';document.querySelector('main').prepend(p);
              window.busyTimer=setInterval(()=>p.classList.toggle('animated'),20);
            }""")
            wait(page, "document.querySelectorAll('#busy ra-block-trigger').length === 2")
            page.wait_for_timeout(450)
            check("continuous website mutations cannot starve speaker creation", page.locator("#busy ra-block-trigger").count() == 2)
            page.evaluate("clearInterval(window.busyTimer); document.querySelector('#busy').remove()")
            page.evaluate("document.querySelector('#sentences ra-block-trigger').remove()")
            wait(page, "document.querySelectorAll('#sentences ra-block-trigger').length === 3")
            check("speakers recover when a site removes only an injected marker", True)


            page.evaluate("""() => {const p1=document.createElement('p');p1.id='continue-drill';p1.textContent='连读验证第一句。连读验证第二句。';const p2=document.createElement('p');p2.id='continue-drill-2';p2.textContent='连读验证第二段。';document.querySelector('main').prepend(p2);document.querySelector('main').prepend(p1)}""")
            wait(page,"document.querySelectorAll('#continue-drill ra-block-trigger').length === 2")
            prior_calls = len(calls)
            page.locator('#continue-drill ra-block-trigger').first.get_by_role('button').click(modifiers=['Shift'])
            deadline = time.time()+10
            while time.time()<deadline and not (rpc('getPlaybackState').get('meta',{}).get('blockIndex',0) >= 1 and any(call.get('input') == '连读验证第二段。' for call in calls[prior_calls:])):
                page.wait_for_timeout(100)
            continuation_calls = [call.get('input') for call in calls[prior_calls:]]
            check("continuous playback merges same-paragraph sentences, prefetches, and advances to next paragraph", continuation_calls[:2] == ['连读验证第一句。连读验证第二句。','连读验证第二段。'] and rpc('getPlaybackState')['meta']['blockIndex'] >= 1)
            rpc('stop')
            page.evaluate("document.querySelector('#continue-drill').remove();document.querySelector('#continue-drill-2').remove()")

            page.locator("#sentences ra-block-trigger").nth(1).get_by_role("button").click()
            wait(page, "document.querySelector('#sentences ra-block-trigger[data-ra-active]') !== null")
            deadline = time.time() + 20
            state = {}
            while time.time() < deadline:
                state = rpc("getPlaybackState")
                if state.get("state") == "PLAYING":
                    break
                page.wait_for_timeout(150)
            check("short sentence plays even with original support site blocked", state.get("state") == "PLAYING")
            check("only the clicked sentence is sent", calls and calls[-1]["input"] == "第二句包含重点和链接。" and state["meta"]["totalBlocks"] == 1)
            rpc("stop")
            check("sentence click never follows the page link", page.url == BASE + "/")
            check("no upstream language detection or announcements", not any("detect-language" in url or "announcement" in url for url in requests))
            before_shift = len(calls)
            page.locator("#sentences ra-block-trigger").nth(2).get_by_role("button").click(modifiers=["Shift"])
            deadline = time.time() + 15
            while time.time() < deadline and rpc("getPlaybackState").get("state") != "PLAYING":
                page.wait_for_timeout(100)
            single = rpc("getPlaybackState")
            shift_calls = [call.get("input") for call in calls[before_shift:]]
            check("Shift click restores reading from the chosen sentence onward", single.get("state") == "PLAYING" and single["meta"]["mode"] == "continuous" and single["meta"]["totalBlocks"] > 1 and shift_calls and shift_calls[0] == "第三句话！")
            check("mini controls show state without copying webpage text", page.locator(".ra-mini-snippet").inner_text() in ["正在朗读", "正在准备语音", "已暂停"])
            rpc("stop")

            page.evaluate("""() => {
              const text=[...document.querySelector('#sentences strong').childNodes].find(n=>n.nodeType===3);
              const range=document.createRange();range.setStart(text,1);range.setEnd(text,2);
              window.getSelection().removeAllRanges();window.getSelection().addRange(range);
              document.querySelector('#sentences').dispatchEvent(new MouseEvent('mouseup',{bubbles:true}));
            }""")
            page.locator("[data-sel-act='continuous']").wait_for(state="visible")
            check("selection toolbar starts with continuation, then selected-text reading", page.locator('.ra-sel-bar button > span').all_inner_texts()[:2] == ['从此处开始','朗读'])

            page.locator('.ra-sel-pop.ra-visible').wait_for(state='visible')
            page.wait_for_timeout(200)
            page.screenshot(path=str(WORK / "selection-continue.png"))
            before_sel_cont = len(calls)
            page.locator("[data-sel-act='continuous']").click()
            deadline = time.time() + 15
            while time.time() < deadline and rpc("getPlaybackState").get("state") != "PLAYING":
                page.wait_for_timeout(100)
            selected = rpc("getPlaybackState")
            sel_cont_calls = [call.get("input") for call in calls[before_sel_cont:]]
            check("selection continuation starts exactly at the selected character and merges rest of paragraph", selected.get("state") == "PLAYING" and selected["meta"]["mode"] == "continuous" and sel_cont_calls and sel_cont_calls[0] == "点和链接。第三句话！")
            rpc("stop")
            page.evaluate("window.getSelection().removeAllRanges()")
            # Real web components (including nested comment roots) must work even
            # without a decorated article or a bubbling mouseup event.
            page.evaluate("""() => {
              const host=document.createElement('div');host.id='selection-fixtures';
              host.innerHTML='<div id="short-selection">词</div><div id="blocked-selection">26考研听这个够用了吗</div><div id="shadow-comment"></div>';
              document.querySelector('main').prepend(host);
              host.addEventListener('mouseup',e=>e.stopPropagation());
              const outer=host.querySelector('#shadow-comment').attachShadow({mode:'open'});
              outer.innerHTML='<section><div id="nested-comment"></div></section>';
              const inner=outer.querySelector('#nested-comment').attachShadow({mode:'open'});
              inner.innerHTML='<p style="font:18px/2 system-ui;margin:8px 0">26考研听这个够用了吗</p>';
              inner.addEventListener('mouseup',e=>e.stopPropagation());
            }""")

            def select_fixture(kind, text):
                page.evaluate("""([kind,text]) => {
                  document.querySelector('input').focus();
                  const el=kind==='shadow' ? document.querySelector('#shadow-comment').shadowRoot.querySelector('#nested-comment').shadowRoot.querySelector('p') : document.getElementById(kind);
                  const node=[...el.childNodes].find(n=>n.nodeType===3);
                  const range=document.createRange();range.setStart(node,0);range.setEnd(node,text.length);
                  getSelection().removeAllRanges();getSelection().addRange(range);
                  if(kind!=='short-selection') el.dispatchEvent(new MouseEvent('mouseup',{bubbles:true,composed:true}));
                }""", [kind,text])

            for kind, text in [('short-selection','词'),('blocked-selection','26考研听这个够用了吗'),('shadow','26考研听这个够用了吗')]:
                select_fixture(kind,text)
                speak=page.locator('[data-sel-act="speak"]')
                speak.wait_for(state='visible')
                speak.get_by_text('朗读', exact=True).wait_for(state='visible')
                check(kind + " selection toolbar is adjacent to the visible text", page.locator('.ra-sel-pop').evaluate("el=>{const r=el.getBoundingClientRect();return r.left>=0&&r.right<=innerWidth&&r.top>=0&&r.bottom<=innerHeight}"))
                speak.click()
                deadline=time.time()+15
                selected={}
                while time.time()<deadline:
                    selected=rpc('getPlaybackState')
                    if selected.get('state')=='PLAYING' and ''.join((selected.get('speechInfo') or {}).get('texts') or []).rstrip('.')==text:
                        break
                    page.wait_for_timeout(100)
                check(kind + " reads the exact selection despite unrelated input focus", selected.get('state')=='PLAYING' and selected.get('meta',{}).get('mode')=='selection' and ''.join((selected.get('speechInfo') or {}).get('texts') or []).rstrip('.')==text)
                rpc('stop')
                page.evaluate('getSelection().removeAllRanges()')
                page.locator('[data-sel-act="speak"]').wait_for(state='hidden')

            # Drag through actual shadow-root glyphs; the site's mouseup handler
            # stops propagation and pointer capture must still finish the gesture.
            glyph_bounds = page.locator('#shadow-comment #nested-comment p').evaluate("""el => {
              const range=document.createRange();range.selectNodeContents(el);const rect=range.getBoundingClientRect();
              return {left:rect.left,right:rect.right,y:(rect.top+rect.bottom)/2};
            }""")
            page.mouse.move(glyph_bounds['left']+1,glyph_bounds['y'])
            page.mouse.down()
            page.mouse.move(glyph_bounds['right']-1,glyph_bounds['y'],steps=20)
            page.mouse.up()
            page.locator('[data-sel-act="speak"]').wait_for(state='visible')
            check('native mouse drag in nested comments preserves the exact selection', page.evaluate('getSelection().toString()') == '26考研听这个够用了吗')
            page.keyboard.press('Shift+ArrowLeft')
            page.locator('[data-sel-act="speak"]').wait_for(state='visible')
            check('keyboard adjustment updates the selected text', page.evaluate('getSelection().toString()') == '26考研听这个够用了')
            page.keyboard.press('Shift+ArrowRight')
            page.locator('[data-sel-act="speak"]').wait_for(state='visible')
            page.wait_for_timeout(200)
            page.screenshot(path=str(WORK / 'shadow-comment-selection.png'))
            page.keyboard.press('Escape')
            page.locator('[data-sel-act="speak"]').wait_for(state='hidden')
            page.keyboard.press('Alt+s')
            deadline=time.time()+15
            selected={}
            while time.time()<deadline:
                selected=rpc('getPlaybackState')
                if selected.get('state')=='PLAYING' and ''.join((selected.get('speechInfo') or {}).get('texts') or []).rstrip('.')=='26考研听这个够用了吗':
                    break
                page.wait_for_timeout(100)
            check('shadow selection shortcut works with the toolbar dismissed', selected.get('state')=='PLAYING' and ''.join((selected.get('speechInfo') or {}).get('texts') or []).rstrip('.')=='26考研听这个够用了吗')
            rpc('stop')
            page.evaluate("getSelection().removeAllRanges();document.querySelector('#selection-fixtures').remove()")
            page.evaluate("window.frameworkText.data='框架更新后的第一句。更新后的第二句。'")
            wait(page, "document.querySelector('#react').textContent === '框架更新后的第一句。更新后的第二句。' && document.querySelectorAll('#react ra-block-trigger').length === 2")
            check("framework Text replacement removes stale split fragments", page.locator("#react").inner_text() == "框架更新后的第一句。更新后的第二句。")
            page.locator("#next").click()
            wait(page, "document.querySelectorAll('#sentences ra-block-trigger').length === 2")
            page.locator("#sentences ra-block-trigger").first.get_by_role("button").click()
            deadline = time.time() + 15
            while time.time() < deadline and (not calls or calls[-1].get("input") != "下一步已经更新。"):
                page.wait_for_timeout(100)
            check("SPA next step reads new text without refreshing", calls[-1]["input"] == "下一步已经更新。")
            rpc("stop")

            before = len(calls)
            page.locator("#bottom").scroll_into_view_if_needed()
            wait(page, "document.querySelectorAll('#bottom ra-block-trigger').length === 2")
            check("scroll recognizes sentences without synthesizing", len(calls) == before)
            page.evaluate("window.scrollTo(0,0)")
            wait(page, "document.querySelectorAll('#sentences ra-block-trigger').length === 2")
            for _ in range(3):
                result = rpc("ensureImmersive", [tab, True])
                assert result.get("ok"), result
            check("repeated reinjection leaves one UI and no duplicate speakers", page.locator("read-aloud-immersive-root").count() == 1 and page.locator("#sentences ra-block-trigger").count() == 2)
            before_tabs = worker.evaluate("async()=>(await chrome.tabs.query({})).length")
            page.locator('read-aloud-immersive-root .ra-fab-btn').click()
            panel = page.locator('read-aloud-immersive-root .ra-panel')
            panel.wait_for(state='visible')
            check("floating ball opens its original in-page panel without a new tab", panel.is_visible() and worker.evaluate("async()=>(await chrome.tabs.query({})).length") == before_tabs)
            check("floating panel keeps the original controls and top-right settings gear", panel.locator('[data-act="play-page"]').count() == 1 and panel.locator('[data-act="open-options"]').count() == 1 and panel.locator('[data-act="set-volume"]').count() == 1)
            page.locator('.ra-panel.ra-open').wait_for(state='visible')
            page.wait_for_timeout(220)
            page.screenshot(path=str(WORK/'floating-panel.png'))
            with context.expect_page() as opened:
                panel.locator('[data-act="open-options"]').click()
            settings = opened.value
            settings.wait_for_url('**/options.html?studio=1')
            settings.wait_for_load_state('networkidle')
            check("floating gear opens only a settings tab in the same browser", settings.evaluate("async()=>(await chrome.tabs.getCurrent()).windowId") == source_window and worker.evaluate("async()=>(await chrome.windows.getAll()).length") == window_count)
            worker.evaluate("async () => {const {immersiveSettings={}}=await chrome.storage.local.get('immersiveSettings');await chrome.storage.local.set({immersiveSettings:{...immersiveSettings,paragraphButtonMode:'off'}})}")
            wait(page, "document.querySelectorAll('#sentences ra-block-trigger').length === 0")
            settings.locator('#source-repair').click()
            wait(page, "document.querySelectorAll('#sentences ra-block-trigger').length === 2")
            check("explicit speaker recovery restores disabled page icons", True)
            settings.close()
            page.set_viewport_size({"width":360,"height":480})
            page.locator('read-aloud-immersive-root .ra-fab-btn').click()
            panel.wait_for(state='visible')
            page.wait_for_timeout(250)
            rect = panel.bounding_box()
            check("original floating panel stays inside narrow viewport", rect and rect['x']>=0 and rect['x']+rect['width']<=361 and rect['y']+rect['height']<=481)
            page.screenshot(path=str(WORK/'narrow-settings.png'))
            page.keyboard.press('Escape')
            page.set_viewport_size({"width":1280,"height":900})
            page.evaluate("document.querySelector('#react').textContent='失败测试。'")
            wait(page, "document.querySelector('#react ra-block-trigger') !== null")
            page.locator("#react").hover()
            page.locator("#react ra-block-trigger").first.get_by_role("button").click()
            page.wait_for_timeout(1800)
            check("API failure leaves loading state", rpc("getPlaybackState").get("state") == "STOPPED")
            page.evaluate("document.querySelector('#react').textContent='重试成功的一句话。'")
            wait(page, "document.querySelector('#react ra-block-trigger') !== null")
            page.locator("#react").hover()
            page.locator("#react ra-block-trigger").first.get_by_role("button").click()
            deadline = time.time() + 15
            while time.time() < deadline and rpc("getPlaybackState").get("state") != "PLAYING":
                page.wait_for_timeout(100)
            check("sentence retry recovers without restarting extension", rpc("getPlaybackState").get("state") == "PLAYING")
            rpc("stop")
            if '--fast' not in sys.argv:
                # A lost synthesis callback used to spin forever. Keep the actual
                # Speech pipeline and replace only the external engine callback.
                player = next(p for p in context.pages if "/player.html" in p.url)
                player.evaluate("() => {window.savedSpeak=customApiTtsEngine.speak;customApiTtsEngine.speak=()=>rxjs.NEVER}")
                page.evaluate("document.querySelector('#react').textContent='模拟语音服务一直没有回应。'")
                wait(page, "document.querySelector('#react ra-block-trigger') !== null")
                page.locator("#react").hover()
                page.locator("#react ra-block-trigger").first.get_by_role("button").click()
                page.wait_for_timeout(500)
                check("stalled synthesis reports loading", rpc("getPlaybackState").get("state") == "LOADING")
                print("Waiting for real 40-second synthesis timeout...", flush=True)
                deadline = time.time() + 44
                while time.time() < deadline and rpc("getPlaybackState").get("state") != "STOPPED":
                    page.wait_for_timeout(250)
                check("lost synthesis callback exits loading within timeout", rpc("getPlaybackState").get("state") == "STOPPED")
                player.evaluate("() => {customApiTtsEngine.speak=window.savedSpeak}")
                page.locator("#react").hover()
                page.locator("#react ra-block-trigger").first.get_by_role("button").click()
                deadline = time.time() + 15
                while time.time() < deadline and rpc("getPlaybackState").get("state") != "PLAYING":
                    page.wait_for_timeout(100)
                check("retry after actual timeout needs no extension restart", rpc("getPlaybackState").get("state") == "PLAYING")
                rpc("stop")
                player.close()
                worker.evaluate("() => {self.savedCreatePlayerTab=createPlayerTab;createPlayerTab=async()=>undefined}")
                started = time.time()
                timeout_result = worker.evaluate("async () => {try {await injectPlayer(null);return ''} catch(e) {return e.message} finally {createPlayerTab=self.savedCreatePlayerTab}}")
                check("missing player check-in times out and releases pending creation", "播放器" in timeout_result and time.time() - started < 13 and worker.evaluate("() => pendingPlayerInjection == null"))
                page.locator("#react").hover()
                page.locator("#react ra-block-trigger").first.get_by_role("button").click()
                deadline = time.time() + 15
                while time.time() < deadline and rpc("getPlaybackState").get("state") != "PLAYING":
                    page.wait_for_timeout(100)
                check("player initializes again after a missing check-in", rpc("getPlaybackState").get("state") == "PLAYING")
                rpc("stop")
            original_text = page.locator("#sentences").inner_text()
            with context.expect_event("serviceworker", timeout=15000) as restarted:
                worker.evaluate("() => {setTimeout(()=>chrome.runtime.reload(),50)}")
            worker = restarted.value
            connected = rpc("ensureImmersive", [tab])
            assert connected.get("ok"), connected
            page.wait_for_timeout(1800)
            check("extension reload reconnects without a page refresh", page.locator("read-aloud-immersive-root").count() == 1 and page.locator("#sentences ra-block-trigger").count() == 2 and page.locator("#sentences").inner_text() == original_text)
            page.locator("#sentences").hover()
            page.locator("#sentences ra-block-trigger").first.get_by_role("button").click()
            deadline = time.time() + 15
            while time.time() < deadline and rpc("getPlaybackState").get("state") != "PLAYING":
                page.wait_for_timeout(100)
            check("speech works after extension reload on the same page", rpc("getPlaybackState").get("state") == "PLAYING")
            rpc("stop")
            check("no old service requests", not any(any(domain in url for domain in ("readaloud.app", "readaloud.link", "ttstool.com", "lsdsoftware.com", "cxl-services.appspot.com")) for url in requests))
            hydration_page = context.new_page()
            hydration_page.on('pageerror', lambda err: errors.append(str(err)))
            hydration_page.goto(BASE + '/hydrating')
            hydration_page.wait_for_selector('#sentences ra-block-trigger')
            check("SSR page hydrates before any reading UI is injected", hydration_page.evaluate("window.hydrated === true && window.beforeHydration === false"))
            hydration_page.close()
            for route in ['/static-markup','/never-ready']:
                ready_page = context.new_page()
                ready_page.on('pageerror',lambda err:errors.append(str(err)))
                ready_page.goto(BASE+route)
                ready_page.wait_for_selector('#sentences ra-block-trigger',timeout=12000)
                ready_tab = worker.evaluate("async url=>(await chrome.tabs.query({})).find(tab=>tab.url===url).id",BASE+route)
                ready_popup = context.new_page()
                ready_popup.goto(f'chrome-extension://{extension}/action.html?tab={ready_tab}')
                ready_popup.wait_for_function("() => (document.querySelector('#status').textContent.includes('已连接'))",timeout=15000)
                check('bounded connection and speakers for '+route,ready_page.locator('#sentences ra-block-trigger').count()==3)
                ready_popup.close();ready_page.close()
            worker.evaluate("() => {self.savedReadiness=handlers.getPageReadiness;delete handlers.getPageReadiness}")
            legacy_bridge = context.new_page()
            legacy_bridge.goto(BASE+'/legacy-bridge')
            legacy_bridge.wait_for_selector('#sentences ra-block-trigger',timeout=6000)
            check('old worker without readiness probe cannot block speakers forever',True)
            worker.evaluate("() => {handlers.getPageReadiness=self.savedReadiness}")
            legacy_bridge.close()
            worker.evaluate("() => {self.savedEnsure=handlers.ensureImmersive;handlers.ensureImmersive=()=>new Promise(()=>{})}")
            stalled_popup = context.new_page()
            stalled_popup.goto(f'chrome-extension://{extension}/action.html?tab={tab}')
            stalled_popup.locator('#error').wait_for(state='visible',timeout=22000)
            check('popup connection timeout leaves recovery controls usable',not stalled_popup.locator('#repair').is_disabled() and '未完成' in stalled_popup.locator('#status').inner_text())
            worker.evaluate("() => {handlers.ensureImmersive=self.savedEnsure}")
            stalled_popup.locator('#repair').click()
            stalled_popup.wait_for_function("() => (document.querySelector('#status').textContent.includes('已连接'))",timeout=18000)
            check('popup reconnect recovers without restarting the extension',True)
            stalled_popup.close()
            check("no page JavaScript errors", not errors)
        finally:
            context.close()
finally:
    server.shutdown()
    server.server_close()
    (WORK / "result.json").write_text(json.dumps({"checks": checks, "errors": errors, "tts_requests": calls}, ensure_ascii=False, indent=2), encoding="utf-8")
    print("Evidence:", WORK, flush=True)
