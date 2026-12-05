"""Inspect the actual browser action popup via CDP, not an ordinary page mock."""
import base64
import json
import tempfile
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
WORK = Path(tempfile.mkdtemp(prefix="studio-native-popup-"))


class Handler(BaseHTTPRequestHandler):
    def log_message(self, *_):
        pass

    def do_GET(self):
        self.send_response(200)
        self.send_header("Content-Type", "text/html; charset=utf-8")
        self.end_headers()
        self.wfile.write("<!doctype html><html lang='zh-CN'><meta charset='utf-8'><title>原生弹窗验证</title><main><p>第一句话。第二句话。</p></main></html>".encode())


server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
threading.Thread(target=server.serve_forever, daemon=True).start()
try:
    with sync_playwright() as p:
        context = p.chromium.launch_persistent_context(
            str(WORK / "profile"),
            executable_path=r"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe",
            headless=True,
            args=[f"--disable-extensions-except={ROOT}", f"--load-extension={ROOT}", "--mute-audio"],
        )
        try:
            worker = context.service_workers[0] if context.service_workers else context.wait_for_event("serviceworker")
            page = context.pages[0]
            page.goto(f"http://127.0.0.1:{server.server_port}")
            page.wait_for_selector("ra-block-trigger")
            before = worker.evaluate("async()=>({windows:(await chrome.windows.getAll()).map(w=>w.id),tabs:(await chrome.tabs.query({})).length})")
            worker.evaluate("chrome.action.openPopup()")
            page.wait_for_timeout(700)
            session = context.new_cdp_session(page)
            target = next(item for item in session.send("Target.getTargets")["targetInfos"] if "/action.html" in item["url"])
            child = session.send("Target.attachToTarget", {"targetId": target["targetId"], "flatten": False})["sessionId"]
            messages, counter = {}, 0

            def receive(event):
                data = json.loads(event["message"])
                if "id" in data:
                    messages[data["id"]] = data

            session.on("Target.receivedMessageFromTarget", receive)

            def send(method, params):
                global counter
                counter += 1
                current = counter
                session.send("Target.sendMessageToTarget", {"sessionId": child, "message": json.dumps({"id": current, "method": method, "params": params})})
                for _ in range(100):
                    if current in messages:
                        result = messages[current]
                        assert "error" not in result, result
                        return result["result"]
                    page.wait_for_timeout(30)
                raise AssertionError(method + " timed out")

            def evaluate(expression):
                return send("Runtime.evaluate", {"expression": expression, "returnByValue": True})["result"].get("value")

            layout = json.loads(evaluate("JSON.stringify({width:innerWidth,height:innerHeight,body:document.body.scrollWidth,title:document.querySelector('h1').textContent,status:document.querySelector('#status').textContent,footerBottom:document.querySelector('footer').getBoundingClientRect().bottom,titleHeight:document.querySelector('h1').getBoundingClientRect().height})"))
            assert 440 <= layout["width"] <= 460, layout
            assert layout["body"] == 440 and layout["height"] <= 600, layout
            assert layout["footerBottom"] <= layout["height"] + 1, layout
            assert layout["titleHeight"] < 35 and "已连接" in layout["status"], layout
            print("PASS actual native popup is wide, connected, and its footer fits", layout, flush=True)
            screenshot = send("Page.captureScreenshot", {})
            (WORK / "native-popup.png").write_bytes(base64.b64decode(screenshot["data"]))
            picker = json.loads(evaluate("JSON.stringify({mode:document.getElementById('mode').value,appearance:getComputedStyle(document.getElementById('mode')).appearance,radius:getComputedStyle(document.getElementById('mode'),'::picker(select)').borderRadius})"))
            assert picker == {"mode":"hover","appearance":"base-select","radius":"12px"}, picker
            send("Runtime.evaluate", {"expression":"document.getElementById('mode').showPicker()", "userGesture":True})
            assert evaluate("document.getElementById('mode').matches(':open')"), "native popup picker did not open"
            screenshot = send("Page.captureScreenshot", {})
            (WORK / "native-popup-select.png").write_bytes(base64.b64decode(screenshot["data"]))
            send("Input.dispatchKeyEvent", {"type":"keyDown","key":"Escape","code":"Escape","windowsVirtualKeyCode":27})
            send("Input.dispatchKeyEvent", {"type":"keyUp","key":"Escape","code":"Escape","windowsVirtualKeyCode":27})
            print("PASS actual native popup defaults to hover and opens the styled menu", flush=True)
            evaluate("document.querySelector('#options').click();true")
            for _ in range(100):
                state = worker.evaluate("async()=>({windows:(await chrome.windows.getAll()).map(w=>w.id),tabs:await chrome.tabs.query({})})")
                settings = [tab for tab in state["tabs"] if "/options.html?studio=1" in tab["url"]]
                if settings:
                    break
                page.wait_for_timeout(50)
            assert state["windows"] == before["windows"] and len(settings) == 1, state
            assert settings[0]["windowId"] == before["windows"][0], state
            print("PASS full settings opens a tab in the same browser, no new window", flush=True)
            (WORK / "result.json").write_text(json.dumps({"layout": layout, "same_browser_settings_tab": True}, ensure_ascii=False, indent=2), encoding="utf-8")
        finally:
            context.close()
finally:
    server.shutdown()
    server.server_close()
    print("Evidence:", WORK, flush=True)
