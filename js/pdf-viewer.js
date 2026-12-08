
import * as pdfjs from "./vendor/pdfjs/build/pdf.mjs";
import { textItemsToReadingBlocks, readingBlocksToParagraphTexts, readingRangesForSpeech } from "./pdf-text.mjs";
import { PdfReadingSurface } from "./pdf-reading-surface.mjs";
import { PdfOutline } from "./pdf-outline.mjs";

pdfjs.GlobalWorkerOptions.workerSrc = brapi.runtime.getURL("js/vendor/pdfjs/build/pdf.worker.mjs");
const $ = id => document.getElementById(id);
const tab = await brapi.tabs.getCurrent();
let pdf = null;
let loadingTask = null;
let loadPromise = Promise.resolve();
let currentPage = 0;
let documentUrl = "";
let generation = 0;
let playingState = "STOPPED";
let playbackPoll = false;
const textCache = new Map();
let pendingStart = null;
let activePage = 0;
let activeBlocks = [];
let singleHighlight = null;
let selection = null;
let speechSequence = 0;
const narrowScreen = window.matchMedia("(max-width: 760px)");

function sidebarPreference() {
  try { return localStorage.getItem("pdf-sidebar-collapsed") === "true"; }
  catch (_) { return false; }
}

function setSidebarCollapsed(collapsed, persist = true) {
  const toggle = $("toggle-sidebar");
  if (collapsed && $("sidebar-content").contains(window.document.activeElement)) toggle.focus({preventScroll: true});
  window.document.body.dataset.sidebarCollapsed = String(collapsed);
  toggle.setAttribute("aria-expanded", String(!collapsed));
  toggle.setAttribute("aria-label", collapsed ? "展开侧栏" : "收起侧栏");
  toggle.title = collapsed ? "展开侧栏" : "收起侧栏";
  window.document.querySelector(".rail-actions").hidden = !collapsed;
  if (persist) {
    try { localStorage.setItem("pdf-sidebar-collapsed", String(collapsed)); } catch (_) {}
  }
}

setSidebarCollapsed(narrowScreen.matches || sidebarPreference(), false);
$("toggle-sidebar").onclick = () => setSidebarCollapsed(window.document.body.dataset.sidebarCollapsed !== "true");
$("rail-outline").onclick = () => setSidebarCollapsed(false);
narrowScreen.addEventListener("change", () => setSidebarCollapsed(narrowScreen.matches || sidebarPreference(), false));

const surface = new PdfReadingSurface($("preview"), {
  onPageChange: updatePageControls,
  onLocationChange: location => outline.updateLocation(location),
  onPageReady: index => { if (index === currentPage) updatePageStatus(index); },
  onRead: (page, block, continuous) => run(() => readFrom(page, block, continuous)),
  onScroll: () => { if (selection && !$("selection-tools").hidden) showSelectionTools(); },
  onError: error => status(error.message || "这一页加载失败，请重新打开 PDF。", true)
});
try { $("sentence-hints").checked = localStorage.getItem("pdf-sentence-hints") !== "false"; } catch (_) {}
surface.setSentenceHints($("sentence-hints").checked);
$("sentence-hints").onchange = event => {
  surface.setSentenceHints(event.target.checked);
  try { localStorage.setItem("pdf-sentence-hints", String(event.target.checked)); } catch (_) {}
};
const shortcutDefaults = {readSelection: "Alt+S", readHoverContinuous: "Alt+C", togglePlayPause: "Alt+Space"};
let shortcuts = {...shortcutDefaults};
function updateShortcuts(settings) {
  shortcuts = {...shortcutDefaults, ...settings?.shortcuts};
  window.document.querySelectorAll("[data-shortcut]").forEach(label => { label.textContent = shortcuts[label.dataset.shortcut]; });
}
brapi.storage.local.get("immersiveSettings").then(data => updateShortcuts(data.immersiveSettings));
brapi.storage.onChanged.addListener((changes, area) => {
  if (area === "local" && changes.immersiveSettings) updateShortcuts(changes.immersiveSettings.newValue);
});
const outline = new PdfOutline($("outline-list"), $("outline-status"), async (page, destination) => {
  await navigate(page, destination);
  if (narrowScreen.matches) setSidebarCollapsed(true, false);
});

function status(message, error = false) {
  $("status").textContent = message;
  $("status").dataset.error = String(error);
}

registerMessageListener("pdfViewer:" + tab.id, {
  isReady: () => true,
  getDocumentInfo: async () => {
    await requireDocument();
    return { url: documentUrl || location.href, title: document.title };
  },
  getCurrentIndex: async () => { await requireDocument(); return currentPage; },
  getTexts: async (index, quietly) => {
    await requireDocument();
    if (!Number.isInteger(index) || index < 0 || index >= pdf.numPages) return null;
    const data = await getPageData(index);
    if (quietly) return readingBlocksToParagraphTexts(data.blocks);
    activePage = index;
    activeBlocks = data.blocks;
    if (pendingStart?.page === index) {
      activeBlocks = data.blocks.slice(pendingStart.block);
      if (activeBlocks.length && pendingStart.offset) activeBlocks[0] = sliceBlock(activeBlocks[0], pendingStart.offset);
      pendingStart = null;
    }
    await surface.showPage(index, currentPage !== index);
    updatePageStatus(index);
    return readingBlocksToParagraphTexts(activeBlocks);
  }
});

async function requireDocument() {
  await loadPromise;
  if (!pdf) throw new Error("请先在 PDF 朗读页面选择文件或打开链接。");
}

async function getPageData(index) {
  if (!textCache.has(index)) {
    const document = pdf;
    const promise = document.getPage(index + 1).then(async page => {
      const content = await page.getTextContent();
      return {page, content, blocks: textItemsToReadingBlocks(content.items)};
    });
    textCache.set(index, promise);
    promise.catch(() => { if (textCache.get(index) === promise) textCache.delete(index); });
  }
  return textCache.get(index);
}

function updatePageControls(index) {
  currentPage = index;
  $("page-number").value = index + 1;
  $("previous").disabled = index === 0;
  $("next").disabled = index === pdf.numPages - 1;
  updatePageStatus(index);
}

async function updatePageStatus(index) {
  const version = generation;
  const data = await getPageData(index).catch(() => null);
  if (!data || generation !== version || currentPage !== index) return;
  status(data.blocks.length ? ""
    : "本页没有可朗读文字，需要 OCR 文字识别。连续朗读会跳过空白页。");
}

async function load(source, name, url = "") {
  const version = ++generation;
  surface.clear();
  outline.clear();
  pendingStart = singleHighlight = selection = null;
  activeBlocks = [];
  $("selection-tools").hidden = true;
  // A fresh reader can be opening as part of playTab startup. Calling the
  // public stop() then would cancel that very startup.
  if (loadingTask) await bgPageInvoke("stop").catch(() => {});
  const previous = loadingTask;
  loadingTask = null;
  pdf = null;
  textCache.clear();
  $("document").hidden = true;
  $("reader-controls").hidden = $("outline-section").hidden = true;
  $("rail-play").disabled = true;
  status("正在打开 PDF…");
  if (previous) await previous.destroy().catch(() => {});
  if (version !== generation) return;
  try {
    if (typeof source === "function") source = await source();
    if (version !== generation) return;
    const task = loadingTask = pdfjs.getDocument({
      data: source,
      cMapUrl: brapi.runtime.getURL("js/vendor/pdfjs/cmaps/"),
      cMapPacked: true,
      standardFontDataUrl: brapi.runtime.getURL("js/vendor/pdfjs/standard_fonts/"),
      wasmUrl: brapi.runtime.getURL("js/vendor/pdfjs/wasm/"),
      iccUrl: brapi.runtime.getURL("js/vendor/pdfjs/iccs/"),
      isEvalSupported: false,
      useWasm: false,
    });
    task.onPassword = (update, reason) => requestPassword(task, update, reason);
    const document = await task.promise;
    if (version !== generation) return;
    pdf = document;
    documentUrl = url;
    currentPage = 0;
    $("document-name").textContent = name;
    $("document-name").title = name;
    window.document.title = name + " · PDF 朗读";
    $("page-count").textContent = document.numPages;
    $("page-number").max = document.numPages;
    $("welcome").hidden = true;
    $("document").hidden = false;
    $("reader-controls").hidden = $("outline-section").hidden = false;
    $("rail-play").disabled = false;
    updatePageControls(0);
    await surface.open(document, getPageData);
    if (version === generation) outline.load(document).then(() => {
      if (version === generation) outline.updateLocation(surface.location());
    });
  } catch (error) {
    if (version !== generation) return;
    pdf = null;
    surface.clear();
    outline.clear();
    $("document").hidden = true;
    $("reader-controls").hidden = $("outline-section").hidden = true;
    $("rail-play").disabled = true;
    $("welcome").hidden = false;
    const message = error.name === "PasswordException" ? "密码不正确，请重新打开文件。"
      : error.name === "InvalidPDFException" ? "这个文件不是有效的 PDF，或文件已损坏。"
      : error.message || "PDF 打开失败，请重新选择文件。";
    status(message, true);
    throw new Error(message);
  }
}

function startLoad(source, name, url) {
  loadPromise = load(source, name, url);
  // Speech requests still observe the rejection; the UI also handles it below.
  loadPromise.catch(() => {});
  return loadPromise;
}

function requestPassword(task, update, reason) {
  const dialog = $("password-dialog");
  $("password-hint").textContent = reason === pdfjs.PasswordResponses.INCORRECT_PASSWORD
    ? "密码不正确，请重新输入。" : "输入 PDF 的打开密码。";
  $("pdf-password").value = "";
  if (!dialog.open) dialog.showModal();
  $("pdf-password").focus();
  $("password-form").onsubmit = event => {
    event.preventDefault();
    const password = $("pdf-password").value;
    dialog.close();
    $("pdf-password").value = "";
    update(password);
  };
  const cancel = () => {
    dialog.close();
    $("pdf-password").value = "";
    status("已取消打开加密 PDF，请重新选择文件。", true);
    task.destroy().catch(() => {});
  };
  dialog.oncancel = event => { event.preventDefault(); cancel(); };
  $("cancel-password").onclick = cancel;
}

function sliceBlock(block, offset) {
  const chars = block.chars.slice(offset);
  const ranges = [];
  for (const char of chars) {
    if (char.itemIndex == null) continue;
    const previous = ranges.at(-1);
    if (previous?.itemIndex === char.itemIndex && previous.end === char.offset) previous.end++;
    else ranges.push({itemIndex: char.itemIndex, start: char.offset, end: char.offset + 1});
  }
  return {text: chars.map(char => char.char).join(""), chars, ranges, paragraphIndex: block.paragraphIndex};
}

async function readFrom(page, block, continuous, offset = 0) {
  const version = generation;
  const data = await getPageData(page);
  if (version !== generation || !data.blocks[block]) return;
  $("selection-tools").hidden = true;
  window.getSelection()?.removeAllRanges();
  await bgPageInvoke("stop");
  if (version !== generation) return;
  await surface.showPage(page, currentPage !== page);
  if (version !== generation) return;
  if (continuous) {
    singleHighlight = null;
    pendingStart = {page, block, offset};
    try { await bgPageInvoke("playTab", [tab.id]); }
    catch (error) { pendingStart = null; throw error; }
  } else {
    pendingStart = null;
    const sentence = sliceBlock(data.blocks[block], offset);
    const id = "pdf-" + generation + "-" + page + "-" + block + "-" + ++speechSequence;
    singleHighlight = {key: id, pageIndex: page, ranges: sentence.ranges};
    await bgPageInvoke("playBlocks", [[{id, text: sentence.text}], 0, {tabId: tab.id, mode: "single"}]);
  }
}

function showSelectionTools() {
  selection = surface.selection();
  surface.root.dataset.hasSelection = String(!!selection);
  const toolbar = $("selection-tools");
  toolbar.hidden = !selection;
  if (!selection) return;
  const canContinue = Number.isInteger(selection.blockIndex);
  $("read-from-selection").hidden = !canContinue;
  $("read-selection").classList.toggle("primary", !canContinue);
  $("copy-selection").title = "复制选中文字";
  surface.records.forEach(record => surface.clearHover(record));
  const bounds = $("preview").getBoundingClientRect();
  toolbar.style.maxWidth = Math.max(1, Math.min(window.innerWidth - 24, bounds.width - 16)) + "px";
  const rects = Array.from(selection.range.getClientRects()).filter(rect => rect.width && rect.height && rect.bottom > bounds.top && rect.top < bounds.bottom && rect.right > bounds.left && rect.left < bounds.right);
  const native = window.getSelection();
  const backward = native.focusNode === selection.range.startContainer && native.focusOffset === selection.range.startOffset;
  const rect = backward ? rects[0] : rects.at(-1);
  if (!rect) { toolbar.hidden = true; return; }
  toolbar.style.left = Math.max(bounds.left + 8, Math.min(window.innerWidth - toolbar.offsetWidth - 8, rect.left + rect.width / 2 - toolbar.offsetWidth / 2)) + "px";
  const above = rect.top - toolbar.offsetHeight - 8;
  toolbar.style.top = Math.max(bounds.top + 8, Math.min(window.innerHeight - toolbar.offsetHeight - 8, above >= bounds.top + 8 ? above : rect.bottom + 8)) + "px";
}

window.document.addEventListener("selectionchange", showSelectionTools);
$("selection-tools").onmousedown = event => event.preventDefault();
async function readSelection(selected = surface.selection()) {
  if (!selected) return;
  const id = "pdf-selection-" + generation + "-" + ++speechSequence;
  singleHighlight = {key: id, pages: selected.pages};
  $("selection-tools").hidden = true;
  // Glyph offsets survive page eviction and resizing. The speech text remains
  // the exact selection, including a partial sentence.
  window.getSelection()?.removeAllRanges();
  await bgPageInvoke("playBlocks", [[{id, text: selected.text}], 0, {tabId: tab.id, mode: "selection"}]);
}
$("read-selection").onclick = () => run(() => readSelection(selection));
$("read-from-selection").onclick = () => {
  const selected = selection;
  if (selected && Number.isInteger(selected.blockIndex)) run(() => readFrom(selected.pageIndex, selected.blockIndex, true, selected.charOffset));
};
$("copy-selection").onclick = () => run(async () => {
  if (!selection) return;
  await navigator.clipboard.writeText(selection.text);
  $("copy-selection").title = "已复制";
});
$("close-selection").onclick = () => { $("selection-tools").hidden = true; };
function matchesShortcut(event, shortcut) {
  const parts = String(shortcut || "").toLowerCase().split("+").map(part => part.trim());
  const key = parts.at(-1);
  return event.altKey === parts.includes("alt") && event.ctrlKey === (parts.includes("ctrl") || parts.includes("control"))
    && event.shiftKey === parts.includes("shift") && event.metaKey === (parts.includes("meta") || parts.includes("cmd"))
    && (key === "space" ? event.code === "Space" : event.key.toLowerCase() === key || event.code.toLowerCase() === "key" + key);
}
window.document.addEventListener("keydown", event => {
  if (event.key === "Escape") { $("selection-tools").hidden = true; return; }
  if (event.repeat || event.isComposing || !pdf || event.target.closest("input:not([type='checkbox']):not([type='radio']), textarea, select, [contenteditable='true']")) return;
  if (matchesShortcut(event, shortcuts.readSelection)) {
    event.preventDefault();
    const selected = surface.selection();
    if (selected) run(() => readSelection(selected));
    else status("请先选中要朗读的文字。");
  } else if (matchesShortcut(event, shortcuts.readHoverContinuous)) {
    event.preventDefault();
    const selected = surface.selection();
    const target = selected && Number.isInteger(selected.blockIndex) ? selected : surface.hovered;
    if (target) run(() => readFrom(target.pageIndex, target.blockIndex, true, target.charOffset || 0));
    else status("请先选中文字，或把鼠标移到要开始朗读的句子上。");
  } else if (matchesShortcut(event, shortcuts.togglePlayPause)) {
    event.preventDefault();
    run(() => playingState === "PLAYING" ? bgPageInvoke("pause") : playingState === "PAUSED" ? bgPageInvoke("resume") : readFrom(currentPage, 0, true));
  }
});
window.addEventListener("resize", () => { $("selection-tools").hidden = true; });

async function run(action) {
  try { await action(); }
  catch (error) { status(error.message || String(error), true); }
}

function openFile(file) {
  if (!file) return;
  if (!/\.pdf$/i.test(file.name) && file.type !== "application/pdf") {
    status("请选择 PDF 文件。", true);
    return;
  }
  run(() => startLoad(async () => new Uint8Array(await file.arrayBuffer()), file.name));
}

async function openUrl(value) {
  const url = new URL(value);
  if (!["http:", "https:", "file:"].includes(url.protocol)) throw new Error("只支持 HTTP、HTTPS 或本地 PDF 文件。");
  if (url.protocol === "file:" && !await brapi.extension.isAllowedFileSchemeAccess()) {
    status("浏览器尚未允许扩展访问本地文件。请点击「打开 PDF」选择这个文件，无需上传。", true);
    return;
  }
  const name = decodeURIComponent(url.pathname.split("/").pop() || "PDF 文档");
  await startLoad(async () => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 30000);
    try {
      const response = await fetch(url.href, { credentials: "include", signal: controller.signal });
      if (!response.ok) throw new Error("PDF 下载失败（HTTP " + response.status + "），请检查链接或选择已下载的文件。");
      return new Uint8Array(await response.arrayBuffer());
    } catch (error) {
      if (error.message.startsWith("PDF 下载失败")) throw error;
      throw new Error("无法获取 PDF，请检查登录状态和网络，或点击「打开 PDF」选择已下载的文件。");
    } finally { clearTimeout(timer); }
  }, name, url.href);
}

$("open-file").onclick = $("choose-file").onclick = () => $("file-input").click();
$("file-input").onchange = event => { openFile(event.target.files[0]); event.target.value = ""; };
$("settings").onclick = () => run(() => bgPageInvoke("openOptionsPage", [tab.id]));
$("url-form").onsubmit = event => { event.preventDefault(); run(() => openUrl($("pdf-url").value)); };
$("previous").onclick = () => run(() => navigate(currentPage - 1));
$("next").onclick = () => run(() => navigate(currentPage + 1));
$("page-number").onchange = () => run(() => navigate(Number($("page-number").value) - 1));
async function navigate(index, destination) {
  if (!pdf) return;
  if (!Number.isInteger(index) || index < 0 || index >= pdf.numPages) { $("page-number").value = currentPage + 1; return; }
  await bgPageInvoke("stop").catch(() => {});
  pendingStart = singleHighlight = null;
  surface.setHighlight(null);
  await surface.goTo(index, destination);
}
$("read").onclick = () => run(async () => {
  await requireDocument();
  pendingStart = singleHighlight = null;
  await bgPageInvoke("playTab", [tab.id]);
});
$("pause").onclick = () => run(async () => {
  const state = await bgPageInvoke("getPlaybackState");
  await bgPageInvoke(state.state === "PAUSED" ? "resume" : "pause");
});
$("stop").onclick = () => run(() => bgPageInvoke("stop"));
$("rail-play").onclick = () => {
  if (playingState === "STOPPED") $("read").click();
  else $("pause").click();
};
window.addEventListener("dragover", event => event.preventDefault());
window.addEventListener("drop", event => { event.preventDefault(); openFile(event.dataTransfer.files[0]); });

setInterval(async () => {
  if (playbackPoll || !pdf || window.document.hidden) return;
  const version = generation;
  playbackPoll = true;
  try {
    const [state, stored] = await Promise.all([bgPageInvoke("getPlaybackState"), brapi.storage.local.get("playingTabId")]);
    if (version !== generation) return;
    playingState = stored.playingTabId === tab.id ? state.state : "STOPPED";
    if (stored.playingTabId === tab.id && state.playbackError) status(state.playbackError.message || "语音播放失败，请检查语音设置。", true);
    $("pause").disabled = $("stop").disabled = playingState === "STOPPED";
    $("pause").textContent = playingState === "PAUSED" ? "继续" : "暂停";
    $("playback-state").textContent = { PLAYING: "正在朗读", PAUSED: "已暂停", LOADING: "正在准备语音…", STOPPED: "" }[playingState] || "";
    const label = {PLAYING: "暂停朗读", PAUSED: "继续朗读", LOADING: "暂停朗读", STOPPED: "开始朗读"}[playingState] || "开始朗读";
    $("rail-play").setAttribute("aria-label", label);
    $("rail-play").title = label;
    $("rail-play").dataset.playing = String(playingState === "PLAYING" || playingState === "LOADING");
    if (playingState === "STOPPED") surface.setHighlight(null);
    else if (state.meta?.sourceType === "tab") {
      const index = state.speechInfo?.position?.index;
      const key = generation + ":" + activePage + ":" + state.speechInfo?.statusId + ":" + index;
      if (surface.highlight?.key !== key) {
        const ranges = readingRangesForSpeech(activeBlocks, state.speechInfo?.texts, index);
        surface.setHighlight(ranges.length ? {key, pageIndex: activePage, ranges} : null);
      }
    } else if (state.meta?.activeBlockId === singleHighlight?.key) surface.setHighlight(singleHighlight);
    else surface.setHighlight(null);
  } catch (_) { /* Player may not have been created yet. */ }
  finally { playbackPoll = false; }
}, 600);

const initialUrl = new URL(location.href).searchParams.get("url");
if (initialUrl) await run(() => openUrl(initialUrl));
