/* 无障碍听读 — Anthropic + Immersive Edition
 * Immersive Translate-grade in-page reading controller.
 * 100% self-contained vanilla JS inside an IIFE:
 *   - ZERO jQuery / RxJS dependency
 *   - ZERO global `brapi` definition (uses local `extApi`)
 *   - Complete Shadow DOM style isolation
 *   - Zero layout shift on React / Vue / Tailwind SPAs
 */
(function () {
  "use strict";

  // Double-load, non-HTML, and iframe guards
  var previous = window.__readAloudImmersiveController;
  if (previous && previous.dispose) previous.dispose();
  if (window.top !== window.self) return;
  if (document.contentType && !/html/i.test(document.contentType)) return;
  window.__readAloudImmersiveLoaded = true;
  var disposed = false;
  var initialized = false;
  var surfaceReady = false;
  var cleanups = [];
  var sentenceGroups = new Map();
  var observer = null;
  var contentRevision = 0;
  var scanAll = false;
  var continuousMode = false;
  var playbackStarting = false;
  var dirtyTextGroups = new Set();
  var sessionId = Math.random().toString(36).slice(2, 9);
  function listen(target, type, handler, options) {
    target.addEventListener(type, handler, options);
    cleanups.push(function () { target.removeEventListener(type, handler, options); });
  }
  function listenExtension(event, handler) {
    event.addListener(handler);
    cleanups.push(function () { try { event.removeListener(handler); } catch (_) {} });
  }
  function dispose() {
    if (disposed) return;
    disposed = true;
    if (observer) observer.disconnect();
    cleanups.forEach(function (cleanup) { cleanup(); });
    stopPolling();
    [state.mutationTimer, state.signatureReportTimer, state.toastTimer, state.hoverCloseTimer, state.selectionTimer].forEach(clearTimeout);
    removeAllTriggers();
    if (ui.overlayHost) ui.overlayHost.remove();
    if (ui.pageStyleEl) ui.pageStyleEl.remove();
    document.querySelectorAll('[data-ra-block-id^="ra-' + sessionId + '-"]').forEach(function (el) {
      ['data-ra-block-id', 'data-ra-reading', 'data-ra-hl', 'data-ra-theme'].forEach(function (key) { el.removeAttribute(key); });
    });
    window.__readAloudImmersiveLoaded = false;
  }
  window.__readAloudImmersiveController = {dispose: dispose};

  var extApi =
    typeof chrome !== "undefined"
      ? chrome
      : typeof browser !== "undefined"
      ? browser
      : null;

  var STYLES = window.__readAloudImmersiveStyles || {
    triggerCss: "",
    overlayCss: "",
    pageCss: ""
  };

  /* =========================================================================
   * Constants & Defaults (strictly aligned with Architecture Contract Sec. 3)
   * ========================================================================= */
  var DEFAULT_IMMERSIVE_SETTINGS = {
    enabled: true,
    paragraphButtonMode: "hover", // "always" | "hover" | "off"
    paragraphButtonPosition: "end", // "end" | "below" | "left"
    defaultParagraphClick: "single", // "single" | "continuous"
    continuousModifier: "shift", // "shift" | "alt"
    highlightStyle: "soft-fill", // "soft-fill" | "left-border" | "underline"
    autoScroll: true,
    floatingBallEnabled: true,
    floatingBallSide: "right", // "right" | "left"
    floatingBallTopPercent: 60,
    selectionPopupEnabled: true,
    selectionTriggerMode: "toolbar", // "toolbar" | "icon"
    selectionIgnoreInputs: true,
    miniPlayerEnabled: true,
    showPageReadingProgress: true,
    skipCodeBlocks: true,
    minBlockChars: 4,
    siteRules: {},
    shortcuts: {
      toggleParagraphButtons: "Alt+R",
      readSelection: "Alt+S",
      readHoverContinuous: "Alt+C",
      togglePlayPause: "Alt+Space"
    }
  };

  var SPEED_PRESETS = [0.75, 1.0, 1.25, 1.5, 2.0];
  var RATE_CYCLE = [1.0, 1.25, 1.5, 2.0, 0.75];
  var HOSTNAME = (location.hostname || "local").toLowerCase();

  var SKIP_TAGS = {
    SCRIPT: 1,
    STYLE: 1,
    NOSCRIPT: 1,
    TEMPLATE: 1,
    SVG: 1,
    CANVAS: 1,
    IMG: 1,
    VIDEO: 1,
    AUDIO: 1,
    IFRAME: 1,
    OBJECT: 1,
    EMBED: 1,
    INPUT: 1,
    TEXTAREA: 1,
    SELECT: 1,
    OPTION: 1,
    BUTTON: 1,
    HEAD: 1,
    META: 1,
    LINK: 1,
    BR: 1,
    HR: 1
  };

  var BLOCK_LEVEL_DESC_SELECTOR =
    "p, h1, h2, h3, h4, h5, h6, li, blockquote, pre, table, ul, ol, dl, section, article, main, nav, aside, form";

  /* =========================================================================
   * Crisp Custom SVG Icons (zero external icon fonts)
   * ========================================================================= */
  // Keep the app mark separate from the speaker used for reading actions.
  var BRAND_MARK = '<img src="' + extApi.runtime.getURL("img/icon.png") + '" alt="" aria-hidden="true" draggable="false">';
  var SPEAKER_PATHS =
    '<path fill="currentColor" d="M11.9 5.35a1 1 0 0 1 1.6.8v11.7a1 1 0 0 1-1.6.8l-4.1-3.1H5.5a1.75 1.75 0 0 1-1.75-1.75v-3.6A1.75 1.75 0 0 1 5.5 8.45h2.3z"/>' +
    '<path d="M17 7.1c4 2.4 4 7.4 0 9.8" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>';
  var ICONS = {
    speaker:
      '<svg viewBox="0 0 24 24" aria-hidden="true">' + SPEAKER_PATHS + "</svg>",
    speakerSmall:
      '<svg class="ra-trig-icon" viewBox="0 0 24 24" aria-hidden="true">' + SPEAKER_PATHS + "</svg>",
    play:
      '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><polygon points="6 4 20 12 6 20 6 4"></polygon></svg>',
    pause:
      '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><rect x="6" y="4" width="4" height="16" rx="1"></rect><rect x="14" y="4" width="4" height="16" rx="1"></rect></svg>',
    stop:
      '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><rect x="5" y="5" width="14" height="14" rx="2.5"></rect></svg>',
    continuous:
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
      '<polygon points="5 4 15 12 5 20 5 4" fill="currentColor"></polygon>' +
      '<line x1="19" y1="5" x2="19" y2="19"></line>' +
      "</svg>",
    rewind:
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
      '<polyline points="1 4 1 10 7 10"></polyline>' +
      '<path d="M3.51 15a9 9 0 1 0 2.13-9.36L1 10"></path>' +
      "</svg>",
    forward:
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
      '<polyline points="23 4 23 10 17 10"></polyline>' +
      '<path d="M20.49 15a9 9 0 1 1-2.12-9.36L23 10"></path>' +
      "</svg>",
    refresh:
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
      '<path d="M21 12a9 9 0 1 1-2.64-6.36"></path>' +
      '<polyline points="21 3 21 9 15 9"></polyline>' +
      "</svg>",
    copy:
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
      '<rect x="9" y="9" width="13" height="13" rx="2"></rect>' +
      '<path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"></path>' +
      "</svg>",
    check:
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
      '<polyline points="20 6 9 17 4 12"></polyline>' +
      "</svg>",
    settings:
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
      '<circle cx="12" cy="12" r="3"></circle>' +
      '<path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"></path>' +
      "</svg>",
    close:
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
      '<line x1="18" y1="6" x2="6" y2="18"></line><line x1="6" y1="6" x2="18" y2="18"></line>' +
      "</svg>",
    sun:
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
      '<circle cx="12" cy="12" r="4"></circle>' +
      '<path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41"></path>' +
      "</svg>",
    moon:
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
      '<path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"></path>' +
      "</svg>",
    autoTheme:
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
      '<circle cx="12" cy="12" r="9"></circle><path d="M12 3v18a9 9 0 0 0 0-18z" fill="currentColor"></path>' +
      "</svg>",
    locate:
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
      '<circle cx="12" cy="12" r="7"></circle><circle cx="12" cy="12" r="2" fill="currentColor"></circle>' +
      '<line x1="12" y1="2" x2="12" y2="5"></line><line x1="12" y1="19" x2="12" y2="22"></line>' +
      '<line x1="2" y1="12" x2="5" y2="12"></line><line x1="19" y1="12" x2="22" y2="12"></line>' +
      "</svg>",
    chevronDown:
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
      '<polyline points="6 9 12 15 18 9"></polyline>' +
      "</svg>"
  };

  /* =========================================================================
   * Application State
   * ========================================================================= */
  var state = {
    settings: cloneObj(DEFAULT_IMMERSIVE_SETTINGS),
    themeMode: "system", // "system" | "light" | "dark"
    darkMode: undefined,
    resolvedTheme: "light",
    extractionMode: "smart", // "smart" | "full" | "main"
    skipCodeBlocks: true,
    includeNavigation: false,
    customExcludeSelectors: "",
    customIncludeSelectors: "",
    voiceName: "",
    rate: 1.0,
    volume: 1.0,
    spaAutoRefresh: "auto-reset",
    lastActiveParagraphMode: "hover",

    // Discovered blocks
    orderedBlocks: [], // Array<{ id, el, text, triggerEl }>
    blockMap: new Map(), // id -> entry
    blockIdSeq: 0,
    currentSignature: "",
    lastReportedSignature: "",
    totalCharCount: 0,
    lastKnownUrl: location.href,
    lastHoveredBlockId: null,

    // Playback state synced with Service Worker
    playback: {
      state: "STOPPED",
      speechInfo: null,
      meta: null,
      playbackError: null
    },
    localPlaybackOwner: false,
    activeReadingBlockId: null,
    lastScrolledBlockId: null,
    activeSelectionText: "",
    pollTimer: null,
    pollInFlight: false,

    // Voices list cache
    voices: [],
    voicesLoaded: false,

    // UI transient state
    panelOpen: false,
    lastPanelPlaybackState: "STOPPED",
    lastSelPlayingState: false,
    lastErrorKey: "",
    hoverPopoverBlockId: null,
    hoverCloseTimer: null,
    selectionTimer: null,
    selectionPointerDown: false,
    selectionRoots: [],
    selectionState: {
      visible: false,
      expanded: false,
      text: "",
      rect: null,
      anchorBlockId: null
    },
    toastTimer: null,
    mutationTimer: null,
    signatureReportTimer: null
  };

  // DOM & Shadow DOM references
  var ui = {
    pageStyleEl: null,
    triggerSheet: null,
    overlayHost: null,
    overlayShadow: null,
    themeRoot: null,
    hoverPopover: null,
    fabShell: null,
    fabBtn: null,
    fabOrb: null,
    panel: null,
    selPop: null,
    miniPlayer: null,
    miniRefs: null,
    toast: null
  };

  var mediaDarkQuery =
    window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)");

  /* =========================================================================
   * Utilities
   * ========================================================================= */
  function cloneObj(obj) {
    try {
      return JSON.parse(JSON.stringify(obj));
    } catch (_) {
      return Object.assign({}, obj);
    }
  }

  function mergeImmersiveSettings(raw) {
    var merged = cloneObj(DEFAULT_IMMERSIVE_SETTINGS);
    if (raw && typeof raw === "object") {
      Object.keys(raw).forEach(function (k) {
        if (k === "siteRules" && raw.siteRules && typeof raw.siteRules === "object") {
          merged.siteRules = cloneObj(raw.siteRules);
        } else if (k === "shortcuts" && raw.shortcuts && typeof raw.shortcuts === "object") {
          merged.shortcuts = Object.assign({}, merged.shortcuts, raw.shortcuts);
        } else if (raw[k] !== undefined) {
          merged[k] = raw[k];
        }
      });
    }
    return merged;
  }

  function isContextValid() {
    try {
      return !disposed && !!(extApi && extApi.runtime && extApi.runtime.id);
    } catch (_) {
      return false;
    }
  }

  function storageGet(keys) {
    return new Promise(function (resolve) {
      if (!isContextValid() || !extApi.storage || !extApi.storage.local) {
        resolve({});
        return;
      }
      try {
        extApi.storage.local.get(keys, function (items) {
          if (extApi.runtime && extApi.runtime.lastError) {
            resolve({});
          } else {
            resolve(items || {});
          }
        });
      } catch (_) {
        resolve({});
      }
    });
  }

  function storageSet(items) {
    return new Promise(function (resolve) {
      if (!isContextValid() || !extApi.storage || !extApi.storage.local) {
        resolve();
        return;
      }
      try {
        extApi.storage.local.set(items, function () {
          resolve();
        });
      } catch (_) {
        resolve();
      }
    });
  }

  function invokeSw(method, args) {
    return new Promise(function (resolve, reject) {
      if (!isContextValid()) {
        reject(new Error("Extension context invalidated"));
        return;
      }
      var timer = setTimeout(function () {
        reject(new Error("朗读连接超时，请再次点击喇叭或重新连接网页。"));
      }, /^(playBlocks|playTab|forceRefreshAndPlayTab)$/.test(method) ? 50000 : 7000);
      try {
        extApi.runtime.sendMessage(
          { dest: "serviceWorker", method: method, args: args || [] },
          function (response) {
            clearTimeout(timer);
            if (disposed) return reject(new Error("页面连接已更新"));
            if (extApi.runtime && extApi.runtime.lastError) {
              reject(new Error(extApi.runtime.lastError.message || "IPC error"));
              return;
            }
            if (response && response.error) {
              reject(new Error(response.error.message || String(response.error)));
              return;
            }
            resolve(response);
          }
        );
      } catch (err) {
        clearTimeout(timer);
        reject(err);
      }
    });
  }

  function escapeHtml(str) {
    return String(str || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function clamp(val, min, max) {
    return Math.min(Math.max(val, min), max);
  }

  function formatRate(r) {
    var n = Number(r) || 1.0;
    return n % 1 === 0 ? n.toFixed(1) + "×" : parseFloat(n.toFixed(2)) + "×";
  }

  function getSiteRule() {
    var rules = state.settings.siteRules || {};
    return rules[HOSTNAME] || {};
  }

  function getEffectiveConfig() {
    var s = state.settings;
    var rule = getSiteRule();
    var siteDisabled = !!rule.disabled;
    var globalEnabled = s.enabled !== false;
    var paragraphMode =
      rule.paragraphButtonMode !== undefined
        ? rule.paragraphButtonMode
        : s.paragraphButtonMode || "hover";
    var floatingBallEnabled =
      rule.floatingBallEnabled !== undefined
        ? rule.floatingBallEnabled
        : s.floatingBallEnabled !== false;
    var selectionPopupEnabled =
      rule.selectionPopupEnabled !== undefined
        ? rule.selectionPopupEnabled
        : s.selectionPopupEnabled !== false;

    return {
      active: globalEnabled && !siteDisabled,
      siteDisabled: siteDisabled,
      paragraphMode: globalEnabled && !siteDisabled ? paragraphMode : "off",
      floatingBallEnabled: floatingBallEnabled,
      selectionPopupEnabled: globalEnabled && !siteDisabled && selectionPopupEnabled
    };
  }

  function detectTextLang(text) {
    var sample = String(text || "").slice(0, 600);
    var kanaCount = (sample.match(/[\u3040-\u30ff]/g) || []).length;
    var hangulCount = (sample.match(/[\uac00-\ud7af]/g) || []).length;
    var hanCount = (sample.match(/[\u4e00-\u9fff]/g) || []).length;
    var latinCount = (sample.match(/[A-Za-z]/g) || []).length;

    if (kanaCount >= 2) return "ja-JP";
    if (hangulCount >= 2) return "ko-KR";
    if (hanCount >= 2 && hanCount * 2 >= latinCount) return "zh-CN";
    if (latinCount >= 4 && hanCount === 0) return "en-US";

    var docLang =
      (document.documentElement && document.documentElement.lang) || "";
    if (docLang) {
      return docLang.split(",")[0].trim().replace(/_/g, "-");
    }
    return undefined;
  }

  function computeWeightedLength(text) {
    var trimmed = text.replace(/\s+/g, " ").trim();
    if (!trimmed) return { len: 0, hasLetters: false };
    var cjk = (trimmed.match(/[\u4e00-\u9fff\u3040-\u30ff\uac00-\ud7af]/g) || []).length;
    var latin = (trimmed.match(/[A-Za-z\u00c0-\u024f\u0400-\u04ff]/g) || []).length;
    var digits = (trimmed.match(/[0-9]/g) || []).length;
    return {
      len: cjk * 2 + latin + Math.min(digits, 4),
      hasLetters: cjk > 0 || latin > 0
    };
  }

  function hashStringFNV1a(str) {
    var h = 2166136261;
    for (var i = 0; i < str.length; i++) {
      h ^= str.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return (h >>> 0).toString(16);
  }

  function parseSelectorList(str) {
    if (!str || typeof str !== "string") return [];
    return str
      .split(/[\n,]/)
      .map(function (s) {
        return s.trim();
      })
      .filter(Boolean);
  }

  function matchesAnySelector(el, selectors) {
    if (!selectors || !selectors.length) return false;
    for (var i = 0; i < selectors.length; i++) {
      try {
        if (el.matches(selectors[i])) return true;
      } catch (_) {}
    }
    return false;
  }

  function closestAnySelector(el, selectors) {
    if (!selectors || !selectors.length) return false;
    for (var i = 0; i < selectors.length; i++) {
      try {
        if (el.closest(selectors[i])) return true;
      } catch (_) {}
    }
    return false;
  }

  function isOwnUiNode(node) {
    if (!node) return false;
    if (node.nodeType === 3) node = node.parentElement;
    if (!node || node.nodeType !== 1) return false;
    var tag = node.tagName ? node.tagName.toUpperCase() : "";
    if (
      tag === "RA-BLOCK-TRIGGER" ||
      tag === "READ-ALOUD-IMMERSIVE-ROOT" ||
      tag === "READ-ALOUD-READER"
    ) {
      return true;
    }
    if (
      node.closest &&
      node.closest(
        "read-aloud-immersive-root, read-aloud-reader, ra-block-trigger, [data-ra-ui]"
      )
    ) {
      return true;
    }
    var root = node.getRootNode && node.getRootNode();
    return !!(root && root.host && isOwnUiNode(root.host));
  }

  function isEditableElement(node) {
    if (!node) return false;
    if (node.nodeType === 3) node = node.parentElement;
    if (!node || node.nodeType !== 1) return false;
    var tag = node.tagName ? node.tagName.toUpperCase() : "";
    if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return true;
    if (node.isContentEditable) return true;
    if (node.closest && node.closest("[contenteditable='true'], [contenteditable='']")) {
      return true;
    }
    var root = node.getRootNode && node.getRootNode();
    return !!(root && root.host && isEditableElement(root.host));
  }

  function formatVoiceBadge(voiceName) {
    if (!voiceName) return "默认语音";
    if (/^CustomAPI \[([^\]]+)\]\s*(.*)$/.test(voiceName)) {
      var m = voiceName.match(/^CustomAPI \[([^\]]+)\]\s*(.*)$/);
      return m[2] ? m[1] + " · " + m[2] : m[1];
    }
    return voiceName.replace(/^Microsoft\s+/i, "").replace(/\s+Online\s+\(Natural\).*$/i, "");
  }

  /* =========================================================================
   * Theme Resolution & Sync
   * ========================================================================= */
  function resolveTheme() {
    var mode = state.themeMode;
    if (mode === "light") return "light";
    if (mode === "dark") return "dark";
    if (mode !== "system" && typeof state.darkMode === "boolean") {
      return state.darkMode ? "dark" : "light";
    }
    return mediaDarkQuery && mediaDarkQuery.matches ? "dark" : "light";
  }

  function applyTheme() {
    var theme = resolveTheme();
    state.resolvedTheme = theme;

    if (ui.overlayHost) {
      ui.overlayHost.setAttribute("data-ra-theme", theme);
    }
    if (ui.themeRoot) {
      ui.themeRoot.setAttribute("data-ra-theme", theme);
    }
    // Sync all paragraph triggers
    for (var i = 0; i < state.orderedBlocks.length; i++) {
      var entry = state.orderedBlocks[i];
      if (entry.triggerEl) {
        entry.triggerEl.setAttribute("data-ra-theme", theme);
      }
      if (entry.el && entry.el.getAttribute("data-ra-reading") === "true") {
        entry.el.setAttribute("data-ra-theme", theme);
      }
    }
    if (state.panelOpen) {
      renderPanel();
    }
  }

  /* =========================================================================
   * Style & Overlay Bootstrap
   * ========================================================================= */
  function ensurePageStyle() {
    if (ui.pageStyleEl && ui.pageStyleEl.isConnected) return;
    var existing = document.getElementById("ra-immersive-page-highlight-css");
    if (existing && existing.getAttribute("data-ra-session") === sessionId) {
      ui.pageStyleEl = existing;
      return;
    }
    if (existing) existing.remove();
    var style = document.createElement("style");
    style.id = "ra-immersive-page-highlight-css";
    style.setAttribute("data-ra-ui", "1");
    style.setAttribute("data-ra-session", sessionId);
    style.textContent = STYLES.pageCss;
    (document.head || document.documentElement).appendChild(style);
    ui.pageStyleEl = style;
  }

  function getTriggerStyleSheet() {
    if (ui.triggerSheet) return ui.triggerSheet;
    try {
      if (typeof CSSStyleSheet !== "undefined" && "replaceSync" in CSSStyleSheet.prototype) {
        var sheet = new CSSStyleSheet();
        sheet.replaceSync(STYLES.triggerCss);
        ui.triggerSheet = sheet;
        return sheet;
      }
    } catch (_) {}
    return null;
  }

  function ensureOverlayHost() {
    if (ui.overlayHost && ui.overlayHost.isConnected) return;

    var host = document.createElement("read-aloud-immersive-root");
    host.setAttribute("data-ra-session", sessionId);
    host.setAttribute("data-ra-ui", "1");
    host.setAttribute("data-ra-theme", state.resolvedTheme);

    var shadow = host.attachShadow({ mode: "open" });
    var styleEl = document.createElement("style");
    styleEl.textContent = STYLES.overlayCss;
    shadow.appendChild(styleEl);

    var root = document.createElement("div");
    root.className = "ra-theme-root";
    root.setAttribute("data-ra-theme", state.resolvedTheme);
    shadow.appendChild(root);

    // 1. Sentence playback controls
    var hoverPopover = document.createElement("div");
    hoverPopover.className = "ra-hover-popover ra-hidden";
    hoverPopover.addEventListener("mouseenter", function () {
      cancelHoverPopoverClose();
    });
    hoverPopover.addEventListener("mouseleave", function () {
      scheduleHoverPopoverClose(160);
    });
    hoverPopover.addEventListener("mousedown", function (e) {
      e.stopPropagation();
    });
    root.appendChild(hoverPopover);

    // 2. Right/Left Edge Draggable Floating Ball
    var fabShell = document.createElement("div");
    fabShell.className = "ra-fab-shell";
    fabShell.setAttribute("data-side", state.settings.floatingBallSide || "right");
    fabShell.style.top = clamp(Number(state.settings.floatingBallTopPercent) || 60, 10, 88) + "%";

    var fabBtn = document.createElement("button");
    fabBtn.type = "button";
    fabBtn.className = "ra-fab-btn";
    fabBtn.setAttribute("aria-label", "无障碍听读 沉浸朗读控制");
    fabBtn.setAttribute("title", "无障碍听读（点击展开控制，拖动调位置）");
    fabBtn.innerHTML =
      '<span class="ra-fab-orb">' +
      BRAND_MARK +
      "</span>" +
      '<span class="ra-fab-grip"><span></span><span></span><span></span></span>';
    fabShell.appendChild(fabBtn);
    root.appendChild(fabShell);

    // 3. Immersive Quick Control Panel
    var panel = document.createElement("div");
    panel.className = "ra-panel ra-hidden";
    panel.setAttribute("role", "dialog");
    panel.setAttribute("aria-label", "无障碍听读 控制面板");
    panel.addEventListener("mousedown", function (e) {
      e.stopPropagation();
    });
    root.appendChild(panel);

    // 4. Selection Floating Toolbar / Dot
    var selPop = document.createElement("div");
    selPop.className = "ra-sel-pop ra-hidden";
    selPop.addEventListener("mousedown", function (e) {
      // Preserve page text selection when clicking toolbar buttons!
      e.preventDefault();
      e.stopPropagation();
    });
    root.appendChild(selPop);

    // 5. Bottom Inline Mini Player Dock
    var miniPlayer = document.createElement("div");
    miniPlayer.className = "ra-mini-player ra-hidden";
    miniPlayer.setAttribute("role", "region");
    miniPlayer.setAttribute("aria-label", "朗读迷你播控条");
    miniPlayer.addEventListener("mousedown", function (e) {
      e.stopPropagation();
    });
    root.appendChild(miniPlayer);

    // 6. Toast Notification
    var toast = document.createElement("div");
    toast.className = "ra-toast";
    toast.setAttribute("role", "status");
    toast.setAttribute("aria-live", "polite");
    root.appendChild(toast);

    (document.documentElement || document.body).appendChild(host);

    ui.overlayHost = host;
    ui.overlayShadow = shadow;
    ui.themeRoot = root;
    ui.hoverPopover = hoverPopover;
    ui.fabShell = fabShell;
    ui.fabBtn = fabBtn;
    ui.fabOrb = fabBtn.querySelector(".ra-fab-orb");
    ui.panel = panel;
    ui.selPop = selPop;
    ui.miniPlayer = miniPlayer;
    ui.toast = toast;

    setupFabDragAndClick();
    updateFabVisibilityAndPosition();
  }

  function showToast(msg, durationMs) {
    if (!ui.toast) return;
    ui.toast.textContent = msg;
    ui.toast.classList.add("ra-visible");
    if (state.toastTimer) clearTimeout(state.toastTimer);
    state.toastTimer = setTimeout(function () {
      if (ui.toast) ui.toast.classList.remove("ra-visible");
    }, durationMs || 2400);
  }

  /* =========================================================================
   * Smart Semantic Block Discovery & Zero-Layout-Shift Trigger Decoration
   * ========================================================================= */
  function isElementVisible(el) {
    if (!el || !el.isConnected) return false;
    if (el.offsetWidth === 0 && el.offsetHeight === 0) return false;
    var cs = window.getComputedStyle(el);
    if (!cs) return false;
    if (cs.display === "none" || cs.visibility === "hidden" || parseFloat(cs.opacity) === 0) {
      return false;
    }
    // Skip visually hidden sr-only helpers
    if (el.offsetWidth <= 2 && el.offsetHeight <= 2 && cs.overflow === "hidden") {
      return false;
    }
    return true;
  }

  function extractCleanBlockText(el) {
    var skipCode = state.skipCodeBlocks !== false;
    var parts = [];
    var walker = document.createTreeWalker(
      el,
      NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT,
      {
        acceptNode: function (node) {
          if (node.nodeType === 1) {
            var tag = node.tagName ? node.tagName.toUpperCase() : "";
            if (
              tag === "RA-BLOCK-TRIGGER" ||
              tag === "SCRIPT" ||
              tag === "STYLE" ||
              tag === "NOSCRIPT" ||
              tag === "SVG" ||
              tag === "TEMPLATE" || tag === "BUTTON" || tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT"
            ) {
              return NodeFilter.FILTER_REJECT;
            }
            if (skipCode && (tag === "PRE" || tag === "CODE")) {
              return NodeFilter.FILTER_REJECT;
            }
            if (node.getAttribute("aria-hidden") === "true" || node.hasAttribute("data-ra-ui") || node.hidden || node.isContentEditable) {
              return NodeFilter.FILTER_REJECT;
            }
            return NodeFilter.FILTER_SKIP;
          }
          return NodeFilter.FILTER_ACCEPT;
        }
      }
    );

    var cur;
    while ((cur = walker.nextNode())) {
      if (cur.nodeValue) parts.push(cur.nodeValue);
    }
    return parts.join("").replace(/\s+/g, " ").trim();
  }

  function isInsideExcludedLandmark(el, extractionMode, includeNav) {
    if (extractionMode === "full") return false;
    if (!includeNav) {
      if (el.closest("nav, aside, [role='navigation'], [role='complementary']")) {
        return true;
      }
    }
    // Only skip top-level site chrome <header>/<footer> NOT inside <main>/<article>
    var headerOrFooter = el.closest("header, footer");
    if (headerOrFooter && !headerOrFooter.closest("main, article, [role='main']")) {
      return true;
    }
    return false;
  }

  function isInsideCodeContainer(el) {
    if (el.closest("pre, .hljs, .prism-code, .CodeMirror, .monaco-editor")) {
      return true;
    }
    if (el.tagName && el.tagName.toUpperCase() === "CODE") {
      return true;
    }
    return false;
  }

  function isLeafTextContainer(el) {
    // Reject if it contains block-level semantic descendants
    if (el.querySelector(BLOCK_LEVEL_DESC_SELECTOR)) return false;

    // Reject if it contains any child <div> that holds meaningful text
    var childDivs = el.querySelectorAll("div");
    for (var i = 0; i < childDivs.length; i++) {
      var d = childDivs[i];
      if (d.textContent && d.textContent.trim().length > 0) {
        return false;
      }
    }

    // Reject multi-column / interactive chrome flex containers that mostly hold controls
    if (el.querySelector("button, input, textarea, select")) {
      // Allow only if there is substantial direct non-button prose
      var directText = "";
      for (var c = 0; c < el.childNodes.length; c++) {
        var child = el.childNodes[c];
        if (child.nodeType === 3) {
          directText += child.nodeValue;
        } else if (
          child.nodeType === 1 &&
          !SKIP_TAGS[child.tagName.toUpperCase()] &&
          child.tagName.toUpperCase() !== "RA-BLOCK-TRIGGER" &&
          !child.querySelector("button, input, textarea, select")
        ) {
          directText += " " + (child.textContent || "");
        }
      }
      var directCheck = computeWeightedLength(directText);
      if (!directCheck.hasLetters || directCheck.len < 12) return false;
    }

    return true;
  }

  function getScanRoots() {
    var mode = state.extractionMode || "smart";
    if (mode === "main") {
      var mains = document.querySelectorAll(
        "main, article, [role='main'], .markdown-body, .prose, #main-content, #content"
      );
      var validRoots = [];
      for (var i = 0; i < mains.length; i++) {
        var m = mains[i];
        if (isElementVisible(m) && (m.textContent || "").trim().length >= 60) {
          // Avoid nested roots (e.g. article inside main)
          var nested = false;
          for (var j = 0; j < validRoots.length; j++) {
            if (validRoots[j].contains(m)) {
              nested = true;
              break;
            }
          }
          if (!nested) validRoots.push(m);
        }
      }
      if (validRoots.length > 0) return validRoots;
    }
    return document.body ? [document.body] : [];
  }

  function discoverReadableBlocks() {
    var roots = getScanRoots();
    if (!roots.length) return [];

    var mode = state.extractionMode || "smart";
    var includeNav = mode === "full" || !!state.includeNavigation;
    var skipCode = state.skipCodeBlocks !== false;
    var minChars = Math.max(2, Number(state.settings.minBlockChars) || 4);
    var excludeSelectors = parseSelectorList(state.customExcludeSelectors);
    var includeSelectors = parseSelectorList(state.customIncludeSelectors);

    var primarySelector =
      "p, h1, h2, h3, h4, h5, h6, li, blockquote, figcaption, dt, dd, td, th";
    var leafSelector = "div, section, article";

    var rawCandidates = [];
    var seen = new Set();

    function considerElement(el, kind) {
      if (!el || seen.has(el)) return;
      seen.add(el);

      if (isOwnUiNode(el)) return;
      if (isEditableElement(el)) return;
      var tag = el.tagName ? el.tagName.toUpperCase() : "";
      var isRichButton = kind === "full-btn" && tag === "BUTTON";
      if (SKIP_TAGS[tag] && !isRichButton) return;
      if (
        !isRichButton &&
        el.closest(
          "button, [role='button'], [role='tab'], [role='menuitem'], [role='progressbar'], [contenteditable='true'], [aria-hidden='true'], read-aloud-reader, read-aloud-immersive-root"
        )
      ) {
        return;
      }
      if (
        isRichButton &&
        el.closest("[contenteditable='true'], [aria-hidden='true'], read-aloud-reader, read-aloud-immersive-root")
      ) {
        return;
      }
      if (!isElementVisible(el)) return;
      // Recognize nearby content on demand; scrolling never requests audio.
      if (!scanAll) {
        var rect = el.getBoundingClientRect();
        var active = state.blockMap.get(state.activeReadingBlockId);
        if ((rect.bottom < -500 || rect.top > window.innerHeight + 500) && (!active || active.el !== el)) return;
      }

      var forceIncluded = kind === "custom";
      if (!forceIncluded) {
        if (excludeSelectors.length && closestAnySelector(el, excludeSelectors)) return;
        if (isInsideExcludedLandmark(el, mode, includeNav)) return;
        if (skipCode && isInsideCodeContainer(el)) return;
        if (kind === "leaf" && !isLeafTextContainer(el)) return;
      }

      var text = extractCleanBlockText(el);
      if (!text) return;

      var metrics = computeWeightedLength(text);
      if (!metrics.hasLetters) return;

      var isHeading = /^H[1-6]$/.test(tag);
      var threshold = forceIncluded
        ? 2
        : isRichButton
        ? Math.max(10, minChars)
        : isHeading
        ? Math.min(3, minChars)
        : kind === "leaf"
        ? Math.max(6, minChars)
        : minChars;

      if (metrics.len < threshold) return;

      // Avoid gigantic whole-page wrapper divs accidentally slipping through
      if (kind === "leaf" && text.length > 2600) return;

      rawCandidates.push({ el: el, text: text, tag: tag });
    }

    for (var r = 0; r < roots.length; r++) {
      var root = roots[r];

      // 1. Custom include selectors first
      for (var c = 0; c < includeSelectors.length; c++) {
        try {
          var customMatches = root.querySelectorAll(includeSelectors[c]);
          for (var cm = 0; cm < customMatches.length; cm++) {
            considerElement(customMatches[cm], "custom");
          }
        } catch (_) {}
      }

      // 2. Primary semantic blocks
      var primaries = root.querySelectorAll(primarySelector);
      for (var p = 0; p < primaries.length; p++) {
        considerElement(primaries[p], "primary");
      }

      // 3. Smart leaf-text div / section / article blocks (React/Tailwind cards, callouts, takeaways)
      var leaves = root.querySelectorAll(leafSelector);
      for (var l = 0; l < leaves.length; l++) {
        considerElement(leaves[l], "leaf");
      }

      // 4. In "full" mode, also include meaningful text buttons (e.g. React SPA TOC items & learning-mode cards)
      if (mode === "full") {
        var btns = root.querySelectorAll("button");
        for (var b = 0; b < btns.length; b++) {
          considerElement(btns[b], "full-btn");
        }
      }
    }

    // O(N * depth) ancestor/descendant deduplication: always keep the deeper semantic block
    var candidateElSet = new Set();
    for (var i = 0; i < rawCandidates.length; i++) {
      candidateElSet.add(rawCandidates[i].el);
    }

    var ancestorsToDrop = new Set();
    for (var j = 0; j < rawCandidates.length; j++) {
      var curParent = rawCandidates[j].el.parentElement;
      while (curParent && curParent !== document.body) {
        if (candidateElSet.has(curParent)) {
          ancestorsToDrop.add(curParent);
        }
        curParent = curParent.parentElement;
      }
    }

    var filtered = [];
    for (var m = 0; m < rawCandidates.length; m++) {
      if (!ancestorsToDrop.has(rawCandidates[m].el)) {
        filtered.push(rawCandidates[m]);
      }
    }

    // Sort strictly by DOM document order
    filtered.sort(function (a, b) {
      if (a.el === b.el) return 0;
      var pos = a.el.compareDocumentPosition(b.el);
      return pos & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1;
    });

    return filtered;
  }

  function createTriggerElement(blockId) {
    var trigger = document.createElement("ra-block-trigger");
    trigger.setAttribute("data-ra-ui", "1");
    trigger.setAttribute("data-ra-session", sessionId);
    trigger.setAttribute("data-ra-for", blockId);
    trigger.setAttribute("data-ra-theme", state.resolvedTheme);

    var shadow = trigger.attachShadow({ mode: "open" });
    var sharedSheet = getTriggerStyleSheet();
    if (sharedSheet && shadow.adoptedStyleSheets !== undefined) {
      try {
        shadow.adoptedStyleSheets = [sharedSheet];
      } catch (_) {
        var fb = document.createElement("style");
        fb.textContent = STYLES.triggerCss;
        shadow.appendChild(fb);
      }
    } else {
      var st = document.createElement("style");
      st.textContent = STYLES.triggerCss;
      shadow.appendChild(st);
    }

    var btn = document.createElement("span");
    btn.setAttribute("role", "button");
    btn.setAttribute("tabindex", "0");
    btn.className = "ra-trig-btn";
    btn.setAttribute("data-state", "idle");
    btn.setAttribute("aria-label", "朗读本句");
    btn.innerHTML = ICONS.speakerSmall;

    trigger.addEventListener("click", function (e) { e.preventDefault(); e.stopPropagation(); });
    btn.addEventListener("pointerdown", function (e) {
      e.stopPropagation();
    });

    btn.addEventListener("mousedown", function (e) {
      e.preventDefault();
      e.stopPropagation();
    });

    btn.addEventListener("click", function (e) {
      e.preventDefault();
      e.stopPropagation();
      handleTriggerClick(blockId, e);
    });

    btn.addEventListener("keydown", function (e) {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        e.stopPropagation();
        handleTriggerClick(blockId, e);
      }
    });

    btn.addEventListener("mouseenter", function () {
      openHoverPopover(blockId, trigger);
    });

    btn.addEventListener("mouseleave", function () {
      scheduleHoverPopoverClose(220);
    });

    shadow.appendChild(btn);
    trigger._raBtn = btn;
    return trigger;
  }

  function updateTriggerVisualState(trigger, playState) {
    if (!trigger || !trigger._raBtn) return;
    var btn = trigger._raBtn;
    var current = btn.getAttribute("data-state");
    if (current === playState) return;

    btn.setAttribute("data-state", playState);
    if (playState === "playing") {
      trigger.setAttribute("data-ra-active", "true");
      btn.setAttribute("aria-label", "暂停朗读");
      btn.innerHTML = '<span class="ra-wave"><i></i><i></i><i></i></span>';
    } else if (playState === "loading") {
      trigger.setAttribute("data-ra-active", "true");
      btn.setAttribute("aria-label", "正在加载语音");
      btn.innerHTML = '<span class="ra-spinner"></span>';
    } else if (playState === "paused") {
      trigger.setAttribute("data-ra-active", "true");
      btn.setAttribute("aria-label", "继续朗读");
      btn.innerHTML = ICONS.speakerSmall;
    } else {
      trigger.removeAttribute("data-ra-active");
      btn.setAttribute("aria-label", "朗读本句");
      btn.innerHTML = ICONS.speakerSmall;
    }
  }

  function placeTriggerInBlock(el, trigger, pos) {
    trigger.setAttribute("data-ra-pos", pos);
    if (pos === "left") {
      if (el.firstChild !== trigger) {
        el.insertBefore(trigger, el.firstChild);
      }
    } else {
      if (el.lastChild !== trigger) {
        el.appendChild(trigger);
      }
    }
  }

  function removeAllTriggers() {
    sentenceGroups.forEach(function (group) { window.readAloudSentences.restore(group); });
    sentenceGroups.clear();
    document.querySelectorAll('ra-block-trigger[data-ra-session="' + sessionId + '"]').forEach(function (trigger) { trigger.remove(); });
    closeHoverPopover(true);
  }

  function scanAndDecorate(forceRebuildTriggers, includeAll) {
    if (disposed || !surfaceReady || !document.body) return { blockCount: 0, signature: "" };
    // Keep visible buttons until the replacement scan is ready. Frequent website
    // animations must not remove all speakers while a debounce is being reset.
    if (observer) {
      var pending = observer.takeRecords();
      observer.disconnect();
      markPageMutations(pending);
    }
    dirtyTextGroups.forEach(function (group) {
      window.readAloudSentences.restore(group);
      group.text = null;
    });
    dirtyTextGroups.clear();
    try {
      ensurePageStyle();
      ensureOverlayHost();
      var eff = getEffectiveConfig();
      scanAll = !!includeAll || continuousMode;
      var discovered = eff.active ? discoverReadableBlocks() : [];
      var nextGroups = new Map(), ordered = [], map = new Map(), chars = 0;
      for (var i = 0; i < discovered.length; i++) {
        var item = discovered[i];
        var group = sentenceGroups.get(item.el);
        var show = eff.paragraphMode !== "off" && !item.el.matches("button, [role='button'], [role='tab'], [role='menuitem']");
        if (group && (forceRebuildTriggers || group.text !== item.text || group.show !== show || group.entries.some(function (e) { return show && (!e.triggerEl || !e.triggerEl.isConnected); }))) {
          window.readAloudSentences.restore(group);
          group = null;
        }
        if (!group) {
          group = window.readAloudSentences.create(item.el, state.skipCodeBlocks !== false);
          group.text = extractCleanBlockText(item.el);
          group.show = show;
          group.entries.forEach(function (entry) {
            entry.id = "ra-" + sessionId + "-" + ++state.blockIdSeq;
          });
          if (show) window.readAloudSentences.decorate(group, function (entry) { return createTriggerElement(entry.id); });
        }
        nextGroups.set(item.el, group);
        if (group.entries.length) item.el.setAttribute("data-ra-block-id", group.entries[0].id);
        group.entries.forEach(function (entry) {
          if (entry.triggerEl) {
            entry.triggerEl.setAttribute("data-ra-pos", "end");
            entry.triggerEl.setAttribute("data-ra-mode", eff.paragraphMode);
            entry.triggerEl.setAttribute("data-ra-theme", state.resolvedTheme);
            updateTriggerVisualState(entry.triggerEl, state.activeReadingBlockId === entry.id ? state.playback.state.toLowerCase() : "idle");
          }
          ordered.push(entry);
          map.set(entry.id, entry);
          chars += entry.text.length;
        });
      }
      sentenceGroups.forEach(function (group, el) {
        if (nextGroups.has(el)) return;
        window.readAloudSentences.restore(group);
        ['data-ra-block-id', 'data-ra-reading', 'data-ra-hl'].forEach(function (attr) { el.removeAttribute(attr); });
      });
      sentenceGroups = nextGroups;
      state.orderedBlocks = ordered;
      state.blockMap = map;
      state.totalCharCount = chars;
      var signature = computeContentSignature();
      if (state.currentSignature && signature !== state.currentSignature) scheduleContentChangeReport();
      state.currentSignature = signature;
      return {blockCount: ordered.length, charCount: chars, signature: signature};
    } finally {
      scanAll = false;
      if (observer && !disposed) observer.observe(document.body, {childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ['hidden', 'aria-hidden', 'class', 'style']});
    }
  }

  function computeContentSignature() {
    // Viewport decoration must not invalidate audio when the user just scrolls.
    return "ir-" + hashStringFNV1a([location.href, document.title, contentRevision].join("|"));
  }

  function scheduleContentChangeReport() {
    if (state.signatureReportTimer) clearTimeout(state.signatureReportTimer);
    state.signatureReportTimer = setTimeout(function () {
      if (state.currentSignature && state.currentSignature !== state.lastReportedSignature) {
        state.lastReportedSignature = state.currentSignature;
        invokeSw("onPageContentChanged", [
          {
            signature: state.currentSignature,
            url: location.href,
            title: document.title || "",
            charCount: state.totalCharCount,
            blockCount: state.orderedBlocks.length
          }
        ]).catch(function () {});
      }
    }, 450);
  }

  /* =========================================================================
   * Sentence Trigger & Playback Controls
   * ========================================================================= */
  function handleTriggerClick(blockId, evt) {
    closeHoverPopover(true);
    if (state.settings.continuousModifier === "alt" ? evt.altKey : evt.shiftKey) {
      startContinuousFromBlock(blockId);
      return;
    }
    // Default single-click: toggle pause/resume if clicking the currently active block
    if (
      state.activeReadingBlockId === blockId &&
      state.playback.state !== "STOPPED"
    ) {
      if (state.playback.state === "PLAYING") {
        invokeSw("pause").then(pollPlaybackOnce).catch(function () {});
      } else if (state.playback.state === "PAUSED") {
        invokeSw("resume").then(pollPlaybackOnce).catch(function () {});
      } else if (state.playback.state === "LOADING") {
        invokeSw("stop").then(pollPlaybackOnce).catch(function () {});
      }
      return;
    }

    startSingleBlock(blockId);
  }

  function startSingleBlock(blockId) {
    continuousMode = false;
    var entry = state.blockMap.get(blockId);
    if (!entry) return;
    // Refresh live text in case React updated text inside the same node
    var oldElement = entry.el, oldText = entry.text;
    scanAndDecorate(false);
    entry = state.blockMap.get(blockId) || state.orderedBlocks.find(function (candidate) { return candidate.el === oldElement && candidate.text === oldText; });
    if (!entry) { showToast("这句话已更新，请点击新的喇叭。"); return; }
    blockId = entry.id;
    var freshText = entry.text;

    state.localPlaybackOwner = true;
    setActiveReadingBlock(blockId, "loading");
    startPolling();

    var lang = detectTextLang(freshText);
    invokeSw("playBlocks", [
      [{ id: entry.id, text: freshText }],
      0,
      { mode: "single", lang: lang }
    ])
      .then(function () {
        pollPlaybackOnce();
      })
      .catch(function (err) {
        clearActiveReadingBlock();
        showToast("朗读启动失败：" + (err && err.message ? err.message : "请重试"));
      });
  }

  function startContinuousFromBlock(blockId, startOffset) {
    var anchor = state.blockMap.get(blockId);
    continuousMode = true;
    scanAndDecorate(false, true);
    var index = blockId ? state.orderedBlocks.findIndex(function (entry) { return entry.id === blockId; }) : 0;
    if (anchor && typeof startOffset === "number") {
      index = state.orderedBlocks.findIndex(function (entry) { return entry.el === anchor.el && entry.sourceEnd > startOffset; });
    } else if (anchor && index < 0) {
      index = state.orderedBlocks.findIndex(function (entry) { return entry.el === anchor.el && entry.text === anchor.text; });
    }
    if (index < 0 || !state.orderedBlocks.length) {
      continuousMode = false;
      showToast("没有找到可继续朗读的句子，请重新划选文字。");
      return;
    }
    var slice = state.orderedBlocks.slice(index);
    var payload = [];
    for (var i = 0; i < slice.length; ) {
      var first = slice[i];
      var endIdx = i;
      while (endIdx + 1 < slice.length && slice[endIdx + 1].el === first.el) {
        endIdx++;
      }
      var last = slice[endIdx];
      var group = sentenceGroups.get(first.el);
      var mergedText = "";
      if (group && typeof first.sourceStart === "number" && typeof last.sourceEnd === "number") {
        var sliceStart = (i === 0 && typeof startOffset === "number" && anchor && first.el === anchor.el)
          ? Math.max(first.sourceStart, startOffset)
          : first.sourceStart;
        mergedText = group.raw.slice(sliceStart, last.sourceEnd).replace(/\s+/g, " ").trim();
      } else {
        for (var k = i; k <= endIdx; k++) {
          var partText = slice[k].text;
          if (!partText) continue;
          if (!mergedText) mergedText = partText;
          else if (/[\u3000-\u303f\uff00-\uffef\u4e00-\u9fff\u3040-\u30ff]$/.test(mergedText) && /^[\u3000-\u303f\uff00-\uffef\u4e00-\u9fff\u3040-\u30ff]/.test(partText)) {
            mergedText += partText;
          } else {
            mergedText += " " + partText;
          }
        }
      }
      if (mergedText) {
        payload.push({id: first.id, text: mergedText});
      }
      i = endIdx + 1;
    }
    if (!payload.length) { continuousMode = false; return; }
    state.localPlaybackOwner = true;
    playbackStarting = true;
    setActiveReadingBlock(payload[0].id, "loading");
    startPolling();
    invokeSw("playBlocks", [payload, 0, {mode: "continuous", lang: detectTextLang(payload[0].text)}])
      .then(function () { playbackStarting = false; pollPlaybackOnce(); })
      .catch(function (err) { playbackStarting = false; continuousMode = false; clearActiveReadingBlock(); showToast("连读启动失败：" + err.message); });
  }

  function readFromSelection() {
    var info = getSelectionInfo();
    if (!info) { showToast("请先划选要开始朗读的位置。"); return; }
    var anchor = state.blockMap.get(info.anchorBlockId);
    if (!anchor) { showToast("未找到选区所在句子，请重新划选正文。"); return; }
    var selected = info.range;
    var prefix = document.createRange();
    prefix.selectNodeContents(anchor.el);
    prefix.setEnd(selected.startContainer, selected.startOffset);
    var offset = prefix.toString().length;
    hideSelectionPopover(true);
    startContinuousFromBlock(info.anchorBlockId, offset);
  }

  function cancelHoverPopoverClose() {
    if (state.hoverCloseTimer) {
      clearTimeout(state.hoverCloseTimer);
      state.hoverCloseTimer = null;
    }
  }

  function scheduleHoverPopoverClose(delayMs) {
    cancelHoverPopoverClose();
    state.hoverCloseTimer = setTimeout(function () {
      closeHoverPopover(false);
    }, delayMs || 200);
  }

  function closeHoverPopover(immediate) {
    cancelHoverPopoverClose();
    state.hoverPopoverBlockId = null;
    if (!ui.hoverPopover) return;
    ui.hoverPopover.classList.remove("ra-visible");
    if (immediate) {
      ui.hoverPopover.classList.add("ra-hidden");
    } else {
      setTimeout(function () {
        if (!state.hoverPopoverBlockId && ui.hoverPopover) {
          ui.hoverPopover.classList.add("ra-hidden");
        }
      }, 170);
    }
  }

  function openHoverPopover(blockId, triggerEl) {
    if (!ui.hoverPopover || !triggerEl || !triggerEl.isConnected || state.selectionState.visible) return;
    cancelHoverPopoverClose();
    state.hoverPopoverBlockId = blockId;
    var isPlaying = state.playback.state === "PLAYING";
    var active = state.activeReadingBlockId === blockId && state.playback.state !== "STOPPED";
    var html = active ? '<button type="button" class="ra-hp-btn ra-hp-primary" data-hp-action="toggle">' +
      (isPlaying ? ICONS.pause + "<span>暂停</span>" : ICONS.play + "<span>继续</span>") +
      '</button><button type="button" class="ra-hp-btn" data-hp-action="stop">' + ICONS.stop + '<span>停止</span></button>' : '';
    html += '<button type="button" class="ra-hp-btn" data-hp-action="continuous">' + ICONS.continuous + '<span>从此句连读</span></button>';

    ui.hoverPopover.innerHTML = html;
    ui.hoverPopover.classList.remove("ra-hidden");

    // Wire action clicks
    var btns = ui.hoverPopover.querySelectorAll("[data-hp-action]");
    for (var i = 0; i < btns.length; i++) {
      (function (b) {
        b.addEventListener("click", function (e) {
          e.preventDefault();
          e.stopPropagation();
          var act = b.getAttribute("data-hp-action");
          closeHoverPopover(true);
          if (act === "continuous") {
            startContinuousFromBlock(blockId);
          } else if (act === "toggle") {
            invokeSw(isPlaying ? "pause" : "resume")
              .then(pollPlaybackOnce)
              .catch(function () {});
          } else if (act === "stop") {
            invokeSw("stop").then(pollPlaybackOnce).catch(function () {});
          }
        });
      })(btns[i]);
    }

    // Position cleanly above the trigger (or flip below if near top edge), viewport-clamped
    var rect = triggerEl.getBoundingClientRect();
    var popRect = ui.hoverPopover.getBoundingClientRect();
    var popW = popRect.width || 168;
    var popH = popRect.height || 32;

    var left = rect.left + rect.width / 2 - popW / 2;
    left = clamp(left, 10, window.innerWidth - popW - 10);

    var top = rect.top - popH - 7;
    if (top < 10) {
      top = rect.bottom + 7;
    }

    ui.hoverPopover.style.left = Math.round(left) + "px";
    ui.hoverPopover.style.top = Math.round(top) + "px";

    requestAnimationFrame(function () {
      if (state.hoverPopoverBlockId === blockId && ui.hoverPopover) {
        ui.hoverPopover.classList.add("ra-visible");
      }
    });
  }

  /* =========================================================================
   * Active Paragraph Highlight & Auto-Scroll
   * ========================================================================= */
  function setActiveReadingBlock(blockId, visualState) {
    if (state.activeReadingBlockId && state.activeReadingBlockId !== blockId) {
      var prev = state.blockMap.get(state.activeReadingBlockId);
      if (prev) {
        if (prev.el && prev.el.isConnected) {
          prev.el.removeAttribute("data-ra-reading");
          prev.el.removeAttribute("data-ra-hl");
          prev.el.removeAttribute("data-ra-theme");
        }
        updateTriggerVisualState(prev.triggerEl, "idle");
      }
    }

    state.activeReadingBlockId = blockId;
    if (!blockId) return;

    var entry = state.blockMap.get(blockId);
    if (!entry) return;

    var hlStyle = state.settings.highlightStyle || "soft-fill";
    if (entry.el && entry.el.isConnected) {
      entry.el.setAttribute("data-ra-reading", "true");
      entry.el.setAttribute("data-ra-hl", hlStyle);
      entry.el.setAttribute("data-ra-theme", state.resolvedTheme);

      if (
        state.settings.autoScroll !== false &&
        state.lastScrolledBlockId !== blockId &&
        (visualState === "playing" || visualState === "loading")
      ) {
        state.lastScrolledBlockId = blockId;
        var rect = entry.el.getBoundingClientRect();
        if (rect.top < 72 || rect.bottom > window.innerHeight - 110) {
          try {
            entry.el.scrollIntoView({ behavior: "smooth", block: "center" });
          } catch (_) {}
        }
      }
    }
    updateTriggerVisualState(entry.triggerEl, visualState || "playing");
  }

  function clearActiveReadingBlock() {
    if (state.activeReadingBlockId) {
      var prev = state.blockMap.get(state.activeReadingBlockId);
      if (prev) {
        if (prev.el && prev.el.isConnected) {
          prev.el.removeAttribute("data-ra-reading");
          prev.el.removeAttribute("data-ra-hl");
          prev.el.removeAttribute("data-ra-theme");
        }
        updateTriggerVisualState(prev.triggerEl, "idle");
      }
    }
    state.activeReadingBlockId = null;
    state.lastScrolledBlockId = null;
  }

  function locateActiveParagraph() {
    if (!state.activeReadingBlockId) {
      showToast("当前未绑定页面段落");
      return;
    }
    var entry = state.blockMap.get(state.activeReadingBlockId);
    if (!entry || !entry.el || !entry.el.isConnected) {
      showToast("该段落已离开当前视图");
      return;
    }
    try {
      entry.el.scrollIntoView({ behavior: "smooth", block: "center" });
    } catch (_) {}
    entry.el.setAttribute("data-ra-locate-pulse", "true");
    setTimeout(function () {
      if (entry.el) entry.el.removeAttribute("data-ra-locate-pulse");
    }, 1100);
  }

  function findBlockMatchingSentence(sentence) {
    if (!sentence || sentence.length < 6) return null;
    var needle = sentence.replace(/\s+/g, " ").trim().slice(0, 26);
    if (needle.length < 6) return null;
    for (var i = 0; i < state.orderedBlocks.length; i++) {
      var b = state.orderedBlocks[i];
      if (b.text && b.text.indexOf(needle) !== -1) {
        return b.id;
      }
    }
    return null;
  }

  /* =========================================================================
   * Smart Playback Polling (0% CPU when STOPPED, 400ms only when active)
   * ========================================================================= */
  function startPolling() {
    if (state.pollTimer) return;
    state.pollTimer = setInterval(function () {
      pollPlaybackOnce();
    }, 400);
  }

  function stopPolling() {
    if (state.pollTimer) {
      clearInterval(state.pollTimer);
      state.pollTimer = null;
    }
  }

  function pollPlaybackOnce() {
    if (state.pollInFlight || !isContextValid()) return;
    state.pollInFlight = true;
    invokeSw("getPlaybackState")
      .then(function (info) {
        state.pollInFlight = false;
        if (playbackStarting && info && info.state === "STOPPED") return;
        applyPlaybackState(info || { state: "STOPPED" });
      })
      .catch(function (err) {
        state.pollInFlight = false;
        stopPolling();
        if (!disposed && state.localPlaybackOwner) {
          applyPlaybackState({state: "STOPPED"});
          showToast("朗读连接已中断，请再次点击句子喇叭重试。", 3600);
        }
      });
  }

  function applyPlaybackState(info) {
    var st = (info && info.state) || "STOPPED";
    var meta = (info && info.meta) || null;
    var speechInfo = (info && info.speechInfo) || null;
    var errObj = (info && info.playbackError) || null;

    state.playback = {
      state: st,
      speechInfo: speechInfo,
      meta: meta,
      playbackError: errObj
    };

    if (errObj) {
      var errMsg =
        typeof errObj === "string"
          ? errObj
          : errObj.message || errObj.code || "朗读出错";
      if (errMsg && errMsg !== state.lastErrorKey) {
        state.lastErrorKey = errMsg;
        showToast("朗读提示：" + errMsg, 3600);
      }
    } else if (st === "PLAYING") {
      state.lastErrorKey = "";
    }

    if (speechInfo && typeof speechInfo.rate === "number" && speechInfo.rate > 0) {
      state.rate = speechInfo.rate;
    }

    if (st === "STOPPED") {
      continuousMode = false;
        stopPolling();
      state.localPlaybackOwner = false;
      state.activeSelectionText = "";
      clearActiveReadingBlock();
      updateFabPlayingVisual(false);
      hideMiniPlayer();
      var selNowStopped = isReadingCurrentSelection();
      if (state.selectionState.visible && selNowStopped !== state.lastSelPlayingState) {
        state.lastSelPlayingState = selNowStopped;
        renderSelectionPopover();
      }
      if (state.panelOpen && state.lastPanelPlaybackState !== st) {
        state.lastPanelPlaybackState = st;
        renderPanel();
      }
      return;
    }

    // Active playback: LOADING | PLAYING | PAUSED
    startPolling();

    // Determine whether this playback belongs to this page
    var belongsToThisTab = false;
    var resolvedBlockId = null;

    if (meta && meta.activeBlockId && state.blockMap.has(meta.activeBlockId)) {
      belongsToThisTab = true;
      resolvedBlockId = meta.activeBlockId;
    } else if (state.localPlaybackOwner) {
      belongsToThisTab = true;
      if (meta && meta.activeBlockId && state.blockMap.has(meta.activeBlockId)) {
        resolvedBlockId = meta.activeBlockId;
      } else if (
        meta &&
        meta.mode !== "selection" &&
        speechInfo &&
        Array.isArray(speechInfo.texts) &&
        speechInfo.position
      ) {
        var curSent = speechInfo.texts[speechInfo.position.index];
        resolvedBlockId = findBlockMatchingSentence(curSent) || state.activeReadingBlockId;
      }
    } else if (
      document.visibilityState === "visible" &&
      meta &&
      meta.sourceType === "tab"
    ) {
      if (!meta.sourceSignature || meta.sourceSignature === state.currentSignature) {
        belongsToThisTab = true;
        if (speechInfo && Array.isArray(speechInfo.texts) && speechInfo.position) {
          resolvedBlockId = findBlockMatchingSentence(
            speechInfo.texts[speechInfo.position.index]
          );
        }
      }
    }

    if (belongsToThisTab && resolvedBlockId) {
      var vState =
        st === "PLAYING" ? "playing" : st === "LOADING" ? "loading" : "paused";
      setActiveReadingBlock(resolvedBlockId, vState);
    } else if (!belongsToThisTab || (meta && meta.mode === "selection")) {
      clearActiveReadingBlock();
    }

    updateFabPlayingVisual(belongsToThisTab && (st === "PLAYING" || st === "LOADING"));

    if (belongsToThisTab && state.settings.miniPlayerEnabled !== false) {
      renderMiniPlayer();
    } else {
      hideMiniPlayer();
    }

    var selPlayingNow = isReadingCurrentSelection();
    if (state.selectionState.visible && selPlayingNow !== state.lastSelPlayingState) {
      state.lastSelPlayingState = selPlayingNow;
      renderSelectionPopover();
    }
    if (state.panelOpen && state.lastPanelPlaybackState !== st) {
      state.lastPanelPlaybackState = st;
      renderPanel();
    }
  }

  /* =========================================================================
   * Floating Ball (Draggable + Click to Toggle Quick Control Panel)
   * ========================================================================= */
  function updateFabVisibilityAndPosition() {
    if (!ui.fabShell) return;
    var eff = getEffectiveConfig();
    if (!eff.floatingBallEnabled) {
      ui.fabShell.classList.add("ra-hidden");
      closePanel();
      return;
    }
    ui.fabShell.classList.remove("ra-hidden");
    var side = state.settings.floatingBallSide === "left" ? "left" : "right";
    ui.fabShell.setAttribute("data-side", side);
    ui.fabShell.style.left = "";
    ui.fabShell.style.right = "";
    ui.fabShell.style.top =
      clamp(Number(state.settings.floatingBallTopPercent) || 60, 10, 88) + "%";
  }

  function updateFabPlayingVisual(isSpeaking) {
    if (!ui.fabShell || !ui.fabOrb) return;
    ui.fabShell.classList.toggle("ra-playing", !!isSpeaking);
    if (isSpeaking) {
      ui.fabOrb.innerHTML = '<span class="ra-wave-bars"><i></i><i></i><i></i></span>';
    } else {
      ui.fabOrb.innerHTML = BRAND_MARK;
    }
  }

  function setupFabDragAndClick() {
    var dragging = false;
    var moved = false;
    var startX = 0;
    var startY = 0;
    var startLeftPx = 0;
    var startTopPx = 0;
    var pointerId = null;

    ui.fabBtn.addEventListener("pointerdown", function (e) {
      if (e.button !== 0) return;
      e.stopPropagation();
      dragging = true;
      moved = false;
      startX = e.clientX;
      startY = e.clientY;
      var rect = ui.fabShell.getBoundingClientRect();
      startLeftPx = rect.left;
      startTopPx = rect.top + rect.height / 2;
      pointerId = e.pointerId;
      try {
        ui.fabBtn.setPointerCapture(pointerId);
      } catch (_) {}
    });

    ui.fabBtn.addEventListener("pointermove", function (e) {
      if (!dragging) return;
      var dx = e.clientX - startX;
      var dy = e.clientY - startY;
      if (!moved && Math.hypot(dx, dy) > 5) {
        moved = true;
        ui.fabShell.classList.add("ra-dragging");
        closePanel();
      }
      if (moved) {
        var newTopPx = clamp(startTopPx + dy, window.innerHeight * 0.1, window.innerHeight * 0.88);
        var pct = (newTopPx / window.innerHeight) * 100;
        ui.fabShell.style.right = "auto";
        ui.fabShell.style.left = clamp(startLeftPx + dx, 0, Math.max(0, window.innerWidth - ui.fabShell.offsetWidth)) + "px";
        ui.fabShell.style.top = pct.toFixed(2) + "%";
        if (state.panelOpen) positionPanel();
      }
    });

    function finishPointer(e) {
      if (!dragging) return;
      dragging = false;
      ui.fabShell.classList.remove("ra-dragging");
      if (pointerId !== null) {
        try {
          ui.fabBtn.releasePointerCapture(pointerId);
        } catch (_) {}
        pointerId = null;
      }

      if (moved) {
        var rect = ui.fabShell.getBoundingClientRect();
        var pct = clamp(((rect.top + rect.height / 2) / window.innerHeight) * 100, 10, 88);
        var rounded = Math.round(pct * 10) / 10;
        var side = rect.left + rect.width / 2 < window.innerWidth / 2 ? "left" : "right";
        state.settings.floatingBallTopPercent = rounded;
        state.settings.floatingBallSide = side;
        updateFabVisibilityAndPosition();
        persistImmersiveSettings({ floatingBallTopPercent: rounded, floatingBallSide: side });
      } else if (e.type === "pointerup") {
        togglePanel();
      }
    }

    ui.fabBtn.addEventListener("pointerup", finishPointer);
    ui.fabBtn.addEventListener("pointercancel", finishPointer);
  }

  /* =========================================================================
   * Immersive Quick Control Panel
   * ========================================================================= */
  function togglePanel() {
    if (state.panelOpen) {
      closePanel();
    } else {
      openPanel();
    }
  }

  function openPanel() {
    if (!ui.panel) return;
    state.panelOpen = true;
    ui.fabShell.classList.add("ra-panel-open");
    ui.panel.classList.remove("ra-hidden");
    renderPanel();
    positionPanel();
    requestAnimationFrame(function () {
      if (state.panelOpen && ui.panel) ui.panel.classList.add("ra-open");
    });
    loadVoicesList();
    pollPlaybackOnce();
  }

  function closePanel() {
    if (!state.panelOpen) return;
    state.panelOpen = false;
    if (ui.fabShell) ui.fabShell.classList.remove("ra-panel-open");
    if (ui.panel) {
      ui.panel.classList.remove("ra-open");
      setTimeout(function () {
        if (!state.panelOpen && ui.panel) {
          ui.panel.classList.add("ra-hidden");
        }
      }, 190);
    }
  }

  function positionPanel() {
    if (!ui.panel || !ui.fabShell) return;
    var side = state.settings.floatingBallSide === "left" ? "left" : "right";
    ui.panel.setAttribute("data-side", side);

    var fabRect = ui.fabShell.getBoundingClientRect();
    var panelRect = ui.panel.getBoundingClientRect();
    var panelW = Math.min(panelRect.width || 312, window.innerWidth - 24);
    var panelH = Math.min(panelRect.height || 460, window.innerHeight - 28);

    var left;
    if (side === "left") {
      left = fabRect.right + 10;
      if (left + panelW > window.innerWidth - 12) {
        left = window.innerWidth - panelW - 12;
      }
    } else {
      left = fabRect.left - panelW - 10;
      if (left < 12) left = 12;
    }

    left = clamp(left, 12, Math.max(12, window.innerWidth - panelW - 12));
    var top = fabRect.top + fabRect.height / 2 - panelH / 2;
    top = clamp(top, 14, Math.max(14, window.innerHeight - panelH - 14));

    ui.panel.style.left = Math.round(left) + "px";
    ui.panel.style.top = Math.round(top) + "px";
  }

  function loadVoicesList() {
    invokeSw("getVoicesList")
      .then(function (list) {
        if (Array.isArray(list)) {
          state.voices = list;
          state.voicesLoaded = true;
          if (state.panelOpen) { renderPanel(); positionPanel(); }
        }
      })
      .catch(function () {});
  }

  function buildVoiceOptionsHtml() {
    var current = state.voiceName || "";
    var html =
      '<option value=""' + (!current ? " selected" : "") + ">自动选择语音 (Auto)</option>";

    if (!state.voices || !state.voices.length) {
      if (current) {
        html +=
          '<option value="' +
          escapeHtml(current) +
          '" selected>' +
          escapeHtml(current) +
          "</option>";
      }
      return html;
    }

    var groups = {
      custom: { label: "自定义 TTS API", items: [] },
      offline: { label: "本地 / 离线语音", items: [] },
      cloud: { label: "系统与云端语音", items: [] }
    };

    var seenNames = new Set();
    for (var i = 0; i < state.voices.length; i++) {
      var v = state.voices[i];
      if (!v || !v.voiceName || seenNames.has(v.voiceName)) continue;
      seenNames.add(v.voiceName);

      if (v.isCustomApi || /^CustomAPI \[/.test(v.voiceName)) {
        groups.custom.items.push(v);
      } else if (v.isOffline) {
        groups.offline.items.push(v);
      } else {
        groups.cloud.items.push(v);
      }
    }

    var groupOrder = ["custom", "offline", "cloud"];
    for (var g = 0; g < groupOrder.length; g++) {
      var grp = groups[groupOrder[g]];
      if (!grp.items.length) continue;
      html += '<optgroup label="' + escapeHtml(grp.label) + '">';
      for (var k = 0; k < grp.items.length; k++) {
        var voice = grp.items[k];
        var sel = voice.voiceName === current ? " selected" : "";
        var label = voice.voiceName;
        if (voice.lang && label.indexOf(voice.lang) === -1) {
          label += " (" + voice.lang + ")";
        }
        html +=
          '<option value="' +
          escapeHtml(voice.voiceName) +
          '"' +
          sel +
          ">" +
          escapeHtml(label) +
          "</option>";
      }
      html += "</optgroup>";
    }

    if (current && !seenNames.has(current)) {
      html +=
        '<option value="' +
        escapeHtml(current) +
        '" selected>' +
        escapeHtml(current) +
        "</option>";
    }
    return html;
  }

  function getActiveVoiceBadgeHtml() {
    var name = state.voiceName || "";
    if (/^CustomAPI \[/.test(name)) {
      return '<span class="ra-badge ra-badge-blue">Custom API</span>';
    }
    return "";
  }

  function renderPanel() {
    if (!ui.panel) return;
    var s = state.settings;
    var eff = getEffectiveConfig();
    var pState = state.playback.state;
    state.lastPanelPlaybackState = pState;
    var isActive = pState === "PLAYING" || pState === "PAUSED" || pState === "LOADING";
    var isPlaying = pState === "PLAYING";

    var themeIcon =
      state.themeMode === "light"
        ? ICONS.sun
        : state.themeMode === "dark"
        ? ICONS.moon
        : ICONS.autoTheme;
    var themeText =
      state.themeMode === "light" ? "亮" : state.themeMode === "dark" ? "暗" : "自动";

    var pMode = s.paragraphButtonMode || "hover";
    var pOn = s.enabled !== false && pMode !== "off";
    var selOn = s.selectionPopupEnabled !== false;
    var selMode = s.selectionTriggerMode || "toolbar";
    var extMode = state.extractionMode || "smart";
    var hlStyle = s.highlightStyle || "soft-fill";

    var primaryBtns = "";
    if (!isActive) {
      primaryBtns = '<button type="button" class="ra-btn-primary" data-act="play-page">' + ICONS.play + '<span>朗读本页</span></button>' + '<button type="button" class="ra-btn-secondary" data-act="force-refresh">' + ICONS.refresh + '<span>更新喇叭</span></button>';
    } else {
      primaryBtns =
        '<button type="button" class="ra-btn-primary" data-act="toggle-play">' +
        (isPlaying ? ICONS.pause + "<span>暂停</span>" : ICONS.play + "<span>继续</span>") +
        "</button>" +
        '<button type="button" class="ra-btn-secondary ra-btn-danger" data-act="stop">' +
        ICONS.stop +
        "<span>停止</span></button>" +
        '<button type="button" class="ra-btn-secondary" data-act="force-refresh" title="重新抓取当前页面">' +
        ICONS.refresh +
        "</button>";
    }

    var speedHtml = "";
    for (var i = 0; i < SPEED_PRESETS.length; i++) {
      var sp = SPEED_PRESETS[i];
      var activeCls = Math.abs(state.rate - sp) < 0.04 ? " ra-active" : "";
      speedHtml +=
        '<button type="button" class="ra-speed-chip' +
        activeCls +
        '" data-rate="' +
        sp +
        '">' +
        formatRate(sp) +
        "</button>";
    }

    ui.panel.innerHTML =
      '<div class="ra-panel-header">' +
      '  <div class="ra-brand">' +
      '    <span class="ra-brand-mark">' +
      BRAND_MARK +
      "</span>" +
      '    <span class="ra-brand-title">无障碍听读</span>' +
      "  </div>" +
      '  <div class="ra-header-actions">' +
      '    <button type="button" class="ra-theme-pill" data-act="cycle-theme" title="切换主题（亮 / 暗 / 自动）">' +
      themeIcon +
      "<span>" +
      themeText +
      "</span></button>" +
      '    <button type="button" class="ra-icon-btn" data-act="open-options" title="打开扩展设置">' +
      ICONS.settings +
      "</button>" +
      '    <button type="button" class="ra-icon-btn" data-act="close-panel" title="关闭面板">' +
      ICONS.close +
      "</button>" +
      "  </div>" +
      "</div>" +
      '<div class="ra-panel-body">' +
      '  <div class="ra-cta-row">' +
      primaryBtns +
      "  </div>" +
      /* Immersive Controls Card */
      '  <div class="ra-card">' +
      '    <div class="ra-row-col">' +
      '      <div class="ra-row">' +
      '        <span class="ra-label">句子朗读图标</span>' +
      '        <button type="button" class="ra-switch" role="switch" aria-checked="' +
      (pOn ? "true" : "false") +
      '" data-act="toggle-para"></button>' +
      "      </div>" +
      '      <div class="ra-seg ra-seg-full">' +
      '        <button type="button" class="ra-seg-btn' +
      (pMode === "always" ? " ra-active" : "") +
      '" data-para-mode="always">常驻</button>' +
      '        <button type="button" class="ra-seg-btn' +
      (pMode === "hover" ? " ra-active" : "") +
      '" data-para-mode="hover">悬停</button>' +
      '        <button type="button" class="ra-seg-btn' +
      (pMode === "off" ? " ra-active" : "") +
      '" data-para-mode="off">关闭</button>' +
      "      </div>" +
      "    </div>" +
      '    <div class="ra-divider"></div>' +
      '    <div class="ra-row">' +
      '      <span class="ra-label">划词朗读浮窗</span>' +
      '      <div style="display:flex;align-items:center;gap:6px;">' +
      '        <div class="ra-seg">' +
      '          <button type="button" class="ra-seg-btn' +
      (selMode === "toolbar" ? " ra-active" : "") +
      '" data-sel-mode="toolbar">工具条</button>' +
      '          <button type="button" class="ra-seg-btn' +
      (selMode === "icon" ? " ra-active" : "") +
      '" data-sel-mode="icon">圆点</button>' +
      "        </div>" +
      '        <button type="button" class="ra-switch" role="switch" aria-checked="' +
      (selOn ? "true" : "false") +
      '" data-act="toggle-sel"></button>' +
      "      </div>" +
      "    </div>" +
      '    <div class="ra-divider"></div>' +
      '    <div class="ra-row-col">' +
      '      <div class="ra-row">' +
      '        <span class="ra-label">正文提取范围</span>' +
      '        <span class="ra-sublabel">已识别 ' +
      state.orderedBlocks.length +
      " 句（附近）</span>" +
      "      </div>" +
      '      <div class="ra-seg ra-seg-full">' +
      '        <button type="button" class="ra-seg-btn' +
      (extMode === "smart" ? " ra-active" : "") +
      '" data-ext-mode="smart">智能</button>' +
      '        <button type="button" class="ra-seg-btn' +
      (extMode === "full" ? " ra-active" : "") +
      '" data-ext-mode="full">含目录</button>' +
      '        <button type="button" class="ra-seg-btn' +
      (extMode === "main" ? " ra-active" : "") +
      '" data-ext-mode="main">仅正文</button>' +
      "      </div>" +
      "    </div>" +
      '    <div class="ra-divider"></div>' +
      '    <div class="ra-row">' +
      '      <span class="ra-label">高亮样式</span>' +
      '      <div class="ra-seg">' +
      '        <button type="button" class="ra-seg-btn' +
      (hlStyle === "soft-fill" ? " ra-active" : "") +
      '" data-hl-style="soft-fill">柔光</button>' +
      '        <button type="button" class="ra-seg-btn' +
      (hlStyle === "left-border" ? " ra-active" : "") +
      '" data-hl-style="left-border">左线</button>' +
      '        <button type="button" class="ra-seg-btn' +
      (hlStyle === "underline" ? " ra-active" : "") +
      '" data-hl-style="underline">下划线</button>' +
      "      </div>" +
      "    </div>" +
      "  </div>" +
      /* Voice & Speed Card */
      '  <div class="ra-card">' +
      '    <div class="ra-row-col">' +
      '      <div class="ra-row">' +
      '        <span class="ra-label">当前语音 ' +
      getActiveVoiceBadgeHtml() +
      "</span>" +
      "      </div>" +
      '      <div class="ra-select-wrap">' +
      '        <select class="ra-select" data-act="select-voice" aria-label="选择朗读语音">' +
      buildVoiceOptionsHtml() +
      "        </select>" +
      '        <span class="ra-select-caret">' +
      ICONS.chevronDown +
      "</span>" +
      "      </div>" +
      "    </div>" +
      '    <div class="ra-row-col">' +
      '      <div class="ra-row">' +
      '        <span class="ra-label">语速调节</span>' +
      '        <span class="ra-sublabel" style="font-family:var(--ra-font-mono)">' +
      formatRate(state.rate) +
      "</span>" +
      "      </div>" +
      '      <div class="ra-speed-row">' +
      speedHtml +
      "      </div>" +
      "    </div>" +
      '    <div class="ra-row-col">' +
      '      <div class="ra-row"><label class="ra-label" for="ra-quick-volume">朗读音量</label>' +
      '        <output class="ra-sublabel" data-volume-value>' + Math.round(state.volume * 100) + '%</output></div>' +
      '      <input id="ra-quick-volume" class="ra-volume-slider" data-act="set-volume" type="range" min="0" max="1" step="0.05" value="' + state.volume + '" aria-label="朗读音量">' +
      "    </div>" +
      "  </div>" +
      "</div>" +
      /* Site Rule Footer */
      '<div class="ra-panel-footer">' +
      '  <div class="ra-row">' +
      '    <span class="ra-sublabel" style="color:var(--ra-ink-secondary);font-weight:500;">在本站暂停沉浸式按钮</span>' +
      '    <button type="button" class="ra-switch" role="switch" aria-checked="' +
      (eff.siteDisabled ? "true" : "false") +
      '" data-act="toggle-site-disable"></button>' +
      "  </div>" +
      '  <div class="ra-footer-links">' +
      '    <span>快捷键 <span class="ra-kbd">Alt+R</span> 切换图标</span>' +
      '    <button type="button" class="ra-link-btn" data-act="hide-fab">隐藏悬浮球</button>' +
      "  </div>" +
      "</div>";

    bindPanelEvents();
  }

  function bindPanelEvents() {
    if (!ui.panel) return;

    var onClick = function (selector, handler) {
      var els = ui.panel.querySelectorAll(selector);
      for (var i = 0; i < els.length; i++) {
        els[i].addEventListener("click", handler);
      }
    };

    onClick("[data-act='close-panel']", function () {
      closePanel();
    });

    onClick("[data-act='open-options']", function () {
      invokeSw("openOptionsPage").catch(function () {});
      closePanel();
    });

    onClick("[data-act='cycle-theme']", function () {
      var order = ["system", "light", "dark"];
      var next = order[(order.indexOf(state.themeMode) + 1) % order.length];
      state.themeMode = next;
      var update = { themeMode: next };
      if (next === "light") {
        state.darkMode = false;
        update.darkMode = false;
      } else if (next === "dark") {
        state.darkMode = true;
        update.darkMode = true;
      } else {
        state.darkMode = undefined;
        if (isContextValid() && extApi.storage && extApi.storage.local) {
          try {
            extApi.storage.local.remove("darkMode");
          } catch (_) {}
        }
      }
      storageSet(update);
      applyTheme();
      showToast(
        "主题已切换：" + (next === "light" ? "暖纸浅色" : next === "dark" ? "炭黑暗色" : "跟随系统")
      );
    });

    onClick("[data-act='toggle-play']", function () {
      var method = state.playback.state === "PLAYING" ? "pause" : state.playback.state === "PAUSED" ? "resume" : "stop";
      invokeSw(method).then(pollPlaybackOnce).catch(function () {});
    });

    onClick("[data-act='stop']", function () {
      invokeSw("stop").then(pollPlaybackOnce).catch(function () {});
    });

    onClick("[data-act='play-page']", function () { startContinuousFromBlock(null); });
    onClick("[data-act='force-refresh']", function () {
      forceRefreshCurrentPage();
    });

    onClick("[data-act='toggle-para']", function () {
      toggleParagraphButtons();
    });

    onClick("[data-para-mode]", function (e) {
      var mode = e.currentTarget.getAttribute("data-para-mode");
      if (mode !== "off") state.lastActiveParagraphMode = mode;
      state.settings.enabled = true;
      state.settings.paragraphButtonMode = mode;
      persistImmersiveSettings({ enabled: true, paragraphButtonMode: mode });
      scanAndDecorate(false);
      renderPanel();
    });

    onClick("[data-act='toggle-sel']", function () {
      var next = !(state.settings.selectionPopupEnabled !== false);
      state.settings.selectionPopupEnabled = next;
      persistImmersiveSettings({ selectionPopupEnabled: next });
      if (!next) hideSelectionPopover(true);
      renderPanel();
    });

    onClick("[data-sel-mode]", function (e) {
      var mode = e.currentTarget.getAttribute("data-sel-mode");
      state.settings.selectionTriggerMode = mode;
      state.settings.selectionPopupEnabled = true;
      persistImmersiveSettings({
        selectionTriggerMode: mode,
        selectionPopupEnabled: true
      });
      renderPanel();
    });

    onClick("[data-ext-mode]", function (e) {
      var mode = e.currentTarget.getAttribute("data-ext-mode");
      state.extractionMode = mode;
      state.includeNavigation = mode === "full";
      storageSet({ extractionMode: mode, includeNavigation: mode === "full" });
      scanAndDecorate(false);
      renderPanel();
      showToast(
        "提取范围：" +
          (mode === "full" ? "含目录全页" : mode === "main" ? "仅核心正文" : "智能正文") +
          "（" +
          state.orderedBlocks.length +
          " 段）"
      );
    });

    onClick("[data-hl-style]", function (e) {
      var hl = e.currentTarget.getAttribute("data-hl-style");
      state.settings.highlightStyle = hl;
      persistImmersiveSettings({ highlightStyle: hl });
      if (state.activeReadingBlockId) {
        var entry = state.blockMap.get(state.activeReadingBlockId);
        if (entry && entry.el) entry.el.setAttribute("data-ra-hl", hl);
      }
      renderPanel();
    });

    var voiceSelect = ui.panel.querySelector("[data-act='select-voice']");
    if (voiceSelect) {
      voiceSelect.addEventListener("change", function () {
        var chosen = voiceSelect.value;
        state.voiceName = chosen;
        invokeSw("setVoice", [chosen]).catch(function () {
          storageSet({ voiceName: chosen });
        });
        showToast("已切换语音：" + (chosen ? formatVoiceBadge(chosen) : "自动选择"));
        renderPanel();
      });
    }

    onClick("[data-rate]", function (e) {
      var val = parseFloat(e.currentTarget.getAttribute("data-rate"));
      if (!isNaN(val)) applyRateChange(val);
    });

    var volumeSlider = ui.panel.querySelector("[data-act='set-volume']");
    if (volumeSlider) {
      volumeSlider.addEventListener("input", function () {
        ui.panel.querySelector("[data-volume-value]").textContent = Math.round(Number(volumeSlider.value) * 100) + "%";
      });
      volumeSlider.addEventListener("change", function () {
        state.volume = clamp(Number(volumeSlider.value), 0, 1);
        storageSet({ volume: state.volume });
      });
    }

    onClick("[data-act='toggle-site-disable']", function () {
      var rules = cloneObj(state.settings.siteRules || {});
      var cur = rules[HOSTNAME] || {};
      cur.disabled = !cur.disabled;
      rules[HOSTNAME] = cur;
      state.settings.siteRules = rules;
      persistImmersiveSettings({ siteRules: rules });
      scanAndDecorate(false);
      if (cur.disabled) hideSelectionPopover(true);
      renderPanel();
      showToast(cur.disabled ? "已在本站暂停沉浸式按钮" : "已在本站恢复沉浸式按钮");
    });

    onClick("[data-act='hide-fab']", function () {
      state.settings.floatingBallEnabled = false;
      persistImmersiveSettings({ floatingBallEnabled: false });
      updateFabVisibilityAndPosition();
      showToast("已隐藏悬浮球 — 按 Alt+R 或在设置页可随时恢复", 3600);
    });
  }

  function readVisibleSentence() {
    scanAndDecorate(false);
    var id = state.lastHoveredBlockId && state.blockMap.has(state.lastHoveredBlockId)
      ? state.lastHoveredBlockId : findFirstVisibleBlockId();
    if (id) startSingleBlock(id);
    else showToast("请点击原网页中要朗读的句子喇叭，或先划选文字。");
  }

  function forceRefreshCurrentPage() {
    var result = scanAndDecorate(true);
    showToast("已更新附近 " + result.blockCount + " 句，点击喇叭即可朗读。");
    if (state.panelOpen) renderPanel();
  }

  function applyRateChange(newRate) {
    state.rate = newRate;
    var patch = {rate: newRate};
    patch["rate" + (state.voiceName || "")] = newRate;
    storageSet(patch);
    invokeSw("setRate", [newRate]).catch(function () {});
    if (state.panelOpen) renderPanel();
    if (state.selectionState.visible) renderSelectionPopover();
    if (ui.miniPlayer && !ui.miniPlayer.classList.contains("ra-hidden")) {
      renderMiniPlayer();
    }
    showToast("语速已设为 " + formatRate(newRate), 1400);
  }

  function cycleSpeedRate() {
    var idx = -1;
    for (var i = 0; i < RATE_CYCLE.length; i++) {
      if (Math.abs(state.rate - RATE_CYCLE[i]) < 0.05) {
        idx = i;
        break;
      }
    }
    var next = RATE_CYCLE[(idx + 1) % RATE_CYCLE.length];
    applyRateChange(next);
  }

  function persistImmersiveSettings(patch) {
    var next = mergeImmersiveSettings(Object.assign({}, state.settings, patch));
    state.settings = next;
    storageSet({ immersiveSettings: next });
  }

  /* =========================================================================
   * Selection Floating Toolbar & Trigger Dot (划词朗读)
   * ========================================================================= */
  function findAnchorBlockForNode(node) {
    if (!node) return null;
    var el = node.nodeType === 3 ? node.parentElement : node;
    if (!el || !el.closest) return null;
    var blockEl = el.closest("[data-ra-block-id]");
    if (blockEl) {
      var id = blockEl.getAttribute("data-ra-block-id");
      if (state.blockMap.has(id)) return id;
    }
    // A nearby article is not the source of a comment or a shadow-root selection.
    var block = state.orderedBlocks.find(function (entry) { return entry.el && entry.el.contains(node); });
    if (block) return block.id;
    return null;
  }

  function rememberSelectionRoots(event) {
    var path = event.composedPath ? event.composedPath() : [event.target];
    if (isOwnUiNode(path[0])) return false;
    if (event.type === "pointerdown") state.selectionRoots = [];
    path.forEach(function (node) {
      var root = node && node.getRootNode && node.getRootNode();
      if (root && root.host && state.selectionRoots.indexOf(root) < 0) state.selectionRoots.push(root);
    });
    return true;
  }

  function scheduleSelectionTrigger() {
    clearTimeout(state.selectionTimer);
    state.selectionTimer = setTimeout(function () {
      state.selectionTimer = null;
      if (!disposed && !state.selectionPointerDown) handleSelectionTrigger();
    }, 40);
  }

  function getSelectionInfo() {
    var sel = window.getSelection();
    if (!sel || sel.rangeCount === 0) return null;
    // A native shadow-root selection can expose collapsed host endpoints while
    // still containing real selected text. Never use isCollapsed as its gate.
    var text = sel.toString().replace(/\s+/g, " ").trim();
    if (!text) return null;

    var roots = state.selectionRoots.filter(function (root) { return root.host.isConnected; });
    [sel.anchorNode, sel.focusNode].forEach(function (node) {
      for (var root = node && node.getRootNode(); root && root.host; root = root.host.getRootNode()) {
        if (roots.indexOf(root) < 0) roots.push(root);
      }
    });
    var range = sel.getRangeAt(0);
    // Chromium may rescope getRangeAt() to the shadow host. Resolve the actual
    // text endpoints so web-component comments retain their selection geometry.
    if (roots.length && sel.getComposedRanges) {
      try {
        var composed = sel.getComposedRanges({shadowRoots: roots})[0];
        if (composed && composed.startContainer.getRootNode() === composed.endContainer.getRootNode()) {
          range = document.createRange();
          range.setStart(composed.startContainer, composed.startOffset);
          range.setEnd(composed.endContainer, composed.endOffset);
        }
      } catch (_) {}
    } else if (roots.length) {
      roots.some(function (root) {
        var inner = root.getSelection && root.getSelection();
        if (!inner || !inner.rangeCount || !inner.toString().trim()) return false;
        range = inner.getRangeAt(0);
        return true;
      });
    }
    if (state.settings.selectionIgnoreInputs !== false) {
      if (isEditableElement(range.startContainer) || isEditableElement(range.endContainer)) {
        return null;
      }
    }
    if (isOwnUiNode(range.startContainer) || isOwnUiNode(range.endContainer)) {
      return null;
    }

    var rects = Array.from(range.getClientRects()).filter(function (rect) {
      return rect.width > 0 && rect.height > 0 && rect.bottom > 0 && rect.top < innerHeight && rect.right > 0 && rect.left < innerWidth;
    });
    var backward = sel.focusNode === range.startContainer && sel.focusOffset === range.startOffset;
    var rect = backward ? rects[0] : rects[rects.length - 1];

    return {
      text: text,
      rect: rect || null,
      range: range.cloneRange(),
      anchorBlockId: findAnchorBlockForNode(range.startContainer)
    };
  }

  function handleSelectionTrigger() {
    var eff = getEffectiveConfig();
    if (!eff.selectionPopupEnabled) {
      hideSelectionPopover(true);
      return;
    }
    var info = getSelectionInfo();
    if (!info || !info.rect) {
      hideSelectionPopover(false);
      return;
    }

    closeHoverPopover(true);
    var wasExpanded = state.selectionState.visible && state.selectionState.text === info.text && state.selectionState.expanded;
    state.selectionState = {
      visible: true,
      expanded: wasExpanded || state.settings.selectionTriggerMode !== "icon",
      text: info.text,
      rect: info.rect,
      anchorBlockId: info.anchorBlockId
    };
    renderSelectionPopover();
  }

  function hideSelectionPopover(immediate) {
    if (immediate) {
      clearTimeout(state.selectionTimer);
      state.selectionTimer = null;
    }
    state.selectionState.visible = false;
    if (!ui.selPop) return;
    ui.selPop.classList.remove("ra-visible");
    if (immediate) {
      ui.selPop.classList.add("ra-hidden");
    } else {
      setTimeout(function () {
        if (!state.selectionState.visible && ui.selPop) {
          ui.selPop.classList.add("ra-hidden");
        }
      }, 160);
    }
  }

  function positionSelectionPopover(rect) {
    if (!ui.selPop || !rect) return;
    var popRect = ui.selPop.getBoundingClientRect();
    var popW = popRect.width || (state.selectionState.expanded ? 290 : 32);
    var popH = popRect.height || 36;

    var left;
    if (!state.selectionState.expanded) {
      // Dot mode: anchor neatly near top-right corner of selection
      left = clamp(rect.right + 6, 12, window.innerWidth - popW - 12);
    } else {
      left = clamp(rect.left + rect.width / 2 - popW / 2, 12, window.innerWidth - popW - 12);
    }

    var top = rect.top - popH - 10;
    if (top < 12) {
      top = rect.bottom + 10;
    }
    top = clamp(top, 12, window.innerHeight - popH - 12);

    ui.selPop.style.left = Math.round(left) + "px";
    ui.selPop.style.top = Math.round(top) + "px";
  }

  function isReadingCurrentSelection() {
    return (
      state.playback.state !== "STOPPED" &&
      state.playback.meta &&
      state.playback.meta.mode === "selection" &&
      state.activeSelectionText === state.selectionState.text
    );
  }

  function renderSelectionPopover() {
    if (!ui.selPop || !state.selectionState.visible) return;
    ui.selPop.classList.remove("ra-hidden");

    if (!state.selectionState.expanded) {
      ui.selPop.innerHTML =
        '<button type="button" class="ra-sel-dot" data-sel-act="expand" title="展开划词朗读工具条" aria-label="展开划词朗读工具条">' +
        ICONS.speaker +
        "</button>";
      var dot = ui.selPop.querySelector("[data-sel-act='expand']");
      if (dot) {
        dot.addEventListener("click", function (e) {
          e.preventDefault();
          e.stopPropagation();
          state.selectionState.expanded = true;
          renderSelectionPopover();
        });
      }
    } else {
      var playingSel = isReadingCurrentSelection();
      state.lastSelPlayingState = playingSel;
      var primaryContent = playingSel
        ? '<span class="ra-wave-bars"><i></i><i></i><i></i></span><span>停止</span>'
        : ICONS.speaker + "<span>朗读</span>";

      var shortcut = escapeHtml((state.settings.shortcuts || {}).readSelection || "Alt+S");
      var continuousAction = state.selectionState.anchorBlockId
        ? '  <button type="button" class="ra-sel-btn ra-sel-primary" data-sel-act="continuous" title="从选中文字的起点连续往下朗读">' + ICONS.continuous + '<span>从此处开始</span></button>' : '';
      ui.selPop.innerHTML =
        '<div class="ra-sel-bar">' +
        continuousAction +
        '  <button type="button" class="ra-sel-btn' + (continuousAction ? '' : ' ra-sel-primary') + '" data-sel-act="speak" title="朗读选中文字（' + shortcut + '）">' + primaryContent + '<kbd>' + shortcut + '</kbd></button>' +
        '  <span class="ra-sel-sep"></span>' +
        '  <button type="button" class="ra-sel-btn" data-sel-act="copy" title="复制选中文字">' +
        ICONS.copy +
        "    <span>复制</span>" +
        "  </button>" +
        '  <button type="button" class="ra-sel-btn ra-sel-rate" data-sel-act="rate" title="切换语速">' +
        formatRate(state.rate) +
        "  </button>" +
        '  <button type="button" class="ra-sel-btn ra-sel-close" data-sel-act="close" aria-label="关闭">' +
        ICONS.close +
        "  </button>" +
        "</div>";

      bindSelectionToolbarEvents();
    }

    positionSelectionPopover(state.selectionState.rect);
    requestAnimationFrame(function () {
      if (state.selectionState.visible && ui.selPop) {
        ui.selPop.classList.add("ra-visible");
      }
    });
  }

  function bindSelectionToolbarEvents() {
    if (!ui.selPop) return;

    var speakBtn = ui.selPop.querySelector("[data-sel-act='speak']");
    if (speakBtn) {
      speakBtn.addEventListener("click", function (e) {
        e.preventDefault();
        e.stopPropagation();
        if (isReadingCurrentSelection()) {
          invokeSw("stop").then(pollPlaybackOnce).catch(function () {});
        } else {
          readSelectedText(state.selectionState.text);
        }
      });
    }

    var continuousBtn = ui.selPop.querySelector("[data-sel-act='continuous']");
    if (continuousBtn) continuousBtn.addEventListener("click", function (e) {
      e.preventDefault(); e.stopPropagation(); readFromSelection();
    });
    var copyBtn = ui.selPop.querySelector("[data-sel-act='copy']");
    if (copyBtn) {
      copyBtn.addEventListener("click", function (e) {
        e.preventDefault();
        e.stopPropagation();
        copyTextToClipboard(state.selectionState.text).then(function (ok) {
          if (ok && copyBtn.isConnected) {
            copyBtn.classList.add("ra-sel-copied");
            copyBtn.innerHTML = ICONS.check + "<span>已复制</span>";
            setTimeout(function () {
              if (copyBtn.isConnected) {
                copyBtn.classList.remove("ra-sel-copied");
                copyBtn.innerHTML = ICONS.copy + "<span>复制</span>";
              }
            }, 1350);
          }
        });
      });
    }

    var rateBtn = ui.selPop.querySelector("[data-sel-act='rate']");
    if (rateBtn) {
      rateBtn.addEventListener("click", function (e) {
        e.preventDefault();
        e.stopPropagation();
        cycleSpeedRate();
      });
    }

    var closeBtn = ui.selPop.querySelector("[data-sel-act='close']");
    if (closeBtn) {
      closeBtn.addEventListener("click", function (e) {
        e.preventDefault();
        e.stopPropagation();
        hideSelectionPopover(true);
      });
    }
  }

  function readSelectedText(text) {
    var clean = String(text || "").replace(/\s+/g, " ").trim();
    if (!clean) return;
    state.localPlaybackOwner = true;
    state.activeSelectionText = clean;
    clearActiveReadingBlock();
    startPolling();

    var lang = detectTextLang(clean);
    invokeSw("playBlocks", [
      [{ id: "selection", text: clean }],
      0,
      { mode: "selection", lang: lang }
    ])
      .then(function () {
        pollPlaybackOnce();
      })
      .catch(function (err) {
        showToast("划词朗读失败：" + (err && err.message ? err.message : "请重试"));
      });
  }

  function copyTextToClipboard(text) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      return navigator.clipboard.writeText(text).then(
        function () {
          return true;
        },
        function () {
          return fallbackCopyText(text);
        }
      );
    }
    return Promise.resolve(fallbackCopyText(text));
  }

  function fallbackCopyText(text) {
    try {
      var ta = document.createElement("textarea");
      ta.value = text;
      ta.style.position = "fixed";
      ta.style.opacity = "0";
      ta.style.left = "-9999px";
      document.body.appendChild(ta);
      ta.select();
      var ok = document.execCommand("copy");
      document.body.removeChild(ta);
      return !!ok;
    } catch (_) {
      return false;
    }
  }

  /* =========================================================================
   * Unobtrusive Bottom Inline Mini Player Dock
   * ========================================================================= */
  function hideMiniPlayer() {
    if (!ui.miniPlayer) return;
    ui.miniPlayer.classList.remove("ra-visible");
    setTimeout(function () {
      if (state.playback.state === "STOPPED" && ui.miniPlayer) {
        ui.miniPlayer.classList.add("ra-hidden");
      }
    }, 230);
  }

  function ensureMiniPlayerSkeleton() {
    if (ui.miniRefs || !ui.miniPlayer) return;
    ui.miniPlayer.innerHTML =
      '<div class="ra-mini-progress-track" data-mp-ref="track"><div class="ra-mini-progress-fill" data-mp-ref="fill"></div></div>' +
      '<div class="ra-mini-inner">' +
      '  <div class="ra-mini-status" data-mp-ref="status"></div>' +
      '  <div class="ra-mini-info">' +
      '    <div class="ra-mini-snippet" data-mp-ref="snippet"></div>' +
      '    <div class="ra-mini-meta">' +
      '      <span class="ra-mini-voice" data-mp-ref="voice"></span>' +
      '      <span class="ra-mini-counter" data-mp-ref="counter"></span>' +
      '      <button type="button" class="ra-mini-stale ra-hidden" data-mp-act="refresh" data-mp-ref="stale">页面已更新 · 重抓</button>' +
      "    </div>" +
      "  </div>" +
      '  <div class="ra-mini-controls">' +
      '    <button type="button" class="ra-mc-btn" data-mp-act="rewind" title="上一句 / 上一段">' +
      ICONS.rewind +
      "    </button>" +
      '    <button type="button" class="ra-mc-btn ra-mc-play" data-mp-act="toggle" data-mp-ref="playBtn" title="暂停">' +
      ICONS.pause +
      "    </button>" +
      '    <button type="button" class="ra-mc-btn" data-mp-act="stop" title="停止朗读">' +
      ICONS.stop +
      "    </button>" +
      '    <button type="button" class="ra-mc-btn" data-mp-act="forward" title="下一句 / 下一段">' +
      ICONS.forward +
      "    </button>" +
      '    <button type="button" class="ra-mc-rate" data-mp-act="rate" data-mp-ref="rateBtn" title="切换语速">1.0×</button>' +
      '    <button type="button" class="ra-mc-btn" data-mp-act="locate" data-mp-ref="locateBtn" title="定位到当前朗读段落">' +
      ICONS.locate +
      "    </button>" +
      "  </div>" +
      "</div>";

    ui.miniRefs = {
      track: ui.miniPlayer.querySelector("[data-mp-ref='track']"),
      fill: ui.miniPlayer.querySelector("[data-mp-ref='fill']"),
      status: ui.miniPlayer.querySelector("[data-mp-ref='status']"),
      snippet: ui.miniPlayer.querySelector("[data-mp-ref='snippet']"),
      voice: ui.miniPlayer.querySelector("[data-mp-ref='voice']"),
      counter: ui.miniPlayer.querySelector("[data-mp-ref='counter']"),
      stale: ui.miniPlayer.querySelector("[data-mp-ref='stale']"),
      playBtn: ui.miniPlayer.querySelector("[data-mp-ref='playBtn']"),
      rateBtn: ui.miniPlayer.querySelector("[data-mp-ref='rateBtn']"),
      locateBtn: ui.miniPlayer.querySelector("[data-mp-ref='locateBtn']"),
      lastStatusKey: "",
      lastPlayIconKey: ""
    };

    bindMiniPlayerEvents();
  }

  function renderMiniPlayer() {
    if (!ui.miniPlayer) return;
    ensureMiniPlayerSkeleton();
    var refs = ui.miniRefs;
    if (!refs) return;

    var pState = state.playback.state;
    var meta = state.playback.meta || {};
    var speechInfo = state.playback.speechInfo || {};

    // Playback controls show status only; webpage text stays on the webpage.
    var snippet = pState === "LOADING" ? "正在准备语音" : pState === "PAUSED" ? "已暂停" : "正在朗读";

    // Progress & counter
    var counterText = "";
    var progressPct = 0;
    if (meta.mode === "selection") {
      counterText = "划词朗读";
      progressPct = pState === "PLAYING" ? 100 : 30;
    } else if (meta.mode === "single") {
      counterText = "单句朗读";
      if (Array.isArray(speechInfo.texts) && speechInfo.texts.length > 0 && speechInfo.position) {
        progressPct = Math.round(((speechInfo.position.index + 1) / speechInfo.texts.length) * 100);
      }
    } else if (typeof meta.totalBlocks === "number" && meta.totalBlocks > 0) {
      var curIdx = typeof meta.blockIndex === "number" ? meta.blockIndex + 1 : 1;
      counterText = curIdx + " / " + meta.totalBlocks;
      progressPct = clamp(Math.round((curIdx / meta.totalBlocks) * 100), 2, 100);
    } else if (
      Array.isArray(speechInfo.texts) &&
      speechInfo.texts.length > 0 &&
      speechInfo.position
    ) {
      var sIdx = (speechInfo.position.index || 0) + 1;
      counterText = sIdx + " / " + speechInfo.texts.length;
      progressPct = clamp(Math.round((sIdx / speechInfo.texts.length) * 100), 2, 100);
    }

    var voiceRaw = speechInfo.voiceName || state.voiceName || "默认语音";
    var voiceLabel = formatVoiceBadge(voiceRaw);
    var canLocate = !!(
      state.activeReadingBlockId && state.blockMap.has(state.activeReadingBlockId)
    );
    var showProgress = state.settings.showPageReadingProgress !== false;

    // Patch DOM refs in-place (zero DOM recreation -> zero dropped clicks!)
    refs.track.classList.toggle("ra-hidden", !showProgress);
    refs.fill.style.width = progressPct + "%";

    if (refs.lastStatusKey !== pState) {
      refs.lastStatusKey = pState;
      refs.status.innerHTML =
        pState === "LOADING"
          ? '<span class="ra-spin-ring"></span>'
          : pState === "PAUSED"
          ? '<span class="ra-wave-bars ra-paused"><i></i><i></i><i></i></span>'
          : '<span class="ra-wave-bars"><i></i><i></i><i></i></span>';
    }

    if (refs.snippet.textContent !== snippet) {
      refs.snippet.textContent = snippet;
      refs.snippet.setAttribute("title", snippet);
    }
    if (refs.voice.textContent !== voiceLabel) {
      refs.voice.textContent = voiceLabel;
      refs.voice.setAttribute("title", voiceRaw);
    }
    if (refs.counter.textContent !== counterText) {
      refs.counter.textContent = counterText;
      refs.counter.classList.toggle("ra-hidden", !counterText);
    }
    refs.stale.classList.toggle("ra-hidden", !meta.isContentStale);

    var playIconKey = pState === "PLAYING" ? "pause" : "play";
    if (refs.lastPlayIconKey !== playIconKey) {
      refs.lastPlayIconKey = playIconKey;
      refs.playBtn.innerHTML = playIconKey === "pause" ? ICONS.pause : ICONS.play;
      refs.playBtn.setAttribute("title", playIconKey === "pause" ? "暂停" : "继续");
    }

    var rateText = formatRate(state.rate);
    if (refs.rateBtn.textContent !== rateText) {
      refs.rateBtn.textContent = rateText;
    }
    refs.locateBtn.disabled = !canLocate;

    if (ui.miniPlayer.classList.contains("ra-hidden")) {
      ui.miniPlayer.classList.remove("ra-hidden");
      requestAnimationFrame(function () {
        if (state.playback.state !== "STOPPED" && ui.miniPlayer) {
          ui.miniPlayer.classList.add("ra-visible");
        }
      });
    } else if (!ui.miniPlayer.classList.contains("ra-visible")) {
      ui.miniPlayer.classList.add("ra-visible");
    }
  }

  function bindMiniPlayerEvents() {
    if (!ui.miniPlayer) return;
    var wire = function (act, fn) {
      var btn = ui.miniPlayer.querySelector("[data-mp-act='" + act + "']");
      if (btn) btn.addEventListener("click", fn);
    };

    wire("rewind", function () {
      invokeSw("rewind").then(pollPlaybackOnce).catch(function () {});
    });
    wire("forward", function () {
      invokeSw("forward").then(pollPlaybackOnce).catch(function () {});
    });
    wire("toggle", function () {
      var method = state.playback.state === "PLAYING" ? "pause" : state.playback.state === "PAUSED" ? "resume" : "stop";
      invokeSw(method).then(pollPlaybackOnce).catch(function () {});
    });
    wire("stop", function () {
      invokeSw("stop").then(pollPlaybackOnce).catch(function () {});
    });
    wire("rate", function () {
      cycleSpeedRate();
    });
    wire("locate", function () {
      locateActiveParagraph();
    });
    wire("refresh", function () {
      forceRefreshCurrentPage();
    });
  }

  /* =========================================================================
   * Keyboard Shortcuts & Global Event Listeners
   * ========================================================================= */
  function toggleParagraphButtons() {
    var rules = cloneObj(state.settings.siteRules || {});
    var siteRule = rules[HOSTNAME] || {};

    // If floating ball was hidden or site was paused, Alt+R conveniently restores them too
    var restored = false;
    if (siteRule.disabled) {
      siteRule.disabled = false;
      rules[HOSTNAME] = siteRule;
      state.settings.siteRules = rules;
      restored = true;
    }
    if (state.settings.floatingBallEnabled === false) {
      state.settings.floatingBallEnabled = true;
      updateFabVisibilityAndPosition();
      restored = true;
    }

    var curMode = state.settings.paragraphButtonMode || "hover";
    var nextMode;
    if (curMode === "off" || state.settings.enabled === false) {
      nextMode =
        state.lastActiveParagraphMode && state.lastActiveParagraphMode !== "off"
          ? state.lastActiveParagraphMode
          : "hover";
      state.settings.enabled = true;
    } else if (!restored) {
      state.lastActiveParagraphMode = curMode;
      nextMode = "off";
    } else {
      nextMode = curMode;
    }

    state.settings.paragraphButtonMode = nextMode;
    persistImmersiveSettings({
      enabled: state.settings.enabled,
      paragraphButtonMode: nextMode,
      floatingBallEnabled: state.settings.floatingBallEnabled,
      siteRules: state.settings.siteRules
    });
    scanAndDecorate(false);
    if (state.panelOpen) renderPanel();

    showToast(
      nextMode === "off"
        ? "段落朗读图标：已关闭（按 Alt+R 随时开启）"
        : "段落朗读图标：已开启（" + (nextMode === "always" ? "常驻" : "悬停") + "）"
    );
  }

  function findFirstVisibleBlockId() {
    for (var i = 0; i < state.orderedBlocks.length; i++) {
      var b = state.orderedBlocks[i];
      if (!b.el || !b.el.isConnected) continue;
      var rect = b.el.getBoundingClientRect();
      if (rect.bottom > 40 && rect.top < window.innerHeight - 40) {
        return b.id;
      }
    }
    return state.orderedBlocks.length > 0 ? state.orderedBlocks[0].id : null;
  }

  function matchesShortcut(e, combo) {
    if (!combo || typeof combo !== "string") return false;
    var parts = combo.split("+").map(function (p) {
      return p.trim().toLowerCase();
    });
    var needAlt = parts.indexOf("alt") !== -1;
    var needCtrl = parts.indexOf("ctrl") !== -1 || parts.indexOf("control") !== -1;
    var needShift = parts.indexOf("shift") !== -1;
    var needMeta = parts.indexOf("meta") !== -1 || parts.indexOf("cmd") !== -1;
    var keyPart = parts[parts.length - 1];

    if (!!e.altKey !== needAlt) return false;
    if (!!e.ctrlKey !== needCtrl) return false;
    if (!!e.shiftKey !== needShift) return false;
    if (!!e.metaKey !== needMeta) return false;

    if (keyPart === "space") return e.code === "Space" || e.key === " ";
    return (
      (e.key && e.key.toLowerCase() === keyPart) ||
      (e.code && e.code.toLowerCase() === "key" + keyPart)
    );
  }

  function setupGlobalListeners() {
    // Track hovered sentence for its explicit shortcut
    listen(document,
      "mouseover",
      function (e) {
        if (!e.target || !e.target.closest) return;
        var blk = e.target.closest("[data-ra-block-id]");
        if (blk) {
          state.lastHoveredBlockId = blk.getAttribute("data-ra-block-id");
        }
      },
      { passive: true }
    );

    // Capture events before sites stop propagation. selectionchange also covers
    // keyboard, touch and programmatic selections without requiring mouseup.
    listen(document, "pointerdown", function (e) {
      if (!rememberSelectionRoots(e)) return;
      state.selectionPointerDown = true;
      hideSelectionPopover(true);
    }, true);
    listen(document, "pointerup", function (e) {
      state.selectionPointerDown = false;
      if (rememberSelectionRoots(e)) scheduleSelectionTrigger();
    }, true);
    listen(document, "pointercancel", function () {
      state.selectionPointerDown = false;
      scheduleSelectionTrigger();
    }, true);
    listen(window, "blur", function () { state.selectionPointerDown = false; });
    listen(document, "mouseup", function (e) {
      state.selectionPointerDown = false;
      if (rememberSelectionRoots(e)) scheduleSelectionTrigger();
    }, true);

    listen(document, "keyup", function (e) {
      if (e.shiftKey || e.key === "ArrowLeft" || e.key === "ArrowRight" || e.key === "ArrowUp" || e.key === "ArrowDown") {
        rememberSelectionRoots(e);
        scheduleSelectionTrigger();
      }
    }, true);

    listen(document, "selectionchange", function () {
      scheduleSelectionTrigger();
    });

    // Close panel / popovers on outside click
    listen(document, "mousedown", function (e) {
      if (isOwnUiNode(e.target)) return;
      if (state.panelOpen) closePanel();
      if (state.hoverPopoverBlockId) closeHoverPopover(true);
    });

    // Reposition popovers cleanly on scroll / resize
    listen(window,
      "scroll",
      function () {
        scheduleRescan(140);
        if (state.hoverPopoverBlockId) closeHoverPopover(true);
        if (state.selectionState.visible) {
          var info = getSelectionInfo();
          if (info && info.rect) {
            state.selectionState.rect = info.rect;
            positionSelectionPopover(info.rect);
          } else {
            hideSelectionPopover(true);
          }
        }
      },
      { passive: true, capture: true }
    );

    listen(window,
      "resize",
      function () {
        scheduleRescan(100);
        if (state.panelOpen) positionPanel();
        if (state.selectionState.visible) hideSelectionPopover(true);
      },
      { passive: true }
    );

    // Keyboard shortcuts
    listen(document, "keydown", function (e) {
      if (e.key === "Escape") {
        if (state.panelOpen) closePanel();
        if (state.hoverPopoverBlockId) closeHoverPopover(true);
        if (state.selectionState.visible) hideSelectionPopover(true);
        return;
      }

      if (e.repeat || e.isComposing) return;
      var sc = state.settings.shortcuts || DEFAULT_IMMERSIVE_SETTINGS.shortcuts;
      var keyTarget = e.composedPath ? e.composedPath()[0] : e.target;
      if (isEditableElement(keyTarget) && !(matchesShortcut(e, sc.readSelection || "Alt+S") && getSelectionInfo())) return;
      if (matchesShortcut(e, sc.toggleParagraphButtons || "Alt+R")) {
        e.preventDefault();
        toggleParagraphButtons();
      } else if (matchesShortcut(e, sc.readSelection || "Alt+S")) {
        e.preventDefault();
        if (
          state.playback.state !== "STOPPED" &&
          state.playback.meta &&
          state.playback.meta.mode === "selection"
        ) {
          invokeSw("stop").then(pollPlaybackOnce).catch(function () {});
        } else {
          var info = getSelectionInfo();
          if (info && info.text) {
            readSelectedText(info.text);
          } else {
            showToast("请先划选要朗读的文字");
          }
        }
      } else if (matchesShortcut(e, sc.readHoverContinuous || "Alt+C")) {
        e.preventDefault();
        var targetId =
          state.lastHoveredBlockId && state.blockMap.has(state.lastHoveredBlockId)
            ? state.lastHoveredBlockId
            : findFirstVisibleBlockId();
        if (targetId) {
          startContinuousFromBlock(targetId);
        } else {
          showToast("当前页面未检测到可朗读段落");
        }
      } else if (matchesShortcut(e, sc.togglePlayPause || "Alt+Space")) {
        e.preventDefault();
        if (state.playback.state === "PLAYING") {
          invokeSw("pause").then(pollPlaybackOnce).catch(function () {});
        } else if (state.playback.state === "PAUSED") {
          invokeSw("resume").then(pollPlaybackOnce).catch(function () {});
        } else {
          openPanel();
        }
      }
    }, true);

    // OS theme live sync
    if (mediaDarkQuery) {
      var onMediaChange = function () {
        if (state.themeMode === "system") applyTheme();
      };
      if (mediaDarkQuery.addEventListener) {
        listen(mediaDarkQuery, "change", onMediaChange);
      } else if (mediaDarkQuery.addListener) {
        mediaDarkQuery.addListener(onMediaChange);
      }
    }

    // Wake up playback sync when returning to a visible tab
    listen(document, "visibilitychange", function () {
      if (document.visibilityState === "visible") {
        pollPlaybackOnce();
      }
    });
  }

  /* =========================================================================
   * SPA Live Sync: MutationObserver + History API Hooks
   * ========================================================================= */
  function scheduleRescan(delayMs) {
    if (state.mutationTimer) return;
    state.mutationTimer = setTimeout(function () {
      state.mutationTimer = null;
      if (location.href !== state.lastKnownUrl) {
        state.lastKnownUrl = location.href;
        closeHoverPopover(true);
        hideSelectionPopover(true);
      }
      scanAndDecorate(false);
      if (state.panelOpen) { renderPanel(); positionPanel(); }
    }, delayMs == null ? 350 : delayMs);
  }

  function markPageMutations(mutations) {
    var meaningful = mutations.filter(function (m) {
      if (isOwnUiNode(m.target) || isEditableElement(m.target)) return false;
      if (m.type !== "childList") return true;
      return Array.from(m.removedNodes).some(function (node) { return node.nodeType === 1 && node.tagName === "RA-BLOCK-TRIGGER"; }) || Array.from(m.addedNodes).concat(Array.from(m.removedNodes)).some(function (node) { return !isOwnUiNode(node); });
    });
    if (!meaningful.length) return false;
    if (meaningful.some(function (m) { return m.type !== "attributes" || m.attributeName === "hidden" || m.attributeName === "aria-hidden"; })) contentRevision++;
    sentenceGroups.forEach(function (group) {
      if (meaningful.some(function (m) { return m.type !== "attributes" && (m.target === group.el || group.el.contains(m.target)); })) dirtyTextGroups.add(group);
    });
    return true;
  }

  function setupSpaObserver() {
    if (!document.body || typeof MutationObserver === "undefined") return;

    observer = new MutationObserver(function (mutations) {
      if (markPageMutations(mutations)) scheduleRescan(120);
    });

    observer.observe(document.body, {
      childList: true,
      subtree: true,
      characterData: true,
      attributes: true,
      attributeFilter: ['hidden', 'aria-hidden', 'class', 'style']
    });

    var routeTimer = setInterval(function () {
      if (disposed) return;
      if (!isContextValid()) { dispose(); return; }
      if (location.href !== state.lastKnownUrl) scheduleRescan(50);
    }, 1000);
    cleanups.push(function () { clearInterval(routeTimer); });

    listen(window, "popstate", function () {
      scheduleRescan(220);
    });
    listen(window, "hashchange", function () {
      scheduleRescan(220);
    });
  }

  /* =========================================================================
   * Storage Live Sync & Inbound Message Listener
   * ========================================================================= */
  function setupStorageAndMessaging() {
    if (!isContextValid()) return;

    // Live storage updates without page reload
    if (extApi.storage && extApi.storage.onChanged) {
      listenExtension(extApi.storage.onChanged, function (changes, area) {
        if (area && area !== "local") return;
        var needRescan = false;
        var needTheme = false;
        var needFab = false;
        var needPanel = false;

        if (changes.immersiveSettings) {
          state.settings = mergeImmersiveSettings(changes.immersiveSettings.newValue);
          if (state.settings.paragraphButtonMode !== "off") {
            state.lastActiveParagraphMode = state.settings.paragraphButtonMode;
          }
          needRescan = true;
          needFab = true;
          needPanel = true;
        }
        if (changes.themeMode) {
          state.themeMode = changes.themeMode.newValue || "system";
          needTheme = true;
        }
        if (changes.darkMode) {
          state.darkMode = changes.darkMode.newValue;
          needTheme = true;
        }
        if (changes.extractionMode) {
          state.extractionMode = changes.extractionMode.newValue || "smart";
          needRescan = true;
          needPanel = true;
        }
        if (changes.skipCodeBlocks) {
          state.skipCodeBlocks = changes.skipCodeBlocks.newValue !== false;
          needRescan = true;
        }
        if (changes.includeNavigation) {
          state.includeNavigation = !!changes.includeNavigation.newValue;
          needRescan = true;
        }
        if (changes.customExcludeSelectors) {
          state.customExcludeSelectors = changes.customExcludeSelectors.newValue || "";
          needRescan = true;
        }
        if (changes.customIncludeSelectors) {
          state.customIncludeSelectors = changes.customIncludeSelectors.newValue || "";
          needRescan = true;
        }
        if (changes.voiceName) {
          state.voiceName = changes.voiceName.newValue || "";
          needPanel = true;
        }
        if (changes.rate && typeof changes.rate.newValue === "number") {
          state.rate = changes.rate.newValue;
          needPanel = true;
        }
        if (changes.volume) {
          state.volume = typeof changes.volume.newValue === "number" ? clamp(changes.volume.newValue, 0, 1) : 1;
          needPanel = true;
        }
        if (changes.customTtsProfiles) {
          state.voicesLoaded = false;
          if (state.panelOpen) loadVoicesList();
        }
        if (changes.playingTabId && document.visibilityState === "visible") {
          pollPlaybackOnce();
        }

        if (needTheme) applyTheme();
        if (needFab) updateFabVisibilityAndPosition();
        if (needRescan && surfaceReady) scanAndDecorate(false);
        if (needPanel && state.panelOpen) renderPanel();
      });
    }

    // Inbound messages addressed exclusively to `immersiveReader`
    if (extApi.runtime && extApi.runtime.onMessage) {
      listenExtension(extApi.runtime.onMessage, function (request, sender, sendResponse) {
        if (!request || request.dest !== "immersiveReader") return undefined;

        var method = request.method;
        try {
          if (method === "getContentSignature") {
            // Return live content even when a SPA mutation is still debouncing.
            scanAndDecorate(false);
            sendResponse({
              signature: state.currentSignature,
              url: location.href,
              title: document.title || "",
              charCount: state.totalCharCount,
              blockCount: state.orderedBlocks.length
            });
            return true;
          }
          if (method === "rescan") {
            var res = scanAndDecorate(true);
            sendResponse(res);
            return true;
          }
          if (method === "toggleParagraphButtons") {
            toggleParagraphButtons();
            sendResponse({ ok: true });
            return true;
          }
          if (method === "readPage") {
            startContinuousFromBlock(null);
            sendResponse({ok:true});
            return true;
          }
          if (method === "openSettings") {
            openPanel();
            sendResponse({ok: true});
            return true;
          }
          if (method === "ping") {
            sendResponse({ ok: true, ready: initialized, version: "2.3.0", active: getEffectiveConfig().active, blockCount: state.orderedBlocks.length });
            return true;
          }
          sendResponse({ error: { message: "Unknown immersiveReader method: " + method } });
          return true;
        } catch (err) {
          sendResponse({
            error: { message: err && err.message ? err.message : String(err) }
          });
          return true;
        }
      });
    }
  }

  /* =========================================================================
   * Bootstrap
   * ========================================================================= */
  async function waitForPageSurface() {
    // A site may keep loading resources indefinitely or render static HTML inside
    // a hydrated wrapper. Neither may leave the extension in a permanent wait.
    var deadline = Date.now() + 7000;
    while (!disposed && isContextValid() && Date.now() < deadline) {
      var readiness;
      try {
        readiness = await invokeSw("getPageReadiness");
      } catch (err) {
        if (/Bad method|Unknown.*method|not.*function/i.test(err.message || "")) break;
        if (!isContextValid()) return false;
      }
      if (readiness && readiness.ready) break;
      await new Promise(function (resolve) { setTimeout(resolve, 150); });
    }
    if (disposed || !isContextValid()) return false;
    await new Promise(function (resolve) {
      var timer = setTimeout(resolve, 200);
      requestAnimationFrame(function () { requestAnimationFrame(function () { clearTimeout(timer); resolve(); }); });
    });
    return !disposed && isContextValid();
  }

  function init() {
    storageGet([
      "immersiveSettings",
      "themeMode",
      "darkMode",
      "extractionMode",
      "skipCodeBlocks",
      "includeNavigation",
      "customExcludeSelectors",
      "customIncludeSelectors",
      "voiceName",
      "rate",
      "volume",
      "spaAutoRefresh"
    ]).then(async function (items) {
      if (disposed) return;
      state.settings = mergeImmersiveSettings(items.immersiveSettings);
      if (state.settings.paragraphButtonMode && state.settings.paragraphButtonMode !== "off") {
        state.lastActiveParagraphMode = state.settings.paragraphButtonMode;
      }
      state.themeMode = items.themeMode || "system";
      state.darkMode = items.darkMode;
      state.extractionMode = items.extractionMode || "smart";
      state.skipCodeBlocks =
        typeof items.skipCodeBlocks === "boolean"
          ? items.skipCodeBlocks
          : state.settings.skipCodeBlocks !== false;
      state.includeNavigation =
        typeof items.includeNavigation === "boolean"
          ? items.includeNavigation
          : state.extractionMode === "full";
      state.customExcludeSelectors = items.customExcludeSelectors || "";
      state.customIncludeSelectors = items.customIncludeSelectors || "";
      state.voiceName = items.voiceName || "";
      state.rate = typeof items.rate === "number" && items.rate > 0 ? items.rate : 1.0;
      state.volume = typeof items.volume === "number" ? clamp(items.volume, 0, 1) : 1.0;
      state.spaAutoRefresh = items.spaAutoRefresh || "auto-reset";

      setupStorageAndMessaging();
      if (!await waitForPageSurface()) return;
      surfaceReady = true;
      applyTheme();
      ensurePageStyle();
      ensureOverlayHost();
      setupGlobalListeners();
      scanAndDecorate(false);
      setupSpaObserver();
      initialized = true;

      // Single lightweight initial check in case playback is already active on this tab
      pollPlaybackOnce();
    });
  }

  if (document.readyState === "loading") {
    listen(document, "DOMContentLoaded", init, { once: true });
  } else {
    init();
  }
})();
