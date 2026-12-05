
var readAloudDoc = new function() {
  var self = this;

  // Preserved as a mutable string for site-specific overrides like acrobatiq.js
  this.ignoreTags = "read-aloud-reader, read-aloud-immersive-root, ra-immersive-host, ra-block-trigger, .ra-block-trigger, [data-ra-ui], [data-ra-ignore], select, textarea, button, label, audio, video, dialog, embed, menu, nav, noframes, noscript, object, script, style, svg, aside, footer, #footer, .no-read-aloud, [aria-hidden=true]";

  var CJK_RE = /[\u4e00-\u9fff\u3400-\u4dbf\u3040-\u30ff\uac00-\ud7af\uf900-\ufaff]/g;
  var READABLE_CHAR_RE = /[\u4e00-\u9fff\u3400-\u4dbf\u3040-\u30ff\uac00-\ud7afA-Za-z\u00C0-\u024F\u0370-\u03FF\u0400-\u04FF\u0590-\u05FF\u0600-\u06FF\u0900-\u097F\u0E00-\u0E7F]/;

  var ALWAYS_SKIP_TAGS = new Set([
    "SCRIPT", "STYLE", "NOSCRIPT", "NOFRAMES", "TEMPLATE",
    "SVG", "CANVAS", "AUDIO", "VIDEO", "OBJECT", "EMBED",
    "SELECT", "TEXTAREA", "INPUT", "OPTION", "OPTGROUP",
    "READ-ALOUD-READER", "READ-ALOUD-IMMERSIVE-ROOT", "RA-IMMERSIVE-HOST", "RA-BLOCK-TRIGGER"
  ]);

  var INLINE_TAGS = new Set([
    "SPAN", "A", "STRONG", "B", "EM", "I", "U", "S", "DEL", "INS",
    "MARK", "SMALL", "SUB", "SUP", "CODE", "KBD", "SAMP", "VAR",
    "ABBR", "CITE", "Q", "TIME", "DATA", "DFN", "BDI", "BDO",
    "RUBY", "RT", "RP", "WBR", "BR", "FONT", "LABEL", "BIG", "TT"
  ]);

  var BLOCK_DISPLAY_RE = /^(block|flex|grid|table|table-row|table-cell|list-item|flow-root)$/;

  this.getCurrentIndex = function() {
    return 0;
  };

  this.getTexts = async function(index) {
    if (index == 0) {
      const math = await getMath();
      try {
        if (math) math.show();
        return await parse();
      }
      finally {
        if (math) math.hide();
      }
    }
    else return null;
  };

  this.getSelectedText = async function() {
    const math = await getMath();
    try {
      if (math) math.show();
      return window.getSelection().toString().trim();
    }
    finally {
      if (math) math.hide();
    }
  };

  async function loadExtractionConfig() {
    let settings = {};
    try {
      settings = await getSettings([
        "extractionMode",
        "skipCodeBlocks",
        "includeNavigation",
        "customIncludeSelectors",
        "customExcludeSelectors"
      ]);
    } catch (err) {
      console.warn("ReadAloud: failed to load extraction settings, using defaults", err);
    }

    const mode = ["smart", "full", "main"].includes(settings.extractionMode)
      ? settings.extractionMode
      : ((typeof defaults !== "undefined" && defaults.extractionMode) || "smart");
    const skipCodeBlocks = settings.skipCodeBlocks !== undefined
      ? !!settings.skipCodeBlocks
      : ((typeof defaults !== "undefined" && defaults.skipCodeBlocks !== undefined) ? !!defaults.skipCodeBlocks : true);
    const includeNavigation = mode === "full" ? true : !!settings.includeNavigation;
    const includeButtons = mode === "full";
    const ignoreButtonsByDefault = /\bbutton\b/i.test(self.ignoreTags || "");

    return {
      mode: mode,
      skipCodeBlocks: skipCodeBlocks,
      includeNavigation: includeNavigation,
      includeButtons: includeButtons,
      ignoreButtonsByDefault: ignoreButtonsByDefault,
      customIncludeSelectors: parseValidSelectors(settings.customIncludeSelectors),
      customExcludeSelectors: parseValidSelectors(settings.customExcludeSelectors),
      minBlockWeight: mode === "full" ? 3 : 4,
      minContainerWeight: mode === "full" ? 4 : 5,
    };
  }

  function parseValidSelectors(raw) {
    if (!raw || typeof raw !== "string") return [];
    const parts = raw.split(/[\r\n,]+/).map(s => s.trim()).filter(Boolean);
    const valid = [];
    for (let i = 0; i < parts.length; i++) {
      try {
        document.querySelector(parts[i]);
        valid.push(parts[i]);
      } catch (_) {
        console.warn("ReadAloud: ignoring invalid CSS selector:", parts[i]);
      }
    }
    return valid;
  }

  function weightedTextLength(text) {
    if (!text) return 0;
    const trimmed = text.trim();
    if (!trimmed) return 0;
    const cjkMatches = trimmed.match(CJK_RE);
    const cjkCount = cjkMatches ? cjkMatches.length : 0;
    const nonCjkCount = trimmed.length - cjkCount;
    return cjkCount * 2.5 + nonCjkCount;
  }

  function hasReadableText(text) {
    return !!text && READABLE_CHAR_RE.test(text);
  }

  function isMeaningfulInteractiveText(text) {
    if (!text) return false;
    const trimmed = text.replace(/\s+/g, " ").trim();
    if (!trimmed || !hasReadableText(trimmed)) return false;
    const cjkMatches = trimmed.match(CJK_RE);
    const cjkCount = cjkMatches ? cjkMatches.length : 0;
    if (cjkCount >= 2) return true;
    const latinWords = trimmed.replace(/[^A-Za-z0-9\u00C0-\u024F\u0400-\u04FF]/g, "");
    return latinWords.length >= 5;
  }

  function isReadAloudUi(el) {
    if (!el || el.nodeType !== 1) return false;
    const tag = el.tagName;
    if (tag === "READ-ALOUD-READER" || tag === "READ-ALOUD-IMMERSIVE-ROOT" || tag === "RA-IMMERSIVE-HOST" || tag === "RA-BLOCK-TRIGGER") return true;
    if (el.hasAttribute("data-ra-ui") || el.hasAttribute("data-ra-ignore")) return true;
    if (el.classList && (el.classList.contains("ra-block-trigger") || el.classList.contains("no-read-aloud"))) return true;
    return false;
  }

  function isElementVisible(el) {
    if (!el || el.nodeType !== 1) return false;
    if (el.hidden) return false;
    if (el.getAttribute("aria-hidden") === "true") return false;
    let style;
    try {
      style = window.getComputedStyle(el);
    } catch (_) {
      return true;
    }
    if (!style) return true;
    if (style.display === "none" || style.visibility === "hidden" || style.visibility === "collapse") return false;
    if (parseFloat(style.opacity) === 0) return false;
    if (style.display === "contents") return true;

    // Exclude sr-only / visually hidden clipped nodes
    if (style.position === "absolute") {
      const w = parseFloat(style.width);
      const h = parseFloat(style.height);
      if ((w <= 1 && h <= 1) && (style.overflow === "hidden" || style.clip === "rect(0px, 0px, 0px, 0px)" || style.clipPath === "inset(50%)")) {
        return false;
      }
    }

    const rect = el.getBoundingClientRect();
    if (rect.width === 0 && rect.height === 0) {
      if (style.overflow === "hidden") return false;
      if (el.offsetParent === null && style.position !== "fixed" && style.position !== "sticky" && el.tagName !== "BODY" && el.tagName !== "HTML") {
        return false;
      }
    }
    return true;
  }

  function isCodeBlockElement(el, skipCodeBlocks) {
    if (!skipCodeBlocks || !el || el.nodeType !== 1) return false;
    const tag = el.tagName;
    if (tag === "PRE") return true;
    if (tag === "CODE") {
      if (el.parentElement && el.parentElement.tagName === "PRE") return true;
      try {
        const style = window.getComputedStyle(el);
        if (style && BLOCK_DISPLAY_RE.test(style.display)) return true;
      } catch (_) {}
      const raw = el.textContent || "";
      if (raw.includes("\n") && raw.trim().length > 40) return true;
      return false;
    }
    if (el.matches) {
      try {
        if (el.matches(".CodeMirror, .monaco-editor, .hljs, .prism-code, .shiki, [class*='code-block']")) {
          return true;
        }
      } catch (_) {}
    }
    return false;
  }

  function matchesCustomExclude(el, cfg) {
    if (!cfg.customExcludeSelectors.length || !el.matches) return false;
    for (let i = 0; i < cfg.customExcludeSelectors.length; i++) {
      try {
        if (el.matches(cfg.customExcludeSelectors[i])) return true;
      } catch (_) {}
    }
    return false;
  }

  function shouldIgnoreElement(el, cfg, inNavContext, isExplicitRoot) {
    if (!el || el.nodeType !== 1) return true;
    if (ALWAYS_SKIP_TAGS.has(el.tagName)) return true;
    if (isReadAloudUi(el)) return true;
    if (el.getAttribute("aria-hidden") === "true") return true;
    if (el.tagName === "DIALOG" && !el.hasAttribute("open")) return true;
    if (isCodeBlockElement(el, cfg.skipCodeBlocks)) return true;
    if (matchesCustomExclude(el, cfg)) return true;

    const tag = el.tagName;
    const role = el.getAttribute("role");

    if (!cfg.includeNavigation && !isExplicitRoot) {
      if (tag === "NAV" || tag === "ASIDE" || tag === "FOOTER" || el.id === "footer") return true;
      if (role === "navigation" || role === "contentinfo") return true;
    }

    if (tag === "BUTTON" || role === "button") {
      const allowButton = cfg.includeButtons
        || (cfg.includeNavigation && inNavContext)
        || !cfg.ignoreButtonsByDefault
        || isExplicitRoot;
      if (!allowButton) return true;
    }

    // In smart/main modes, skip fixed floating banners/widgets outside main content
    if (cfg.mode !== "full" && !isExplicitRoot && tag !== "BODY" && tag !== "DIALOG") {
      try {
        const style = window.getComputedStyle(el);
        if (style && style.position === "fixed") {
          const insideMain = el.closest && el.closest("main, article, [role='main']");
          const insideNavAllowed = cfg.includeNavigation && el.closest && el.closest("nav, aside, [role='navigation']");
          if (!insideMain && !insideNavAllowed) return true;
        }
      } catch (_) {}
    }

    return false;
  }

  function isInlineNode(el) {
    if (!el || el.nodeType !== 1) return false;
    if (!INLINE_TAGS.has(el.tagName)) return false;
    try {
      const style = window.getComputedStyle(el);
      if (style && BLOCK_DISPLAY_RE.test(style.display)) return false;
    } catch (_) {}
    return true;
  }

  function hasVisibleBlockChildren(el, cfg, inNavContext) {
    const children = el.children;
    for (let i = 0; i < children.length; i++) {
      const child = children[i];
      if (shouldIgnoreElement(child, cfg, inNavContext, false)) continue;
      if (!isElementVisible(child)) continue;
      if (!isInlineNode(child)) return true;
      // An inline wrapper that itself wraps block elements (unusual HTML / Tailwind)
      if (child.children.length && hasVisibleBlockChildren(child, cfg, inNavContext)) return true;
    }
    return false;
  }

  function extractCleanText(root, cfg, inNavContext) {
    const parts = [];

    function visit(node) {
      if (!node) return;
      if (node.nodeType === 3) {
        if (node.nodeValue) parts.push(node.nodeValue);
        return;
      }
      if (node.nodeType !== 1) return;

      const tag = node.tagName;
      if (tag === "BR") {
        parts.push("\n");
        return;
      }
      // Skip furigana/ruby phonetic annotations
      if (tag === "RT" || tag === "RP") return;
      // Skip numeric reference superscripts like [1], (2)
      if (tag === "SUP") {
        const supText = (node.textContent || "").trim();
        if (/^[\[\(]?\d+[,\-\d]*[\]\)]?$/.test(supText)) return;
      }
      if (node !== root) {
        if (shouldIgnoreElement(node, cfg, inNavContext, false)) return;
        if (!isElementVisible(node)) return;
      }

      const isCell = tag === "TD" || tag === "TH";
      const isBlockBreak = !isInlineNode(node) && node !== root && !isCell;

      if (isBlockBreak) parts.push("\n");
      for (let child = node.firstChild; child; child = child.nextSibling) {
        visit(child);
      }
      if (isCell) parts.push("  ");
      else if (isBlockBreak) parts.push("\n");
    }

    visit(root);
    return normalizeExtractedText(parts.join(""));
  }

  function normalizeExtractedText(raw) {
    if (!raw) return "";
    let text = raw
      .replace(/\r\n/g, "\n")
      .replace(/[\t\u00a0]+/g, " ")
      .replace(/[ ]{2,}/g, " ")
      .replace(/ *\n */g, "\n")
      .replace(/\n{3,}/g, "\n\n")
      .trim();
    text = addMissingPunctuation(text);
    return text;
  }

  function addMissingPunctuation(text) {
    return text.replace(/([A-Za-z0-9])(\s*\n)/g, "$1.$2");
  }

  function emitText(text, out) {
    if (!text) return;
    const segments = text.split(paragraphSplitter);
    for (let i = 0; i < segments.length; i++) {
      const seg = segments[i].trim();
      if (!seg || !hasReadableText(seg)) continue;
      if (out.length && out[out.length - 1] === seg) continue;
      out.push(seg);
    }
  }

  function selectRoots(cfg) {
    // 1. Custom include selectors have highest priority
    if (cfg.customIncludeSelectors.length) {
      const matched = [];
      for (let i = 0; i < cfg.customIncludeSelectors.length; i++) {
        try {
          const list = document.querySelectorAll(cfg.customIncludeSelectors[i]);
          for (let j = 0; j < list.length; j++) {
            if (isElementVisible(list[j]) && !isReadAloudUi(list[j])) {
              matched.push(list[j]);
            }
          }
        } catch (_) {}
      }
      const deduped = deduplicateAncestors(matched);
      if (deduped.length) return { roots: deduped, isCustom: true };
    }

    // 2. Main mode prioritizes <main>, <article>, [role="main"]
    if (cfg.mode === "main") {
      const candidates = Array.from(document.querySelectorAll("main, article, [role='main']"))
        .filter(el => isElementVisible(el) && !isReadAloudUi(el) && weightedTextLength(el.innerText || "") >= 20);
      const deduped = deduplicateAncestors(candidates);
      if (deduped.length) return { roots: deduped, isCustom: false };
    }

    // 3. Default: walk document.body with mode-specific ignore rules
    return { roots: document.body ? [document.body] : [], isCustom: false };
  }

  function deduplicateAncestors(elements) {
    const unique = [];
    for (let i = 0; i < elements.length; i++) {
      const el = elements[i];
      if (unique.includes(el)) continue;
      const hasAncestor = elements.some(other => other !== el && other.contains(el));
      if (!hasAncestor) unique.push(el);
    }
    return unique;
  }

  async function parse() {
    const start = Date.now();
    const cfg = await loadExtractionConfig();
    const { roots, isCustom } = selectRoots(cfg);
    const out = [];
    const visited = new WeakSet();

    function walk(el, inNavContext, isExplicitRoot) {
      if (!el || el.nodeType !== 1 || visited.has(el)) return;
      if (shouldIgnoreElement(el, cfg, inNavContext, isExplicitRoot)) return;
      if (!isElementVisible(el)) return;
      visited.add(el);

      const tag = el.tagName;
      const role = el.getAttribute("role");
      const nowInNav = inNavContext || tag === "NAV" || tag === "ASIDE" || role === "navigation";

      // Frame / Iframe recursion
      if (tag === "IFRAME" || tag === "FRAME") {
        try {
          if (el.contentDocument && el.contentDocument.body) {
            walk(el.contentDocument.body, nowInNav, false);
          }
        } catch (_) {}
        return;
      }

      // Meaningful buttons (allowed in full mode, nav TOC when includeNavigation=true, or explicit override)
      if (tag === "BUTTON" || role === "button") {
        const text = extractCleanText(el, cfg, nowInNav);
        if (isMeaningfulInteractiveText(text)) {
          emitText(text, out);
        }
        return;
      }

      // Headings
      if (/^H[1-6]$/.test(tag)) {
        const text = extractCleanText(el, cfg, nowInNav);
        if (weightedTextLength(text) >= 2 && hasReadableText(text)) {
          emitText(text, out);
        }
        return;
      }

      // Leaf paragraphs, definitions, captions, summaries
      if (tag === "P" || tag === "FIGCAPTION" || tag === "DT" || tag === "DD" || tag === "SUMMARY" || tag === "CAPTION") {
        if (!hasVisibleBlockChildren(el, cfg, nowInNav)) {
          const text = extractCleanText(el, cfg, nowInNav);
          if (weightedTextLength(text) >= cfg.minBlockWeight && hasReadableText(text)) {
            emitText(text, out);
          }
          return;
        }
      }

      // Leaf list items
      if (tag === "LI") {
        if (!hasVisibleBlockChildren(el, cfg, nowInNav)) {
          const text = extractCleanText(el, cfg, nowInNav);
          if (weightedTextLength(text) >= cfg.minBlockWeight && hasReadableText(text)) {
            emitText(text, out);
          }
          return;
        }
      }

      // Simple table rows
      if (tag === "TR") {
        const cells = Array.from(el.children).filter(c => (c.tagName === "TD" || c.tagName === "TH") && isElementVisible(c) && !shouldIgnoreElement(c, cfg, nowInNav, false));
        const complexCell = cells.some(c => c.querySelector && c.querySelector("p, h1, h2, h3, h4, h5, h6, ul, ol, table"));
        if (cells.length && !complexCell) {
          const cellTexts = cells.map(c => extractCleanText(c, cfg, nowInNav)).filter(Boolean);
          if (cellTexts.length) {
            const hasCjk = CJK_RE.test(cellTexts.join(""));
            CJK_RE.lastIndex = 0;
            const joined = cellTexts.join(hasCjk ? "，" : ", ");
            if (weightedTextLength(joined) >= cfg.minBlockWeight && hasReadableText(joined)) {
              emitText(joined, out);
            }
          }
          return;
        }
      }

      // Case A: Generic leaf container (only text nodes and inline wrappers like span/strong/em/a/code)
      if (!el.shadowRoot && !hasVisibleBlockChildren(el, cfg, nowInNav)) {
        const text = extractCleanText(el, cfg, nowInNav);
        if (weightedTextLength(text) >= cfg.minContainerWeight && hasReadableText(text)) {
          emitText(text, out);
        }
        return;
      }

      // Case B / C: Mixed inline + block children or pure block container -> traverse in exact DOM order
      let inlineParts = [];
      function flushInline() {
        if (!inlineParts.length) return;
        const text = normalizeExtractedText(inlineParts.join(""));
        inlineParts = [];
        if (weightedTextLength(text) >= cfg.minContainerWeight && hasReadableText(text)) {
          emitText(text, out);
        }
      }

      for (let child = el.firstChild; child; child = child.nextSibling) {
        if (child.nodeType === 3) {
          if (child.nodeValue && child.nodeValue.trim()) {
            inlineParts.push(child.nodeValue);
          }
        } else if (child.nodeType === 1) {
          if (shouldIgnoreElement(child, cfg, nowInNav, false) || !isElementVisible(child)) {
            continue;
          }
          if (isInlineNode(child) && !hasVisibleBlockChildren(child, cfg, nowInNav)) {
            const inlineText = extractCleanText(child, cfg, nowInNav);
            if (inlineText) inlineParts.push((inlineParts.length ? " " : "") + inlineText);
          } else {
            flushInline();
            walk(child, nowInNav, false);
          }
        }
      }
      flushInline();

      // Open Shadow DOM traversal (skipping Read Aloud UI already filtered above)
      if (el.shadowRoot) {
        const shadowChildren = el.shadowRoot.children;
        for (let i = 0; i < shadowChildren.length; i++) {
          walk(shadowChildren[i], nowInNav, false);
        }
      }
    }

    for (let i = 0; i < roots.length; i++) {
      walk(roots[i], false, isCustom);
    }

    // Fallback if strict mode yielded zero blocks on an unusually minimal page
    if (out.length === 0 && document.body) {
      const fallbackText = extractCleanText(document.body, Object.assign({}, cfg, {
        includeNavigation: true,
        includeButtons: true,
      }), false);
      if (fallbackText) {
        emitText(fallbackText, out);
      }
    }

    const totalChars = out.reduce((sum, s) => sum + s.length, 0);
    console.log("ReadAloud html-doc [" + cfg.mode + "]: extracted", out.length, "blocks,", totalChars, "chars in", (Date.now() - start), "ms");
    return out;
  }
}
