// The toolbar has a quick popup; full settings open in the source browser's tab.
async function syncActionPopup() {
  await brapi.action.setPopup({popup:"action.html"})
}

async function onActionClicked(tab) {
  await ensureImmersive(tab.id)
  return brapi.tabs.sendMessage(tab.id,{dest:"immersiveReader",method:"openSettings"},{frameId:0})
}

let openingSettingsTab
function openSettingsTab(tabId, section) {
  if (openingSettingsTab) return openingSettingsTab
  openingSettingsTab = (async () => {
    const source = tabId != null ? await getTab(tabId).catch(() => null) : null
    if (source && /^(https?|file):/i.test(source.url || "")) {
      await brapi.storage.local.set({settingsSourceTabId:source.id})
    }
    const current = source ? {id:source.windowId} : await brapi.windows.getLastFocused()
    const url = brapi.runtime.getURL("options.html?studio=1")
    const existing = (await brapi.tabs.query({windowId:current.id,url:url + "*"}))[0]
    const settings = existing
      ? await brapi.tabs.update(existing.id,Object.assign({active:true},section ? {url:url + "#" + encodeURIComponent(section)} : {}))
      : await brapi.tabs.create({windowId:current.id,url:url + (section ? "#" + encodeURIComponent(section) : ""),active:true})
    return {windowId:settings.windowId,tabId:settings.id}
  })().finally(() => openingSettingsTab = null)
  return openingSettingsTab
}

const pendingImmersiveConnections = new Map()

function ensureImmersive(tabId, force = false) {
  if (pendingImmersiveConnections.has(tabId)) return pendingImmersiveConnections.get(tabId)
  const connecting = connectImmersive(tabId, force).finally(() => pendingImmersiveConnections.delete(tabId))
  pendingImmersiveConnections.set(tabId, connecting)
  return connecting
}

async function getPageReadiness() {
  const tabId = this && this.tab && this.tab.id
  if (tabId == null) return {ready:true}
  const [{result}] = await brapi.scripting.executeScript({
    target:{tabId,frameIds:[0]}, world:"MAIN",
    func: () => {
      if (document.readyState === "loading") return {ready:false}
      const next = !!document.querySelector('script#__NEXT_DATA__') || Array.from(document.scripts).some(script => script.src.includes('/_next/'))
      if (!next) return {ready:true}
      const prose = Array.from(document.querySelectorAll('main p, main h1, article p, article h1')).filter(el => el.getBoundingClientRect().height > 0).slice(0,100)
      const hydrated = el => {
        for (let node = el; node && node !== document.body; node = node.parentElement) {
          if (Object.keys(node).some(key => key.startsWith('__reactFiber'))) return true
        }
        return false
      }
      return {ready:!prose.length || prose.every(hydrated)}
    }
  })
  return result || {ready:false}
}

async function connectImmersive(tabId, force) {
  const tab = await getTab(tabId)
  if (!/^(https?|file):/i.test(tab.url || "")) {
    throw new Error("浏览器内部页面无法添加朗读按钮，请切换到普通网页。PDF 可在设置中打开。")
  }
  const ping = () => promiseTimeout(3000, "网页连接超时", brapi.tabs.sendMessage(tabId, {dest:"immersiveReader",method:"ping"}, {frameId:0}))
  const existing = await ping().catch(() => null)
  if (!force && existing && existing.ok && existing.ready && existing.version === "2.3.0") return existing
  try {
    if (force || !existing || existing.version !== "2.3.0") {
      await brapi.scripting.executeScript({target:{tabId,frameIds:[0]},files:["js/select-styles.js","js/immersive-styles.js","js/sentence-utils.js","js/immersive-reader.js"]})
    }
    const deadline = Date.now() + 15000
    do {
      const state = await ping().catch(() => null)
      if (state && state.ok && state.ready) return state
      await new Promise(resolve => setTimeout(resolve,100))
    } while (Date.now() < deadline)
    throw new Error("网页仍在初始化，请稍候点击恢复页内喇叭。")
  } catch (err) {
    if (/access|permission|gallery|extensions/i.test(err.message)) throw new Error("当前网页不允许注入朗读按钮，请检查扩展的站点访问权限。")
    throw err
  }
}

async function activateReader(tabId) {
  return onActionClicked(await getTab(tabId))
}

function openPopupWindow(tabId) { return openSettingsTab(tabId) }
function openOptionsPage(tabId, section) {
  return openSettingsTab(tabId != null ? tabId : this && this.tab && this.tab.id, section)
}
