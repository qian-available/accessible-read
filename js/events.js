
const apiSettingsReady = migrateApiOnlySettings()

async function migrateApiOnlySettings() {
  const stored = await brapi.storage.local.get(["apiServiceMigration", "voiceName", "preferredVoices"])
  if (stored.apiServiceMigration === 1) return
  const patch = {apiServiceMigration: 1}
  if (isRetiredVoiceName(stored.voiceName)) {
    patch.voiceName = ""
    patch.apiMigrationNotice = true
  }
  if (stored.preferredVoices) {
    patch.preferredVoices = Object.fromEntries(Object.entries(stored.preferredVoices)
      .filter(([, name]) => !isRetiredVoiceName(name)))
  }
  await brapi.storage.local.remove([
    "authToken", "gcpToken", "remoteConfig", "premiumVoiceList",
    "piperVoices", "supertonicVoices", "pocketTtsVoices", "nghiTtsVoices",
  ])
  await updateSettings(patch)
}

brapi.runtime.onInstalled.addListener(function() {
  installContentScripts()
  installContextMenus()
  syncActionPopup().catch(console.error)
  // Reconnect already-open pages after an extension update without reloading them.
  brapi.tabs.query({url: ["http://*/*", "https://*/*", "file://*/*"]})
    .then(tabs => Promise.allSettled(tabs.map(tab => ensureImmersive(tab.id))))
    .catch(console.error)
})

brapi.runtime.onStartup.addListener(function() {
  syncActionPopup().catch(console.error)
})

settingsChange$.pipe(rxjs.filter(changes => changes.showHighlighting))
  .subscribe(() => syncActionPopup().catch(console.error))

brapi.action.onClicked.addListener(function(tab) {
  activateReader(tab.id)
    .catch(handleHeadlessError)
})


/**
 * IPC handlers
 */
var handlers = {
  ensureOffscreen: makeOffscreenManager(brapi, self.clients),
  playText: playText,
  playTab: playTab,
  reloadAndPlayTab: reloadAndPlayTab,
  forceRefreshAndPlayTab: forceRefreshAndPlayTab,
  playBlocks: playBlocks,
  getVoicesList: getVoicesList,
  setVoice: setVoice,
  proxyCustomTtsFetch: proxyCustomTtsFetch,
  testCustomTtsProfile: testCustomTtsProfile,
  onPageContentChanged: onPageContentChanged,
  getTabContentSignature: getTabContentSignature,
  stop: stop,
  pause: pause,
  resume: resume,
  setRate: setRate,
  getPlaybackState: getPlaybackState,
  forward: forward,
  rewind: rewind,
  seek: seek,
  activateReader,
  openPopupWindow,
  openOptionsPage,
  ensureImmersive,
  getPageReadiness,
}

registerMessageListener("serviceWorker", handlers)

const latestTabSignatures = new Map()
const staleTabIds = new Set()

if (brapi.tabs && brapi.tabs.onRemoved) {
  brapi.tabs.onRemoved.addListener(function(tabId) {
    latestTabSignatures.delete(tabId)
    staleTabIds.delete(tabId)
  })
}

if (brapi.tabs && brapi.tabs.onUpdated) {
  brapi.tabs.onUpdated.addListener(function(tabId, changeInfo) {
    if (changeInfo.url || changeInfo.status == "loading") {
      handlePossibleTabStale(tabId, null).catch(() => {})
    }
  })
}


/**
 * Installers
 */
async function installContentScripts() {
  const scripts = [
    {
      matches: ["https://docs.google.com/document/*"],
      id: "google-docs",
      js: ["js/page/google-doc.js"],
      runAt: "document_start",
      world: "MAIN"
    },
  ]
  const registeredIds = await brapi.scripting.getRegisteredContentScripts({ids: scripts.map(x => x.id)})
    .then(scripts => scripts.map(x => x.id))
    .catch(err => {
      console.error(err)
      return []
    })
  if (registeredIds.length) {
    console.info("Already registered content scripts", registeredIds)
  }
  const scriptsToRegister = scripts.filter(script => !registeredIds.includes(script.id))
  for (const script of scriptsToRegister) {
    await brapi.scripting.registerContentScripts([script])
      .then(() => console.info("Successfully registered content script", script.id))
      .catch(err => console.error("Failed to register content script", script.id, err))
  }
}

function installContextMenus() {
  if (!brapi.contextMenus) return
  const createMenu = function() {
    brapi.contextMenus.create({
      id: "read-selection",
      title: brapi.i18n.getMessage("context_read_selection"),
      contexts: ["selection"]
    },
    function() {
      if (brapi.runtime.lastError) console.error(brapi.runtime.lastError)
      else console.info("Installed context menus")
    })
  }
  if (typeof brapi.contextMenus.removeAll === "function") {
    brapi.contextMenus.removeAll(createMenu)
  } else {
    createMenu()
  }
}


/**
 * Context menu handlers
 */
if (brapi.contextMenus)
brapi.contextMenus.onClicked.addListener(function(info, tab) {
  if (info.menuItemId == "read-selection")
    Promise.resolve()
      .then(function() {
        if (tab && tab.id != -1) return detectTabLanguage(tab.id)
        else return undefined
      })
      .then(function(lang) {
        return playText(info.selectionText, {lang: lang})
      })
      .catch(handleHeadlessError)
})


/**
 * Shortcut keys handlers
 */
if (brapi.commands)
brapi.commands.onCommand.addListener(function(command) {
  if (command == "play" || command == "pause") {
    getPlaybackState()
      .then(function(stateInfo) {
        switch (stateInfo.state) {
          case "PLAYING": return command == "pause" ? pause() : stop()
          case "PAUSED": return resume()
          case "STOPPED": return command === "play" ? playTab() : undefined
        }
      })
      .catch(handleHeadlessError)
  }
  else if (command == "stop") {
    stop()
      .catch(handleHeadlessError)
  }
  else if (command == "forward") {
    forward()
      .catch(handleHeadlessError)
  }
  else if (command == "rewind") {
    rewind()
      .catch(handleHeadlessError)
  }
})


/**
 * METHODS
 */
var currentTask = {
  task: null,
  isActive() {
    return this.task && this.task.isActive
  },
  begin(onCancel) {
    if (this.task) this.task.cancel()
    return this.task = {
      isActive: true,
      cancel() {
        if (!this.isActive) return
        this.isActive = false
        if (onCancel) onCancel()
      },
      check() {
        if (!this.isActive) throw Object.assign(new Error("Canceled"), {name: "CancellationException"})
      },
      end() {
        this.check()
        this.isActive = false
      }
    }
  },
  cancel() {
    if (this.task) {
      this.task.cancel()
      this.task = null
    }
  }
}

async function playText(text, opts) {
  await brapi.storage.local.remove("playingTabId")
  const hasPlayer = await stop().then(res => res == true, err => false)
  if (!hasPlayer) await injectPlayer(await getActiveTab())
  await sendToPlayer({method: "playText", args: [text, opts]})
}

async function playTab(tabId) {
  const tab = tabId ? await getTab(tabId) : await getActiveTab()
  if (!tab) throw new Error(JSON.stringify({code: "error_page_unreadable"}))
  if (!tab.url.startsWith(config.pdfViewerUrl)) {
    const pdfUrl = await resolvePdfSource(tab)
    if (pdfUrl) {
      await openPdfViewer(tab.id, pdfUrl)
      return playTab(tab.id)
    }
    await ensureImmersive(tab.id)
    const result = await brapi.tabs.sendMessage(tab.id, {dest: "immersiveReader", method: "readPage"}, {frameId: 0})
    if (result && result.error) throw new Error(result.error.message)
    return result
  }
  staleTabIds.delete(tab.id)
  latestTabSignatures.delete(tab.id)

  // Join repeated starts until preparation is canceled or playback reaches the player.
  let pending = pendingPlayTabs.get(tab.id)
  if (!pending) {
    const release = () => {
      if (pendingPlayTabs.get(tab.id) === pending) pendingPlayTabs.delete(tab.id)
    }
    pending = startPlayTab(tab, release).finally(release)
    pendingPlayTabs.set(tab.id, pending)
  }
  return pending
}

async function resolvePdfSource(tab) {
  if (!/^(https?|file):/i.test(tab.url || "")) return null
  if (/\.pdf$/i.test(new URL(tab.url).pathname)) return tab.url
  try {
    const [{result}] = await brapi.scripting.executeScript({
      target: {tabId: tab.id, frameIds: [0]},
      func: () => {
        if (document.contentType === "application/pdf") return {url: location.href}
        const embed = document.querySelector("embed[type='application/pdf'], object[type='application/pdf'], iframe[src*='.pdf' i]")
        const source = embed && (embed.getAttribute("src") || embed.getAttribute("data"))
        if (source && source !== "about:blank") return {url: new URL(source, location.href).href}
        return {html: /html/i.test(document.contentType || "")}
      }
    })
    if (result && result.url) return result.url
    if (result && result.html) return null
  } catch (_) {}
  if (!/^https?:/i.test(tab.url)) return null
  const type = await fetch(tab.url, {method: "HEAD", credentials: "include", signal: AbortSignal.timeout(5000)})
    .then(response => response.ok && response.headers.get("content-type") || "", () => "")
  return /application\/pdf/i.test(type) ? tab.url : null
}

async function forceRefreshAndPlayTab(tabId) {
  const tab = tabId ? await getTab(tabId) : await getActiveTab()
  if (!tab) throw new Error(JSON.stringify({code: "error_page_unreadable"}))
  staleTabIds.delete(tab.id)
  latestTabSignatures.delete(tab.id)
  currentTask.cancel()
  pendingPlayTabs.delete(tab.id)
  await sendToPlayer({method: "stop"}).catch(() => {})
  return playTab(tab.id)
}

async function playBlocks(blocks, startIndex, opts) {
  if (!Array.isArray(blocks) || !blocks.length) {
    throw new Error(JSON.stringify({code: "error_no_text"}))
  }
  opts = Object.assign({}, opts)
  const senderTabId = this && this.tab && this.tab.id
  let tab = null
  if (opts.tabId != null) {
    tab = await getTab(opts.tabId).catch(() => null)
  } else if (senderTabId != null) {
    opts.tabId = senderTabId
    tab = await getTab(senderTabId).catch(() => null)
  } else {
    tab = await getActiveTab().catch(() => null)
    if (tab) opts.tabId = tab.id
  }
  if (!opts.mode) opts.mode = "single"
  if (!opts.lang && tab && tab.id != null && tab.id !== -1) {
    opts.lang = await detectTabLanguage(tab.id).catch(() => undefined)
  }
  if (!opts.sourceSignature && tab && tab.id != null) {
    const sigInfo = await getTabContentSignature(tab.id).catch(() => null)
    if (sigInfo && sigInfo.signature) opts.sourceSignature = sigInfo.signature
  }

  const task = currentTask.begin()
  try {
    const hasPlayer = await sendToPlayer({method: "stop"}).then(res => res == true, () => false)
    task.check()
    if (!hasPlayer) {
      await injectPlayer(tab)
      task.check()
    }
    if (opts.tabId != null) {
      staleTabIds.delete(opts.tabId)
      latestTabSignatures.delete(opts.tabId)
      await brapi.storage.local.set({playingTabId: opts.tabId})
    } else {
      await brapi.storage.local.remove("playingTabId")
    }
    task.check()
  }
  finally {
    task.end()
  }
  await sendToPlayer({method: "playBlocks", args: [blocks, typeof startIndex == "number" ? startIndex : 0, opts]})
}

const pendingPlayTabs = new Map()

async function startPlayTab(tab, release) {
  const task = currentTask.begin(release)
  // Browser operations may finish after cancellation. Never continue the startup
  // or touch the player on behalf of a canceled request.
  async function checked(promise) {
    const result = await promise
    task.check()
    return result
  }
  try {
    if (!tab.url.startsWith(config.pdfViewerUrl)) throw new Error("网页全文朗读已移除，请使用句子喇叭。");
    staleTabIds.delete(tab.id)
    latestTabSignatures.delete(tab.id)
    await checked(brapi.storage.local.set({sourceUri: "pdfviewer:" + tab.id}))

    // Stop the old audio without canceling this startup task, as public stop() does.
    const hasPlayer = await checked(sendToPlayer({method: "stop"}).then(res => res == true, err => false))
    if (!hasPlayer) await checked(injectPlayer(tab))
    // The reader must not attribute the previous player's speech to this tab.
    await checked(brapi.storage.local.set({playingTabId: tab.id}))
  }
  finally {
    task.end()
  }
  // No async gap between releasing startup and handing cancellation to the player.
  release()
  await sendToPlayer({method: "playTab"})
  staleTabIds.delete(tab.id)
}

async function reloadAndPlayTab(tabId) {
  // Compatibility only. Never reload the user's webpage to start reading.
  return playTab(tabId)
}


function stop() {
  currentTask.cancel()
  staleTabIds.clear()
  return sendToPlayer({method: "stop"})
}

function pause() {
  return sendToPlayer({method: "pause"})
}

function isContentScriptSig(sig) {
  return typeof sig == "string" && sig.startsWith("sig_")
}

function recordTabSignature(tabId, info) {
  if (tabId == null || !info || !info.signature) return
  const slot = latestTabSignatures.get(tabId) || {cs: null, ir: null}
  const stamped = Object.assign({}, info, {updatedAt: Date.now()})
  if (isContentScriptSig(info.signature)) slot.cs = stamped
  else slot.ir = stamped
  latestTabSignatures.set(tabId, slot)
}

function getLatestMatchingSignature(tabId, referenceSig) {
  const slot = latestTabSignatures.get(tabId)
  if (!slot) return null
  if (referenceSig) {
    return isContentScriptSig(referenceSig) ? slot.cs : slot.ir
  }
  return slot.cs || slot.ir || null
}

async function resume() {
  const stateInfo = await getPlaybackState()
  if (stateInfo && stateInfo.state == "PAUSED" && stateInfo.meta && stateInfo.meta.sourceType == "tab" && stateInfo.meta.tabId != null) {
    const {spaAutoRefresh} = await getSettings(["spaAutoRefresh"])
    const mode = spaAutoRefresh || defaults.spaAutoRefresh || "auto-reset"
    if (mode == "auto-reset") {
      let stale = !!stateInfo.meta.isContentStale
      if (!stale && stateInfo.meta.sourceSignature) {
        const preferred = isContentScriptSig(stateInfo.meta.sourceSignature) ? "contentScript" : "immersiveReader"
        const live = await getTabContentSignature(stateInfo.meta.tabId, preferred).catch(() => null)
        if (live && live.signature && isContentScriptSig(live.signature) === isContentScriptSig(stateInfo.meta.sourceSignature) && live.signature !== stateInfo.meta.sourceSignature) {
          stale = true
        }
      }
      if (stale) {
        return forceRefreshAndPlayTab(stateInfo.meta.tabId)
      }
    }
  }
  return sendToPlayer({method: "resume"})
}

function setRate(rate) {
  return sendToPlayer({method: "setRate", args: [rate]})
}

function makeEmptyMeta() {
  return {
    sourceType: null,
    mode: null,
    tabId: null,
    activeBlockId: null,
    blockIndex: null,
    totalBlocks: null,
    sourceSignature: null,
    isContentStale: false,
  }
}

async function getPlaybackState() {
  if (currentTask.isActive()) {
    return {
      state: "LOADING",
      speechInfo: null,
      playbackError: null,
      playbackCompleted: false,
      meta: makeEmptyMeta(),
    }
  }
  try {
    const res = await sendToPlayer({method: "getPlaybackState"})
    if (!res) {
      return {
        state: "STOPPED",
        speechInfo: null,
        playbackError: null,
        playbackCompleted: false,
        meta: makeEmptyMeta(),
      }
    }
    const meta = Object.assign(makeEmptyMeta(), res.meta || {})
    if (res.state != "STOPPED" && meta.tabId != null) {
      const latest = getLatestMatchingSignature(meta.tabId, meta.sourceSignature)
      const sigMismatch = !!(latest && meta.sourceSignature && latest.signature !== meta.sourceSignature)
      meta.isContentStale = staleTabIds.has(meta.tabId) || sigMismatch
    } else {
      meta.isContentStale = false
    }
    return Object.assign({}, res, {meta})
  }
  catch (err) {
    return {
      state: "STOPPED",
      speechInfo: null,
      playbackError: null,
      playbackCompleted: false,
      meta: makeEmptyMeta(),
    }
  }
}

async function handlePossibleTabStale(tabId, newSignature) {
  if (tabId == null) return false
  const [{playingTabId, spaAutoRefresh}, stateInfo] = await Promise.all([
    brapi.storage.local.get(["playingTabId", "spaAutoRefresh"]),
    sendToPlayer({method: "getPlaybackState"}).catch(() => null),
  ])
  if (!stateInfo || stateInfo.state == "STOPPED") return false
  const activeTabId = (stateInfo.meta && stateInfo.meta.tabId != null) ? stateInfo.meta.tabId : playingTabId
  if (activeTabId !== tabId) return false

  const activeSig = stateInfo.meta && stateInfo.meta.sourceSignature
  let effectiveNewSig = newSignature
  if (activeSig && effectiveNewSig && isContentScriptSig(activeSig) !== isContentScriptSig(effectiveNewSig)) {
    // Re-query the matching signature producer to avoid comparing different hash algorithms
    const preferred = isContentScriptSig(activeSig) ? "contentScript" : "immersiveReader"
    const live = await getTabContentSignature(tabId, preferred).catch(() => null)
    if (live && live.signature && isContentScriptSig(live.signature) === isContentScriptSig(activeSig)) {
      effectiveNewSig = live.signature
    } else {
      return false
    }
  }
  if (effectiveNewSig && activeSig && activeSig === effectiveNewSig) {
    staleTabIds.delete(tabId)
    return false
  }

  staleTabIds.add(tabId)
  const mode = spaAutoRefresh || defaults.spaAutoRefresh || "auto-reset"
  if (mode == "auto-stop") {
    await stop().catch(() => {})
    staleTabIds.delete(tabId)
    return true
  }
  if (mode == "auto-reset" && stateInfo.state == "PAUSED" && stateInfo.meta && stateInfo.meta.sourceType == "tab") {
    await stop().catch(() => {})
    staleTabIds.delete(tabId)
    return true
  }
  return true
}

async function onPageContentChanged(info) {
  const tabId = (this && this.tab && this.tab.id != null) ? this.tab.id : (info && info.tabId)
  if (tabId == null || !info || !info.signature) return {ok: false}
  recordTabSignature(tabId, info)
  const stale = await handlePossibleTabStale(tabId, info.signature)
  return {ok: true, isStale: stale}
}

async function getTabContentSignature(tabId, preferredSource) {
  let targetTabId = tabId
  if (targetTabId == null) {
    if (this && this.tab && this.tab.id != null) targetTabId = this.tab.id
    else {
      const active = await getActiveTab().catch(() => null)
      targetTabId = active && active.id
    }
  }
  if (targetTabId == null) return null

  const order = preferredSource == "immersiveReader"
    ? ["immersiveReader", "contentScript"]
    : ["contentScript", "immersiveReader"]

  for (let i = 0; i < order.length; i++) {
    try {
      const res = await brapi.tabs.sendMessage(targetTabId, {dest: order[i], method: "getContentSignature"})
      if (res && !res.error && res.signature) {
        recordTabSignature(targetTabId, res)
        return res
      }
    } catch (_) {}
  }

  const fallbackRef = preferredSource == "immersiveReader" ? "ir" : (preferredSource == "contentScript" ? "sig_" : null)
  return getLatestMatchingSignature(targetTabId, fallbackRef)
}

async function getVoicesList() {
  await apiSettingsReady
  const [native, custom] = await Promise.all([
    getBrowserTtsVoices(),
    typeof customApiTtsEngine !== "undefined" ? customApiTtsEngine.getVoices() : [],
  ])
  const seen = new Set()
  return [...custom, ...native].filter(v => {
    if (!v?.voiceName || seen.has(v.voiceName) || (!isCustomApiVoice(v) && isRetiredVoiceName(v.voiceName))) return false
    seen.add(v.voiceName)
    return true
  }).map(v => ({...v,
    group: isCustomApiVoice(v) ? "custom" : isOfflineVoice(v) ? "offline" : "standard",
    isCustomApi: isCustomApiVoice(v), isOffline: isOfflineVoice(v), provider: v.provider || "system",
  }))
}

async function setVoice(voiceName) {
  await updateSettings({voiceName: voiceName || ""})
  return true
}

function isTrustedExtensionSender(sender) {
  if (!sender || sender === globalThis) return true
  if (sender.id && sender.id !== brapi.runtime.id) return false
  const extOrigin = brapi.runtime.getURL("")
  if (sender.url) return sender.url.startsWith(extOrigin)
  if (sender.origin) return extOrigin.startsWith(sender.origin + "/")
  return !sender.tab
}

function proxyCustomTtsFetch(req) {
  if (!isTrustedExtensionSender(this)) {
    return Promise.resolve({ok: false, status: 0, statusText: "", contentType: "", error: "拒绝非扩展页面的 TTS 代理请求"})
  }
  if (typeof executeProxyCustomTtsFetch !== "function") {
    return Promise.resolve({ok: false, status: 0, statusText: "", contentType: "", error: "Custom TTS 代理未加载"})
  }
  return executeProxyCustomTtsFetch(req)
}

async function testCustomTtsProfile(profile, sampleText) {
  if (!isTrustedExtensionSender(this)) {
    return {ok: false, error: "拒绝非扩展页面的 TTS 配置测试请求", latencyMs: 0}
  }
  const text = (sampleText && String(sampleText).trim())
    || "你好，这是无障碍听读的语音测试。Welcome to accessible listening."
  const started = Date.now()
  try {
    if (typeof customApiTtsEngine === "undefined") {
      throw new Error("Custom TTS 引擎未初始化")
    }
    const result = await customApiTtsEngine.synthesizeProfile(profile, text, {
      lang: (profile && profile.lang) || "zh-CN",
      bypassCache: true,
    })
    return {
      ok: true,
      dataUrl: result.dataUrl,
      contentType: result.contentType || "audio/mpeg",
      latencyMs: Date.now() - started,
    }
  } catch (err) {
    return {
      ok: false,
      error: (err && err.message) ? err.message : String(err),
      latencyMs: Date.now() - started,
    }
  }
}

function forward() {
  return sendToPlayer({method: "forward"})
}

function rewind() {
  return sendToPlayer({method: "rewind"})
}

function seek(n) {
  return sendToPlayer({method: "seek", args: [n]})
}



function handleHeadlessError(err) {
  console.error(err)
  //TODO: let user knows somehow
}

async function openPdfViewer(tabId, pdfUrl) {
  const parsed = new URL(pdfUrl)
  if (!["http:", "https:", "file:"].includes(parsed.protocol)) throw new Error("Unsupported PDF URL")
  await setTabUrl(tabId, brapi.runtime.getURL("pdf-viewer.html?url=" + encodeURIComponent(pdfUrl)))
  // Address each tab separately and bound the wait. No global, racy check-in
  // resolver that can be replaced by another PDF tab or miss an early check-in.
  const deadline = Date.now() + 15000
  while (Date.now() < deadline) {
    const ready = await brapi.runtime.sendMessage({dest: "pdfViewer:" + tabId, method: "isReady"}).catch(() => false)
    if (ready === true) return
    // tabs.update can return before the new navigation commits. During that
    // interval url is still the PDF and pendingUrl points to our reader.
    const current = await brapi.tabs.get(tabId)
    const viewerPrefix = brapi.runtime.getURL("pdf-viewer.html")
    if (current.url !== pdfUrl && !current.url.startsWith(viewerPrefix)
      && !(current.pendingUrl || "").startsWith(viewerPrefix)) throw new Error("PDF reader was closed")
    await new Promise(resolve => setTimeout(resolve, 100))
  }
  throw new Error("PDF 阅读器打开超时，请重新打开 PDF。")
}

async function contentScriptAlreadyInjected(tab, frameId) {
  const items = await brapi.scripting.executeScript({
    target: {
      tabId: tab.id,
      frameIds: frameId ? [frameId] : undefined,
    },
    func: function() {
      return typeof window.__readAloudContentScriptLoaded !== "undefined"
    }
  })
  return !!(items && items[0] && items[0].result == true)
}

async function injectContentScript(tab, frameId, extraScripts) {
  const baseCheck = await brapi.scripting.executeScript({
    target: {
      tabId: tab.id,
      frameIds: frameId ? [frameId] : undefined,
    },
    func: function() {
      return typeof brapi !== "undefined"
    }
  })
  const hasBase = !!(baseCheck && baseCheck[0] && baseCheck[0].result == true)
  const coreFiles = hasBase
    ? ["js/jquery-3.7.1.min.js", "js/content.js"]
    : [
        "js/rxjs.umd.min.js",
        "js/jquery-3.7.1.min.js",
        "js/defaults.js",
        "js/messaging.js",
        "js/content.js",
      ]
  await brapi.scripting.executeScript({
    target: {
      tabId: tab.id,
      frameIds: frameId ? [frameId] : undefined,
    },
    files: coreFiles
  })
  const files = extraScripts || await brapi.tabs.sendMessage(tab.id, {dest: "contentScript", method: "getRequireJs"})
  if (files.includes("js/content/pdf-doc.js")) {
    const [{result: pdfUrl}] = await brapi.scripting.executeScript({
      target: {tabId: tab.id},
      func: () => {
        const embed = document.querySelector("embed[type='application/pdf'], object[type='application/pdf']")
        const frame = document.querySelector("iframe[src*='.pdf' i]")
        const url = embed && (embed.getAttribute("src") || embed.getAttribute("data")) || frame && frame.getAttribute("src")
        return url && url !== "about:blank" ? new URL(url, location.href).href : location.href
      }
    })
    await openPdfViewer(tab.id, pdfUrl)
    return "pdfviewer"
  }
  await brapi.scripting.executeScript({
    target: {
      tabId: tab.id,
      frameIds: frameId ? [frameId] : undefined,
    },
    files: files
  })
  console.info("Content handler", files)
}

let pendingPlayerInjection

function injectPlayer(tab) {
  // A canceled start may still be creating the shared player. Reuse that work
  // instead of replacing its check-in listener or creating another player.
  if (!pendingPlayerInjection) {
    pendingPlayerInjection = createPlayer(tab).finally(() => pendingPlayerInjection = null)
  }
  return pendingPlayerInjection
}

async function createPlayer(tab) {
  const settings = await getSettings(["useEmbeddedPlayer"])
  let checkIn
  const promise = new Promise(resolve => checkIn = handlers.playerCheckIn = resolve)
  let createdTabId
  try {
    if (tab && settings.useEmbeddedPlayer
      //don't use embedded player if there are hosted tool voices installed
    ) {
      try {
        if (tab.incognito) {
          //https://developer.chrome.com/docs/extensions/mv3/manifest/incognito/
          throw new Error("Incognito tab")
        }
        await brapi.scripting.executeScript({
          target: {tabId: tab.id},
          func: createPlayerFrame
        })
      }
      catch (err) {
        console.warn("Cannot embed player", err)
        createdTabId = await createPlayerTab()
      }
    }
    else {
      createdTabId = await createPlayerTab()
    }
    await promiseTimeout(10000, "播放器未能启动，请再次点击句子喇叭重试。", promise)
  } catch (err) {
    if (createdTabId != null) await brapi.tabs.remove(createdTabId).catch(() => {})
    throw err
  } finally {
    if (handlers.playerCheckIn === checkIn) delete handlers.playerCheckIn
  }
}

function createPlayerFrame() {
  const brapi = (typeof chrome != 'undefined') ? chrome : (typeof browser != 'undefined' ? browser : {})
  const frame = document.createElement("iframe")
  frame.src = brapi.runtime.getURL("player.html")
  frame.style.position = "absolute"
  frame.style.height = "0"
  frame.style.borderWidth = "0"
  document.body.appendChild(frame)
}

async function createPlayerTab() {
  const tab = await brapi.tabs.create({
    url: "player.html?autoclose",
    index: 0,
    active: false,
  })
  await brapi.tabs.update(tab.id, {pinned: true})
  return tab.id
}



async function sendToPlayer(message) {
  message.dest = "player"
  const timeout = /^(playTab|playText|playBlocks|resume)$/.test(message.method) ? 45000 : 5000
  const result = await promiseTimeout(timeout, "播放器响应超时，请停止后再次点击句子喇叭。", brapi.runtime.sendMessage(message))
  if (result && result.error) throw result.error
  else return result
}
