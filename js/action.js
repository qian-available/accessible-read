"use strict";
const api = typeof browser !== "undefined" ? browser : chrome;
const byId = id => document.getElementById(id);
let sourceTab = null, settings = {}, saveQueue = Promise.resolve(), connectionGeneration = 0;

async function invoke(method, args = [], timeout = 18000) {
  let timer;
  try {
    const response = await Promise.race([
      api.runtime.sendMessage({dest:"serviceWorker",method,args}),
      new Promise((_, reject) => timer = setTimeout(() => reject(new Error("连接超时，请点击重新连接网页重试。")),timeout))
    ]);
    if (response && response.error) throw new Error(response.error.message || "操作失败");
    return response;
  } finally { clearTimeout(timer); }
}
function reportError(err) {
  byId("error").textContent = err.message || String(err);
  byId("error").hidden = false;
}
function webSource() { return !!sourceTab && /^(https?|file):/i.test(sourceTab.url || ""); }
function effectiveMode(s) {
  const host = webSource() ? new URL(sourceTab.url).hostname : "";
  const rule = (s.siteRules || {})[host] || {};
  return {rule, mode:rule.paragraphButtonMode || s.paragraphButtonMode || "hover"};
}
function render() {
  const s = settings.immersiveSettings || {};
  const {rule,mode} = effectiveMode(s);
  byId("enabled").checked = s.enabled !== false && !rule.disabled && mode !== "off";
  byId("mode").value = mode === "always" ? "always" : "hover";
  byId("selection").checked = s.selectionPopupEnabled !== false;
  const rate = Number(settings.rate) > 0 ? Number(settings.rate) : 1;
  const volume = typeof settings.volume === "number" ? settings.volume : 1;
  byId("rate").value = rate;
  byId("volume").value = volume;
  byId("rate-value").value = `${rate.toFixed(2).replace(/0$/, "")}×`;
  byId("volume-value").value = `${Math.round(volume * 100)}%`;
  const voiceName = settings.voiceName || "";
  if (voiceName && ![...byId("voice").options].some(option => option.value === voiceName)) byId("voice").add(new Option(voiceName,voiceName));
  byId("voice").value = voiceName;
  document.documentElement.dataset.theme = settings.themeMode || "system";
}
function save(patch, immersivePatch) {
  saveQueue = saveQueue.catch(() => {}).then(async () => {
    if (immersivePatch) {
      const {immersiveSettings: current = {}} = await api.storage.local.get("immersiveSettings");
      const next = Object.assign({},current,immersivePatch);
      if (webSource() && immersivePatch.paragraphButtonMode !== undefined) {
        const host = new URL(sourceTab.url).hostname;
        const rules = Object.assign({},current.siteRules);
        rules[host] = Object.assign({},rules[host],{disabled:false});
        delete rules[host].paragraphButtonMode;
        next.siteRules = rules;
      }
      patch.immersiveSettings = next;
    }
    await api.storage.local.set(patch);
    Object.assign(settings,patch);
    render();
  });
  return saveQueue;
}
async function connect(force = false) {
  const generation = ++connectionGeneration;
  byId("error").hidden = true;
  if (!webSource()) {
    byId("status").textContent = "可在此调整设置，在普通网页中使用句子喇叭。";
    byId("repair").disabled = true;
    return;
  }
  byId("repair").disabled = true;
  byId("status").textContent = "正在连接当前网页…";
  try {
    if (force) {
      const mode = effectiveMode(settings.immersiveSettings || {}).mode;
      await save({}, {enabled:true,paragraphButtonMode:mode === "off" ? "hover" : mode});
    }
    await api.storage.local.set({settingsSourceTabId:sourceTab.id});
    const result = await invoke("ensureImmersive",[sourceTab.id,force]);
    if (generation !== connectionGeneration) return;
    byId("status").textContent = result.active === false ? "网页朗读已关闭，可用上方开关开启。" : result.blockCount ? "网页已连接，点击原文后的喇叭即可朗读。" : "已连接，当前未识别到正文；可滚动页面或重新连接。";
  } catch (err) {
    if (generation !== connectionGeneration) return;
    byId("status").textContent = "网页连接未完成，可点击重新连接网页重试。";
    reportError(err);
  } finally {
    if (generation === connectionGeneration) byId("repair").disabled = false;
  }
}
async function init() {
  // Bind the controls before any asynchronous connection so settings never hang
  // behind a failed page probe and the full settings link remains usable.
  byId("options").onclick = () => saveQueue.then(() => invoke("openOptionsPage",[sourceTab && sourceTab.id])).catch(reportError);
  byId("open-api").onclick = () => saveQueue.then(() => invoke("openOptionsPage",[sourceTab && sourceTab.id,"custom-tts"])).catch(reportError);
  byId("open-pdf").onclick = () => {
    const url = new URL(api.runtime.getURL("pdf-viewer.html"));
    if (webSource() && /\.pdf$/i.test(new URL(sourceTab.url).pathname)) url.searchParams.set("url",sourceTab.url);
    api.tabs.create({windowId:sourceTab && sourceTab.windowId,url:url.href,active:true}).catch(reportError);
  };
  byId("repair").onclick = () => connect(true);
  byId("stop").onclick = () => invoke("stop").catch(reportError);
  byId("enabled").onchange = () => save({}, {enabled:true,paragraphButtonMode:byId("enabled").checked ? byId("mode").value : "off"}).then(() => connect()).catch(reportError);
  byId("mode").onchange = () => save({}, {paragraphButtonMode:byId("mode").value}).catch(reportError);
  byId("selection").onchange = () => save({}, {selectionPopupEnabled:byId("selection").checked}).catch(reportError);
  for (const key of ["rate","volume"]) {
    byId(key).oninput = () => byId(`${key}-value`).value = key === "volume" ? `${Math.round(Number(byId(key).value)*100)}%` : `${Number(byId(key).value).toFixed(2)}×`;
    byId(key).onchange = () => {
      const value = Number(byId(key).value), patch = {[key]:value};
      if (key === "rate") patch["rate" + (settings.voiceName || "")] = value;
      save(patch).catch(reportError);
      if (key === "rate") invoke("setRate",[value]).catch(reportError);
    };
  }
  byId("voice").onchange = () => invoke("setVoice",[byId("voice").value]).catch(reportError);
  const requestedTab = Number(new URLSearchParams(location.search).get("tab"));
  if (requestedTab > 0) sourceTab = await api.tabs.get(requestedTab).catch(() => null);
  if (!sourceTab) [sourceTab] = await api.tabs.query({active:true,currentWindow:true});
  settings = await api.storage.local.get(["immersiveSettings","voiceName","rate","volume","themeMode"]);
  render();
  api.storage.onChanged.addListener((changes, area) => {
    if (area !== "local") return;
    let changed = false;
    for (const key of ["immersiveSettings","voiceName","rate","volume","themeMode"]) {
      if (changes[key]) { settings[key] = changes[key].newValue; changed = true; }
    }
    if (changed) render();
  });
  connect();
  invoke("getVoicesList",[],10000).then(voices => {
    for (const voice of voices || []) {
      if (![...byId("voice").options].some(option => option.value === voice.voiceName)) byId("voice").add(new Option(voice.voiceName,voice.voiceName));
    }
    render();
  }).catch(reportError);
}
init().catch(err => { byId("status").textContent = "设置加载失败，请重新打开插件。"; reportError(err); });
