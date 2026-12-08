
function SimpleSource(texts, opts) {
  opts = opts || {}
  this.ready = Promise.resolve({
    lang: opts.lang,
    detectedLang: opts.lang || undefined,
  })
  this.isWaiting = function() {
    return false;
  }
  this.getCurrentIndex = function() {
    return Promise.resolve(0);
  }
  this.getTexts = function(index) {
    return Promise.resolve(index == 0 ? texts : null);
  }
  this.close = function() {
    return Promise.resolve();
  }
  this.getUri = function() {
    var textLen = texts.reduce(function(sum, text) {return sum+text.length}, 0);
    return "text-selection:(" + textLen + ")" + encodeURIComponent((texts[0] || "").substr(0, 100));
  }
  this.getMeta = function() {
    return {
      sourceType: "text",
      mode: opts.mode || "selection",
      tabId: opts.tabId != null ? opts.tabId : null,
      activeBlockId: null,
      blockIndex: null,
      totalBlocks: null,
      sourceSignature: null,
    }
  }
}


function BlockListSource(blocks, startIndex, opts) {
  opts = opts || {}
  const list = Array.isArray(blocks)
    ? blocks.map((b, i) => ({
        id: b && b.id != null ? String(b.id) : ("block-" + i),
        text: b && typeof b.text == "string" ? b.text : String(b || "")
      }))
    : []
  const mode = opts.mode || "single"
  const safeStart = list.length
    ? Math.max(0, Math.min(Number.isFinite(Number(startIndex)) ? Math.floor(Number(startIndex)) : 0, list.length - 1))
    : 0
  let activeIndex = safeStart

  this.minIndex = mode == "continuous" ? 0 : safeStart
  this.supportsQuietPrefetch = mode == "continuous"
  this.ready = Promise.resolve({
    lang: opts.lang,
    detectedLang: opts.lang || undefined,
    voiceName: opts.voiceName,
    rate: opts.rate,
    sourceSignature: opts.sourceSignature || null,
  })
  this.isWaiting = function() {
    return false
  }
  this.getCurrentIndex = function() {
    return Promise.resolve(safeStart)
  }
  this.getTexts = function(index, quietly) {
    if (!list.length) return Promise.resolve(null)
    if (mode != "continuous") {
      if (index != safeStart) return Promise.resolve(null)
    }
    if (index < 0 || index >= list.length) return Promise.resolve(null)
    if (!quietly) activeIndex = index
    const raw = (list[index].text || "").trim()
    if (!raw) return Promise.resolve([])
    const parts = raw.split(/(?:\r?\n){2,}/).map(s => s.trim()).filter(Boolean)
    return Promise.resolve(parts.length ? parts : [raw])
  }
  this.close = function() {
    return Promise.resolve()
  }
  this.getUri = function() {
    const first = list[safeStart]
    return "blocks:" + (opts.tabId != null ? opts.tabId : "0") + ":" + (first ? encodeURIComponent(first.id) : safeStart)
  }
  this.getMeta = function() {
    const idx = (activeIndex >= 0 && activeIndex < list.length) ? activeIndex : safeStart
    const block = list[idx] || null
    return {
      sourceType: "blocks",
      mode: mode,
      tabId: opts.tabId != null ? opts.tabId : null,
      activeBlockId: block ? block.id : null,
      blockIndex: block ? idx : null,
      totalBlocks: list.length,
      sourceSignature: opts.sourceSignature || null,
    }
  }
}


function TabSource() {
  var waiting = true;
  var sendToSource;
  var tabId = null;
  var sourceSignature = null;
  const self = this;
  this.supportsQuietPrefetch = false;

  this.ready = brapi.storage.local.get(["sourceUri"])
    .then(({sourceUri: uri}) => {
      if (uri.startsWith("contentscript:")) {
        tabId = Number(uri.substr(14))
        sendToSource = sendToContentScript.bind(null, tabId)
        return sendToSource({method: "getDocumentInfo"})
          .then(res => {
            if (res && res.sourceSignature) sourceSignature = res.sourceSignature
            return res
          })
      }
      else if (uri.startsWith("epubreader:")) {
        const extensionId = uri.substr(11)
        sendToSource = sendToEpubReader.bind({}, extensionId)
        return sendToSource({method: "getDocumentInfo"})
          .then(res => {
            if (!res.success) throw new Error("Failed to get EPUB document info")
            if (res.lang && !/^[a-z][a-z](-[A-Z][A-Z])?$/.test(res.lang)) res.lang = null
            if (res.lang) res.detectedLang = res.lang   //prevent lang detection
            return res
          })
      }
      else if (uri.startsWith("pdfviewer:")) {
        tabId = Number(uri.slice("pdfviewer:".length))
        sendToSource = sendToPdfViewer
        self.supportsQuietPrefetch = true
        return sendToSource({method: "getDocumentInfo"})
      }
      else throw new Error("Invalid source")
    })
    .finally(function() {
      waiting = false;
    })

  this.isWaiting = function() {
    return waiting;
  }
  this.getCurrentIndex = function() {
    waiting = true;
    return sendToSource({method: "getCurrentIndex"})
      .finally(function() {waiting = false})
  }
  this.getTexts = function(index, quietly) {
    waiting = true;
    return sendToSource({method: "getTexts", args: [index, quietly]})
      .finally(function() {waiting = false})
  }
  this.close = function() {
    return Promise.resolve();
  }
  this.getUri = function() {
    return this.ready
      .then(function(info) {return info.url})
  }
  this.getMeta = function() {
    return {
      sourceType: "tab",
      mode: "tab",
      tabId: tabId,
      activeBlockId: null,
      blockIndex: null,
      totalBlocks: null,
      sourceSignature: sourceSignature,
    }
  }

  async function sendToContentScript(tabId, message) {
    message.dest = "contentScript"
    const result = await brapi.tabs.sendMessage(tabId, message)
      .catch(err => {
        brapi.storage.local.remove("contentScriptTabId")
        if (/^(A listener indicated|Could not establish)/.test(err.message)) throw new Error(err.message + " " + message.method)
        throw err
      })
    if (result && result.error) throw result.error
    else return result
  }

  async function sendToEpubReader(extId, message) {
    if (this.currentPage == null) this.currentPage = 0
    switch (message.method) {
      case "getDocumentInfo": return brapi.runtime.sendMessage(extId, {name: "getDocumentInfo"})
      case "getCurrentIndex": return this.currentPage
      case "getTexts": return getTexts.apply(this, message.args)
      default: throw new Error("Bad method")
    }
    async function getTexts(index) {
      var res = {success: true, paged: true}
      for (; this.currentPage<index; this.currentPage++) res = await brapi.runtime.sendMessage(extId, {name: "pageForward"})
      for (; this.currentPage>index; this.currentPage--) res = await brapi.runtime.sendMessage(extId, {name: "pageBackward"})
      if (!res.success) throw new Error("Failed to flip EPUB page");
      res = res.paged ? await brapi.runtime.sendMessage(extId, {name: "getPageText"}) : {success: true, text: null}
      if (!res.success) throw new Error("Failed to get EPUB text");
      return res.text && parseXhtml(res.text)
    }
    function parseXhtml(xml) {
      const dom = new DOMParser().parseFromString(xml, "text/xml");
      const nodes = dom.body.querySelectorAll("h1, h2, h3, h4, h5, h6, p");
      return Array.prototype.slice.call(nodes)
        .map(node => node.innerText && node.innerText.trim().replace(/\r?\n/g, " "))
        .filter(text => text)
    }
  }

  async function sendToPdfViewer(message) {
    message.dest = "pdfViewer:" + tabId
    const result = await brapi.runtime.sendMessage(message)
      .catch(err => {
        if (/^(A listener indicated|Could not establish)/.test(err.message)) throw new Error(err.message + " " + message.method)
        throw err
      })
    if (result && result.error) throw result.error
    else return result
  }
}


function Doc(source, onEnd) {
  var info;
  var currentIndex;
  var activeSpeech;
  var ready = promiseTimeout(8000, "读取网页信息超时，请重新点击句子喇叭。", source.ready)
    .then(function(result) {info = result})
  var foundText;
  const playbackState = new rxjs.BehaviorSubject("resumed")

  this.close = close;
  this.play = play;
  this.stop = stop;
  this.pause = pause;
  this.getState = getState;
  this.getActiveSpeech = getActiveSpeech;
  this.getMeta = getMeta;
  this.forward = forward;
  this.rewind = rewind;
  this.seek = seek;

  //method close
  function close() {
    playbackState.error({name: "CancellationException", message: "Playback cancelled"})
    return ready
      .catch(function() {})
      .then(function() {
        if (activeSpeech) {
          activeSpeech.stop()
          activeSpeech = null
        }
        source.close();
      })
  }

  //method play
  async function play() {
    if (activeSpeech) return activeSpeech.play();
    await ready
    await wait(playbackState, "resumed")
    currentIndex = await source.getCurrentIndex()
    await wait(playbackState, "resumed")
    return readCurrent()
  }

  async function readCurrent(rewinded) {
    const texts = await source.getTexts(currentIndex).catch(err => null)
    await wait(playbackState, "resumed")
    if (texts) {
      if (texts.length) {
        foundText = true;
        return read(texts, rewinded);
      }
      else {
        currentIndex++;
        return readCurrent();
      }
    }
    else {
      if (!foundText) throw new Error(JSON.stringify({code: "error_no_text"}))
      if (onEnd) onEnd()
    }
  }

  async function read(texts, rewinded) {
    texts = texts.map(preprocess)
    if (info.detectedLang == null) {
      const lang = await detectLanguage(texts)
      await wait(playbackState, "resumed")
      info.detectedLang = lang || "";
    }
    if (activeSpeech) return;
    activeSpeech = await promiseTimeout(10000, "语音初始化超时，请检查语音设置后重试。", getSpeech(texts));
    await wait(playbackState, "resumed")
    const speech = activeSpeech;
    const blockIndex = currentIndex;
    let prefetchedNextBlock = false;
    speech.onNeedNextPrefetch = function() {
      if (prefetchedNextBlock || activeSpeech !== speech || !source.supportsQuietPrefetch) return;
      prefetchedNextBlock = true;
      prefetchUpcomingBlocks(speech, blockIndex + 1).catch(() => {});
    };
    speech.onEnd = function(err) {
      if (err) {
        if (onEnd) onEnd(err);
      }
      else {
        activeSpeech = null;
        currentIndex++;
        readCurrent()
          .catch(function(err) {
            if (onEnd) onEnd(err)
          })
      }
    };
    if (rewinded) await speech.gotoEnd();
    return speech.play();
  }

  async function prefetchUpcomingBlocks(speech, startIndex) {
    if (!speech || typeof speech.canPrefetch != "function" || !speech.canPrefetch()) return;
    let idx = startIndex;
    let prefetched = 0;
    let skippedEmpty = 0;
    while (prefetched < 2 && skippedEmpty < 5) {
      if (activeSpeech !== speech || playbackState.value !== "resumed") return;
      const nextTexts = await source.getTexts(idx, true).catch(() => null);
      if (activeSpeech !== speech || playbackState.value !== "resumed") return;
      if (!nextTexts) return;
      if (!nextTexts.length) {
        idx++;
        skippedEmpty++;
        continue;
      }
      const firstLen = speech.prefetchRawTexts(nextTexts.map(preprocess));
      prefetched++;
      idx++;
      if (!firstLen || firstLen >= 100) break;
    }
  }

  function preprocess(text) {
    text = truncateRepeatedChars(text, 3)
    return text.replace(/https?:\/\/\S+/g, "HTTP URL.")
  }

  function detectLanguage(texts) {
    var minChars = 240;
    var maxPages = 10;
    var output = combineTexts("", texts);
    if (output.length < minChars) {
      return accumulateMore(output, currentIndex+1)
        .then(detectLanguageOf)
        .then(extraAction(function() {
          //for sources that couldn't flip page silently, flip back to the current page
          return source.getTexts(currentIndex, true);
        }))
    }
    else {
      return detectLanguageOf(output);
    }

    function combineTexts(output, texts) {
      for (var i=0; i<texts.length && output.length<minChars; i++) output += (texts[i] + " ");
      return output;
    }
    function accumulateMore(output, index) {
      return source.getTexts(index, true)
        .then(function(texts) {
          if (!texts) return output;
          output = combineTexts(output, texts);
          return output.length<minChars && index-currentIndex<maxPages ? accumulateMore(output, index+1) : output;
        })
    }
  }

  async function detectLanguageOf(text) {
    if (/[\u3400-\u9fff]/.test(text) && !/[\u3040-\u30ff]/.test(text)) return "zh-CN";
    if (/[\u3040-\u30ff]/.test(text)) return "ja";
    if (/[\uac00-\ud7af]/.test(text)) return "ko";
    if (!brapi.i18n.detectLanguage) return info.lang || "en";
    const result = await promiseTimeout(1500, "Language detection timed out", new Promise(resolve => brapi.i18n.detectLanguage(text, resolve))).catch(() => null);
    const languages = result && result.languages || [];
    languages.sort((a, b) => b.percentage - a.percentage);
    return languages.find(item => item.language !== "und")?.language || info.lang || "en";
  }

  async function getSpeech(texts) {
    const settings = await getSettings()
    const voiceName = (info && info.voiceName) || settings.voiceName
    const storedRate = await getSetting("rate" + (voiceName || ""))
    const chosenRate = (info && typeof info.rate == "number" && Number.isFinite(info.rate))
      ? info.rate
      : (storedRate || settings.rate || defaults.rate)
    var lang = (!info.detectedLang || info.lang && info.lang.startsWith(info.detectedLang)) ? info.lang : info.detectedLang;
    console.log("Declared", info.lang, "- Detected", info.detectedLang, "- Chosen", lang)
    var options = {
      rate: chosenRate,
      pitch: settings.pitch || defaults.pitch,
      volume: settings.volume == null ? defaults.volume : settings.volume,
      wordReplacements: settings.wordReplacements,
      lang: config.langMap[lang] || lang || 'en-US',
    }
    const voice = await getSpeechVoice(voiceName, options.lang)
    if (!voice) throw new Error(JSON.stringify({code: "error_no_voice", lang: options.lang}));
    options.voice = voice;
    return new Speech(texts, options);
  }

  //method stop
  function stop() {
    return ready
      .then(function() {
        if (activeSpeech) {
          activeSpeech.stop()
          activeSpeech = null
        }
      })
  }

  //method pause
  function pause() {
    return ready
      .then(function() {
        if (activeSpeech) return activeSpeech.pause();
      })
  }

  //method getState
  function getState() {
    if (activeSpeech) return activeSpeech.getState();
    else return "LOADING"
  }

  //method getActiveSpeech
  function getActiveSpeech() {
    return Promise.resolve(activeSpeech);
  }

  //method getMeta
  function getMeta() {
    const base = source && typeof source.getMeta == "function"
      ? source.getMeta()
      : {
          sourceType: "text",
          mode: "selection",
          tabId: null,
          activeBlockId: null,
          blockIndex: null,
          totalBlocks: null,
          sourceSignature: null,
        }
    if (!base.sourceSignature && info && info.sourceSignature) {
      base.sourceSignature = info.sourceSignature
    }
    return base
  }

  //method forward
  function forward() {
    if (activeSpeech) {
      if (activeSpeech.canForward()) activeSpeech.forward()
      else forwardPage()
    }
    else return Promise.reject(new Error("Can't forward, not active"));
  }

  function forwardPage() {
    return stop().then(function() {currentIndex++; readCurrent()});
  }

  //method rewind
  function rewind() {
    if (activeSpeech) {
      if (activeSpeech.canRewind()) activeSpeech.rewind()
      else rewindPage()
    }
    else return Promise.reject(new Error("Can't rewind, not active"));
  }

  function rewindPage() {
    return stop().then(function() {
      if (typeof source.minIndex == "number" && currentIndex <= source.minIndex) {
        currentIndex = source.minIndex
        return readCurrent(false)
      }
      currentIndex--;
      return readCurrent(true)
    });
  }

  function seek(n) {
    if (activeSpeech) return activeSpeech.seek(n);
    else return Promise.reject(new Error("Can't seek, not active"));
  }
}
