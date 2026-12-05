
window.__readAloudContentScriptLoaded = true;

(function() {
  registerMessageListener("contentScript", {
    getRequireJs: getRequireJs,
    getDocumentInfo: getInfo,
    getCurrentIndex: getCurrentIndex,
    getTexts: getTexts,
    getContentSignature: getContentSignature
  })

  function getInfo() {
    var sigInfo = getContentSignature();
    return {
      url: location.href,
      title: document.title,
      lang: getLang(),
      sourceSignature: sigInfo.signature,
    }
  }

  var SIG_SKIP_TAGS = new Set([
    "SCRIPT", "STYLE", "NOSCRIPT", "NOFRAMES", "TEMPLATE",
    "SVG", "CANVAS", "INPUT", "TEXTAREA", "SELECT",
    "READ-ALOUD-READER", "READ-ALOUD-IMMERSIVE-ROOT", "RA-IMMERSIVE-HOST", "RA-BLOCK-TRIGGER"
  ]);

  function isIgnoredSignatureNode(el) {
    while (el && el.nodeType === 1) {
      if (SIG_SKIP_TAGS.has(el.tagName)) return true;
      if (el.hidden || el.getAttribute("aria-hidden") === "true") return true;
      if (el.hasAttribute("data-ra-ui") || el.hasAttribute("data-ra-ignore")) return true;
      if (el.classList && (el.classList.contains("ra-block-trigger") || el.classList.contains("readaloud-mathml"))) return true;
      el = el.parentElement;
    }
    return false;
  }

  function getContentSignature() {
    var root = document.querySelector("main, article, [role='main']") || document.body;
    var h1 = 0x811c9dc5;
    var h2 = 0x01000193;
    var charCount = 0;
    var blockCount = 0;
    var seenBlocks = new Set();

    function feedHash(str) {
      for (var i = 0; i < str.length; i++) {
        var c = str.charCodeAt(i);
        h1 ^= c;
        h1 = Math.imul(h1, 0x01000193);
        h2 ^= (c + i);
        h2 = Math.imul(h2, 0x01000193);
      }
    }

    feedHash(location.href || "");
    feedHash("\n");
    feedHash(document.title || "");
    feedHash("\n");

    if (root) {
      try {
        var walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, null);
        var node;
        var scanned = 0;
        var MAX_NODES = 2500;
        while ((node = walker.nextNode()) && scanned < MAX_NODES) {
          scanned++;
          var raw = node.nodeValue;
          if (!raw) continue;
          var trimmed = raw.trim();
          if (!trimmed) continue;
          var parent = node.parentElement;
          if (!parent || isIgnoredSignatureNode(parent)) continue;
          // Normalize standalone clock ticks (HH:MM / HH:MM:SS) to prevent false SPA alerts
          var normalized = trimmed.replace(/\b\d{1,2}:\d{2}(:\d{2})?\b/g, "00:00");
          charCount += trimmed.length;
          feedHash(normalized);
          feedHash("|");
          if (!seenBlocks.has(parent)) {
            seenBlocks.add(parent);
            blockCount++;
          }
        }
      } catch (err) {
        var fallback = (root.innerText || "").slice(0, 8000);
        charCount = fallback.length;
        blockCount = fallback ? 1 : 0;
        feedHash(fallback);
      }
    }

    var hex1 = (h1 >>> 0).toString(16).padStart(8, "0");
    var hex2 = (h2 >>> 0).toString(16).padStart(8, "0");
    return {
      signature: "sig_" + hex1 + hex2 + "_" + charCount,
      url: location.href,
      title: document.title,
      charCount: charCount,
      blockCount: blockCount,
    };
  }

  // SPA DOM mutation & History API change monitor
  (function setupSpaChangeMonitor() {
    var lastReportedSignature = getContentSignature().signature;
    var debounceTimer = null;
    var lastNotifyAt = 0;
    var DEBOUNCE_MS = 600;
    var MIN_NOTIFY_INTERVAL_MS = 750;

    function isOwnOrInputTarget(node) {
      var el = node && node.nodeType === 1 ? node : (node && node.parentElement);
      while (el && el.nodeType === 1) {
        if (el.tagName === "READ-ALOUD-READER" || el.tagName === "READ-ALOUD-IMMERSIVE-ROOT" || el.tagName === "RA-IMMERSIVE-HOST" || el.tagName === "RA-BLOCK-TRIGGER") return true;
        if (el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.isContentEditable) return true;
        if (el.hasAttribute("data-ra-ui") || el.hasAttribute("data-ra-ignore")) return true;
        if (el.classList && (el.classList.contains("ra-block-trigger") || el.classList.contains("readaloud-mathml"))) return true;
        el = el.parentElement;
      }
      return false;
    }

    function checkAndNotify() {
      debounceTimer = null;
      var now = Date.now();
      if (now - lastNotifyAt < MIN_NOTIFY_INTERVAL_MS) {
        scheduleCheck(MIN_NOTIFY_INTERVAL_MS - (now - lastNotifyAt));
        return;
      }
      var info = getContentSignature();
      if (info.signature !== lastReportedSignature) {
        lastReportedSignature = info.signature;
        lastNotifyAt = now;
        if (typeof resetMath === "function") resetMath();
        bgPageInvoke("onPageContentChanged", [info]).catch(function() {});
      }
    }

    function scheduleCheck(delay) {
      if (debounceTimer) clearTimeout(debounceTimer);
      debounceTimer = setTimeout(checkAndNotify, delay != null ? delay : DEBOUNCE_MS);
    }

    if (document.body && typeof MutationObserver !== "undefined") {
      try {
        var observer = new MutationObserver(function(mutations) {
          for (var i = 0; i < mutations.length; i++) {
            var m = mutations[i];
            if (!isOwnOrInputTarget(m.target)) {
              scheduleCheck();
              return;
            }
          }
        });
        observer.observe(document.body, {
          childList: true,
          subtree: true,
          characterData: true
        });
      } catch (err) {
        console.warn("ReadAloud: MutationObserver setup skipped", err);
      }
    }

    window.addEventListener("popstate", function() { scheduleCheck(350); });
    window.addEventListener("hashchange", function() { scheduleCheck(350); });

    if (!window.__readAloudHistoryHooked && window.history) {
      window.__readAloudHistoryHooked = true;
      ["pushState", "replaceState"].forEach(function(fnName) {
        var orig = history[fnName];
        if (typeof orig === "function") {
          history[fnName] = function() {
            var ret = orig.apply(this, arguments);
            scheduleCheck(350);
            return ret;
          };
        }
      });
    }
  })();

  function getLang() {
    var lang = document.documentElement.lang || $("html").attr("xml:lang");
    if (lang) lang = lang.split(",",1)[0].replace(/_/g, '-');
    return lang;
  }

  function getRequireJs() {
    if (location.hostname == "docs.google.com") {
      if (/^\/presentation\/d\//.test(location.pathname)) return ["js/content/google-slides.js"];
      else if (/\/document\/d\//.test(location.pathname)) return ["js/content/googleDocsUtil.js", "js/content/google-doc.js"];
      else if ($(".drive-viewer-paginated-scrollable").length) return ["js/content/google-drive-doc.js"];
      else return ["js/content/html-doc.js"];
    }
    else if (location.hostname == "drive.google.com") {
      if ($(".drive-viewer-paginated-scrollable").length) return ["js/content/google-drive-doc.js"];
      else return ["js/content/google-drive-preview.js"];
    }
    else if (location.hostname == "onedrive.live.com" && $(".OneUp-pdf--loaded").length) return ["js/content/onedrive-doc.js"];
    else if (/^read\.amazon\./.test(location.hostname)) return ["js/content/kindle-book.js"];
    else if (location.hostname.endsWith(".khanacademy.org")) return ["js/content/khan-academy.js"];
    else if (location.hostname.endsWith("acrobatiq.com")) return ["js/content/html-doc.js", "js/content/acrobatiq.js"];
    else if (location.hostname == "digital.wwnorton.com") return ["js/content/html-doc.js", "js/content/wwnorton.js"];
    else if (location.hostname == "plus.pearson.com") return ["js/content/html-doc.js", "js/content/pearson.js"];
    else if (location.hostname == "www.ixl.com") return ["js/content/ixl.js"];
    else if (location.hostname == "www.webnovel.com" && location.pathname.startsWith("/book/")) return ["js/content/webnovel.js"];
    else if (location.hostname == "archiveofourown.org") return ["js/content/archiveofourown.js"];
    else if (location.hostname == "chat.openai.com") return ["js/content/chatgpt.js"];
    else if (location.pathname.match(/readaloud\.html$/)
      || location.pathname.match(/\.pdf$/i)
      || document.contentType === "application/pdf"
      || $("embed[type='application/pdf'], object[type='application/pdf']").length
      || $("iframe[src*='.pdf' i]").length) return ["js/content/pdf-doc.js"];
    else if (/^\d+\.\d+\.\d+\.\d+$/.test(location.hostname)
        && location.port === "1122"
        && location.protocol === "http:"
        && location.pathname === "/bookshelf/index.html") return  ["js/content/yd-app-web.js"];
    else return ["js/content/html-doc.js"];
  }

  async function getCurrentIndex() {
    if (await getSelectedText()) return -100;
    else return readAloudDoc.getCurrentIndex();
  }

  async function getTexts(index, quietly) {
    if (index < 0) {
      if (index == -100) return (await getSelectedText()).split(paragraphSplitter);
      else return null;
    }
    else {
      return Promise.resolve(readAloudDoc.getTexts(index, quietly))
        .then(function(texts) {
          if (texts && Array.isArray(texts)) {
            if (!quietly) console.log(texts.join("\n\n"));
          }
          return texts;
        })
    }
  }

  function getSelectedText() {
    if (readAloudDoc.getSelectedText) return readAloudDoc.getSelectedText()
    return window.getSelection().toString().trim();
  }


  getSettings()
    .then(settings => {
      if (settings.fixBtSilenceGap)
        setInterval(updateSilenceTrack.bind(null, Math.random()), 5000)
    })

  async function updateSilenceTrack(providerId) {
    if (!audioCanPlay()) return;
    const silenceTrack = getSilenceTrack()
    try {
      const should = await sendToPlayer({method: "shouldPlaySilence", args: [providerId]})
      if (should) silenceTrack.start()
      else silenceTrack.stop()
    }
    catch (err) {
      silenceTrack.stop()
    }
  }

  function audioCanPlay() {
    return navigator.userActivation && navigator.userActivation.hasBeenActive
  }

  async function sendToPlayer(message) {
    message.dest = "player"
    const result = await brapi.runtime.sendMessage(message)
    if (result && result.error) throw result.error
    else return result
  }
})()


//helpers --------------------------

var paragraphSplitter = /(?:\s*\r?\n\s*){2,}/;

function getInnerText(elem) {
  var text = elem.innerText;
  return text ? text.trim() : "";
}

function isNotEmpty(text) {
  return text;
}

function fixParagraphs(texts) {
  var out = [];
  var para = "";
  for (var i=0; i<texts.length; i++) {
    if (!texts[i]) {
      if (para) {
        out.push(para);
        para = "";
      }
      continue;
    }
    if (para) {
      if (/[-\u2013\u2014]$/.test(para)) para = para.substr(0, para.length-1);
      else para += " ";
    }
    para += texts[i].replace(/[-\u2013\u2014]\r?\n/g, "");
    if (texts[i].match(/[.!?:)"'\u2019\u201d]$/)) {
      out.push(para);
      para = "";
    }
  }
  if (para) out.push(para);
  return out;
}

function tryGetTexts(getTexts, millis) {
  return waitMillis(500)
    .then(getTexts)
    .then(function(texts) {
      if (texts && !texts.length && millis-500 > 0) return tryGetTexts(getTexts, millis-500);
      else return texts;
    })
}

function simulateMouseEvent(element, eventName, coordX, coordY) {
  element.dispatchEvent(new MouseEvent(eventName, {
    view: window,
    bubbles: true,
    cancelable: true,
    clientX: coordX,
    clientY: coordY,
    button: 0
  }));
}

function simulateClick(elementToClick) {
  var box = elementToClick.getBoundingClientRect(),
      coordX = box.left + (box.right - box.left) / 2,
      coordY = box.top + (box.bottom - box.top) / 2;
  simulateMouseEvent (elementToClick, "mousedown", coordX, coordY);
  simulateMouseEvent (elementToClick, "mouseup", coordX, coordY);
  simulateMouseEvent (elementToClick, "click", coordX, coordY);
}

var _mathCachePromise = null;
function getMath() {
  if (!_mathCachePromise) {
    _mathCachePromise = Promise.resolve().then(makeMath);
  }
  return _mathCachePromise;
}

function resetMath() {
  _mathCachePromise = null;
  try {
    $(".readaloud-mathml").remove();
  } catch (err) {}
}

async function makeMath() {
  const getXmlFromMathEl = function(mathEl) {
    const clone = mathEl.cloneNode(true)
    $("annotation, annotation-xml", clone).remove()
    removeAllAttrs(clone, true)
    return clone.outerHTML
  }

  //determine the mml markup
  const math =
    when(document.querySelector(".MathJax, .MathJax_Preview"), {
      selector: ".MathJax[data-mathml]",
      getXML(el) {
        const mathEl = el.querySelector("math")
        return mathEl ? getXmlFromMathEl(mathEl) : el.getAttribute("data-mathml")
      },
    })
    .when(() => document.querySelector("math"), {
      selector: "math",
      getXML: getXmlFromMathEl,
    })
    .else(null)

  if (!math) return null
  const elems = $(math.selector).get()
  if (!elems.length) return null

  //create speech surrogates
  try {
    const xmls = elems.map(math.getXML)
    const texts = xmls.map(xml => {
      const root = new DOMParser().parseFromString(xml, "application/xml").documentElement
      const speak = el => {
        if (el.nodeType === 3) return el.textContent.trim()
        const label = el.getAttribute && (el.getAttribute("aria-label") || el.getAttribute("alttext"))
        if (label) return label
        const children = Array.from(el.childNodes).map(speak).filter(Boolean)
        switch (el.localName) {
          case "mfrac": return "(" + children[0] + ") / (" + children[1] + ")"
          case "msup": return children[0] + " ^ (" + children[1] + ")"
          case "msub": return children[0] + " _ (" + children[1] + ")"
          case "msqrt": return "√ (" + children.join(" ") + ")"
          default: return children.join(" ")
        }
      }
      return speak(root)
    })
    elems.forEach((el, i) => $("<span>").addClass("readaloud-mathml").text(texts[i] || "math expression").insertBefore(el))
  }
  catch (err) {
    console.error(err)
    return {
      show() {},
      hide() {}
    }
  }

  //return functions to toggle between mml and speech
  return {
    show() {
      for (const el of elems) el.style.setProperty("display", "none", "important")
      $(".readaloud-mathml").show()
    },
    hide() {
      $(elems).css("display", "")
      $(".readaloud-mathml").hide()
    }
  }
}
