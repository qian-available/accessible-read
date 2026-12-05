"""Regress Windows voice discovery, playback, migration and browser TTS errors.

Uses a temporary Edge profile with muted audio and no real API credentials.
"""
import tempfile
import time
from pathlib import Path
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
WORK = Path(tempfile.mkdtemp(prefix="studio-system-tts-"))


def check(name, condition):
    assert condition, name
    print("PASS", name, flush=True)


with sync_playwright() as p:
    context = p.chromium.launch_persistent_context(
        str(WORK / "profile"),
        executable_path=r"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe",
        headless=True,
        args=[f"--disable-extensions-except={ROOT}", f"--load-extension={ROOT}", "--mute-audio"],
    )
    try:
        worker = context.service_workers[0] if context.service_workers else context.wait_for_event("serviceworker")
        extension = worker.url.split("/")[2]
        errors = []
        page = context.new_page()
        page.on("pageerror", lambda err: errors.append(str(err)))
        page.goto(f"chrome-extension://{extension}/options.html")
        # Subscribe immediately: the first cold-start result must not stay empty.
        voices = page.evaluate("() => rxjs.firstValueFrom(voices$)")
        local = [v for v in voices if v.get("remote") is False and v.get("lang") == "zh-CN"]
        check("cold-start discovery retains installed Chinese voices", len(local) >= 1)
        raw = page.evaluate("() => new Promise(resolve => chrome.tts.getVoices(resolve))")
        native_names = {v["voiceName"] for v in raw if v.get("remote") is False}
        check("installed native voices are not filtered as retired services", native_names.issubset({v["voiceName"] for v in voices}))
        page.wait_for_function("names => names.every(name => [...document.querySelectorAll('#voices option')].some(option => option.value === name))", arg=list(native_names))
        check("settings dropdown exposes the installed native voices", True)
        listed = worker.evaluate("() => handlers.getVoicesList()")
        check("service-worker voice list agrees with settings", native_names.issubset({v["voiceName"] for v in listed}))
        automatic = page.evaluate("() => getSpeechVoice('', 'zh-CN')")
        check("Chinese auto selection chooses an offline system voice", automatic["voiceName"] in native_names and automatic["remote"] is False)

        migration = worker.evaluate("""async name => {
            await apiSettingsReady;
            await chrome.storage.local.set({apiServiceMigration:0, voiceName:name,
                preferredVoices:{zh:name,en:'Microsoft Aria (English, United States)'}});
            await migrateApiOnlySettings();
            return chrome.storage.local.get(['voiceName','preferredVoices']);
        }""", local[0]["voiceName"])
        check("migration preserves native selection and removes legacy cloud preferences", migration["voiceName"] == local[0]["voiceName"] and migration["preferredVoices"] == {"zh": local[0]["voiceName"]})
        names = ["Microsoft Huihui - Chinese (Simplified, PRC)", "Microsoft David - English (United States)", "Microsoft Joana Online (Natural) - Catalan", "Microsoft Xiaoxiao (Chinese, Mandarin)", "Piper retired"]
        retired = page.evaluate("names => names.map(isRetiredVoiceName)", names)
        check("offline and Edge Natural voices survive while retired integrations stay excluded", retired == [False, False, False, True, True])

        retry = worker.evaluate("""async () => {
            const original = brapi;
            let calls = 0;
            brapi = {tts:{getVoices(callback) {callback(++calls == 1 ? [] : [{voiceName:'Late voice'}]);}}};
            try { return {voices:await getBrowserTtsVoices(),calls}; }
            finally { brapi = original; }
        }""")
        check("empty initial discovery recovers without onVoicesChanged", retry["calls"] == 2 and retry["voices"][0]["voiceName"] == "Late voice")
        empty = worker.evaluate("""async () => {
            const original = brapi;
            let calls = 0;
            brapi = {tts:{getVoices(callback) {calls++; callback([]);}}};
            try { return {voices:await getBrowserTtsVoices(),calls}; }
            finally { brapi = original; }
        }""")
        check("machines with no voices finish discovery after bounded retries", empty == {"voices": [], "calls": 4})

        # Listing a configured API voice must still work alongside native voices.
        worker.evaluate("""() => chrome.storage.local.set({customTtsProfiles:[{id:'system-qa',name:'System QA',enabled:true,
            provider:'openai-compatible',baseUrl:'http://127.0.0.1:1/v1',model:'silent',voice:'silent',voiceLabel:'Silent',lang:'zh-CN'}]})""")
        page.wait_for_function("() => [...document.querySelectorAll('#voices option')].some(option => option.value === 'CustomAPI [System QA] Silent')")
        listed = worker.evaluate("() => handlers.getVoicesList()")
        check("custom API and native voices coexist", any(v.get("isCustomApi") for v in listed) and native_names.issubset({v["voiceName"] for v in listed}))
        page.screenshot(path=str(WORK / "system-voices.png"), full_page=True)
        page.close()
        worker.evaluate("() => chrome.storage.local.set({customTtsProfiles:[],volume:0,useEmbeddedPlayer:false})")

        def rpc(method, args=None):
            return worker.evaluate("([method,args]) => handlers[method].apply({},args)", [method, args or []])

        def wait_state(expected, timeout=20):
            deadline = time.monotonic() + timeout
            while time.monotonic() < deadline:
                state = rpc("getPlaybackState")
                if state["state"] == expected:
                    return state
                if state.get("playbackError"):
                    raise AssertionError(state)
                worker.evaluate("() => new Promise(resolve => setTimeout(resolve, 100))")
            raise AssertionError(f"Timed out waiting for {expected}: {state}")

        for index, voice in enumerate(local):
            worker.evaluate("name => chrome.storage.local.set({voiceName:name})", voice["voiceName"])
            rpc("playText", ["你好。这是系统语音测试。", {"lang": "zh-CN"}])
            player = next(item for item in context.pages if "/player.html" in item.url)
            if index == 0:
                player.on("pageerror", lambda err: errors.append(str(err)))
            state = wait_state("PLAYING")
            check("real system playback starts: " + voice["voiceName"], state["speechInfo"]["engine"] == "System" and state["speechInfo"]["voiceName"] == voice["voiceName"])
            if index == 0:
                rpc("pause")
                check("system playback pauses", rpc("getPlaybackState")["state"] == "PAUSED")
                rpc("resume")
                wait_state("PLAYING")
                check("system playback resumes", True)
            state = wait_state("STOPPED")
            check("real system playback finishes without error: " + voice["voiceName"], state.get("playbackCompleted") is True and not state.get("playbackError"))

        # Exercise failures through Speech, including the callback-only path
        # which previously left playback loading until its generic timeout.
        for mode, expected in [("event", "Network synthesis failed"), ("callback", "No matching voice"), ("empty", "系统语音播放失败")]:
            result = player.evaluate("""mode => new Promise(resolve => {
                const original = brapi, originalEngine = browserTtsEngine;
                const runtime = {};
                brapi = {runtime, tts:{
                    speak(text, options, callback) {queueMicrotask(() => {
                        if (mode == 'callback') {
                            runtime.lastError = {message:'No matching voice'};
                            callback();
                            delete runtime.lastError;
                        } else options.onEvent({type:'error',errorMessage:mode == 'event' ? 'Network synthesis failed' : ''});
                    });}, stop(){}, pause(){}, resume(){}, isSpeaking(callback){callback(false);}
                }};
                browserTtsEngine = new BrowserTtsEngine();
                const speech = new Speech(['测试。'], {voice:{voiceName:'Test system voice',remote:true},lang:'zh-CN',rate:1,volume:0});
                const timer = setTimeout(() => finish({timeout:true}), 2000);
                function finish(result) {
                    clearTimeout(timer);
                    speech.stop();
                    brapi = original;
                    browserTtsEngine = originalEngine;
                    resolve(result);
                }
                speech.onEnd = error => finish({message:error?.message, isError:error instanceof Error});
                speech.play();
            })""", mode)
            check("browser TTS " + mode + " error reaches playback immediately", not result.get("timeout") and result.get("isError") and expected in result.get("message", ""))

        check("system TTS regression has no page exceptions", not errors)
        print("Evidence:", WORK, flush=True)
    finally:
        context.close()
