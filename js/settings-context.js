"use strict";
(function () {
  const api = typeof browser !== "undefined" ? browser : chrome;
  const $ = id => document.getElementById(id);
  let sourceId, generation = 0;
  async function invoke(method, args = []) {
    const response = await api.runtime.sendMessage({dest:"serviceWorker", method, args});
    if (response && response.error) throw new Error(response.error.message || "操作失败");
    return response;
  }
  async function connect(force = false) {
    const ownGeneration = ++generation;
    const {settingsSourceTabId} = await api.storage.local.get("settingsSourceTabId");
    sourceId = settingsSourceTabId;
    $("source-read-page").disabled = true;
    $("source-repair").disabled = true;
    if (sourceId == null) return;
    try {
      const source = await api.tabs.get(sourceId);
      if (ownGeneration !== generation) return;
      $("source-page-title").textContent = source.title || source.url;
      $("source-page-status").textContent = "正在连接网页…";
      if (force) {
        const {immersiveSettings: raw = {}} = await api.storage.local.get("immersiveSettings");
        const host = new URL(source.url).hostname;
        const rules = Object.assign({}, raw.siteRules);
        rules[host] = Object.assign({}, rules[host], {disabled:false});
        delete rules[host].paragraphButtonMode;
        const mode = raw.paragraphButtonMode === "always" ? "always" : "hover";
        await api.storage.local.set({immersiveSettings:Object.assign({}, raw, {enabled:true, paragraphButtonMode:mode, siteRules:rules})});
      }
      const result = await invoke("ensureImmersive", [sourceId, force]);
      if (ownGeneration !== generation) return;
      $("source-read-page").disabled = false;
      $("source-repair").disabled = false;
      $("source-page-status").textContent = result.active === false ? "网页喇叭已关闭，可在沉浸式局部朗读设置中开启。" : result.blockCount ? "已连接，附近识别 " + result.blockCount + " 句。划词可从选中位置连续朗读。" : "已连接，当前没有识别到正文。可滚动页面或点击恢复页内喇叭。";
    } catch (err) {
      if (ownGeneration !== generation) return;
      $("source-repair").disabled = false;
      $("source-page-status").textContent = err.message;
    }
  }
  $("source-repair").onclick = () => connect(true);
  $("source-read-page").onclick = () => invoke("playTab", [sourceId]).catch(err => $("source-page-status").textContent = err.message);
  $("source-stop").onclick = () => invoke("stop").catch(err => $("source-page-status").textContent = err.message);
  $("source-open-pdf").onclick = () => api.tabs.create({url:api.runtime.getURL("pdf-viewer.html")});
  api.storage.onChanged.addListener((changes, area) => {
    if (area === "local" && changes.settingsSourceTabId) connect();
  });
  connect();
})();
