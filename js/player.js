
const isEmbedded = top != self
var queryString = new URLSearchParams(location.search)
var activeDoc;
var playbackError = null;
var playbackCompleted = false;
var lastUrlPromise = Promise.resolve(null)

maintainPlaybackWakeLock(async () => {
  const doc = activeDoc
  return !!doc && await doc.getState() == "PLAYING" && doc == activeDoc
})


const idleSubject = new rxjs.BehaviorSubject(true)

if (queryString.has("autoclose")) {
  idleSubject.pipe(
    rxjs.switchMap(isIdle => isIdle
      ? rxjs.timer(queryString.get("autoclose") == "long" ? 15*60*1000 : 5*60*1000)
      : rxjs.EMPTY)
  ).subscribe(closePlayer)
}


var messageHandlers = {
  playText: playText,
  playTab: playTab,
  playBlocks: playBlocks,
  getVoicesList: getVoicesList,
  stop: stop,
  pause: pause,
  resume: resume,
  setRate: setRate,
  getPlaybackState: getPlaybackState,
  forward: forward,
  rewind: rewind,
  seek: seek,
  close: closePlayer,
  shouldPlaySilence: shouldPlaySilence.bind({}),
  getLastUrl: () => lastUrlPromise,
}

registerMessageListener("player", messageHandlers)

if (queryString.has("opener")) {
  brapi.runtime.sendMessage({dest: queryString.get("opener"), method: "playerCheckIn"})
    .catch(console.error)
} else {
  bgPageInvoke("playerCheckIn")
    .catch(console.error)
}

document.addEventListener("DOMContentLoaded", initialize)



async function initialize() {
  setI18nText()

  $("#hidethistab-link")
    .toggle(canUseEmbeddedPlayer() && !(await getSettings()).useEmbeddedPlayer)
    .click(function() {
      $("#dialog-backdrop, #hidethistab-dialog").show()
    })

  $("#hidethistab-dialog .btn, #hidethistab-dialog .close")
    .click(function(event) {
      $("#dialog-backdrop, #hidethistab-dialog").hide()
      if ($(event.target).is(".btn-ok")) {
        updateSettings({useEmbeddedPlayer: true})
          .then(() => window.close())
          .catch(console.error)
      }
    })
}

function playText(text, opts) {
  opts = opts || {}
  playbackError = null
  if (activeDoc) {
    activeDoc.stop()
    closeDoc()
  }
  openDoc(new SimpleSource(text.split(/(?:\r?\n){2,}/), {lang: opts.lang, tabId: opts.tabId, mode: opts.mode}), function(err) {
    if (err) playbackError = err
  })
  const doc = activeDoc
  return activeDoc.play()
    .catch(function(err) {
      if (doc == activeDoc) {
        handleError(err);
        closeDoc();
      }
      throw err;
    })
}

function playTab() {
  playbackError = null
  if (activeDoc) {
    activeDoc.stop()
    closeDoc()
  }
  openDoc(new TabSource(), function(err) {
    if (err) playbackError = err
  })
  const doc = activeDoc
  return activeDoc.play()
    .catch(function(err) {
      if (doc == activeDoc) {
        handleError(err);
        closeDoc();
      }
      throw err;
    })
}

function playBlocks(blocks, startIndex, opts) {
  opts = opts || {}
  playbackError = null
  if (activeDoc) {
    activeDoc.stop()
    closeDoc()
  }
  const list = Array.isArray(blocks) ? blocks : []
  const idx = typeof startIndex == "number" && Number.isFinite(startIndex) ? startIndex : 0
  openDoc(new BlockListSource(list, idx, opts), function(err) {
    if (err) playbackError = err
  })
  const doc = activeDoc
  return activeDoc.play()
    .catch(function(err) {
      if (doc == activeDoc) {
        handleError(err);
        closeDoc();
      }
      throw err;
    })
}

async function getVoicesList() {
  const voices = await rxjs.firstValueFrom(voices$)
  return voices.map(v => ({
    voiceName: v.voiceName,
    lang: v.lang || getFirstLanguage(v) || "",
    langs: getVoiceLanguages(v) || [],
    group: getVoiceGroupName(v),
    isCustomApi: isCustomApiVoice(v),
    isOffline: isOfflineVoice(v),
    provider: v.provider || "system",
  }))
}

function getVoiceGroupName(voice) {
  if (isCustomApiVoice(voice)) return "custom"
  if (isOfflineVoice(voice)) return "offline"
  return "standard"
}

function stop() {
  playbackError = null
  playbackCompleted = false
  if (activeDoc) {
    activeDoc.stop();
    closeDoc();
  }
  return true;
}

function pause() {
  if (activeDoc) return activeDoc.pause();
  else return Promise.resolve();
}

function resume() {
  if (activeDoc) return activeDoc.play()
  else return Promise.resolve()
}

async function setRate(rate) {
  if (typeof rate != "number" || !Number.isFinite(rate) || rate < 0.1 || rate > 10) {
    throw new Error("Invalid playback rate")
  }
  const doc = activeDoc
  if (!doc) return
  const settings = await getSettings()
  if (doc !== activeDoc) return
  const speech = await doc.getActiveSpeech()
  if (!speech || doc !== activeDoc) return
  if (await speech.setRate(rate) === false) return false
  await updateSetting("rate" + (settings.voiceName || ""), rate)
  return true
}

function getPlaybackState() {
  if (activeDoc) {
    const doc = activeDoc
    const meta = doc.getMeta ? doc.getMeta() : {}
    return Promise.all([doc.getState(), doc.getActiveSpeech()])
      .then(function(results) {
        const latestMeta = (doc.getMeta ? doc.getMeta() : meta) || {}
        return {
          state: results[0],
          speechInfo: results[1] && results[1].getInfo(),
          playbackError: errorToJson(playbackError),
          playbackCompleted: false,
          meta: {
            sourceType: latestMeta.sourceType || null,
            mode: latestMeta.mode || null,
            tabId: latestMeta.tabId != null ? latestMeta.tabId : null,
            activeBlockId: latestMeta.activeBlockId || null,
            blockIndex: latestMeta.blockIndex != null ? latestMeta.blockIndex : null,
            totalBlocks: latestMeta.totalBlocks != null ? latestMeta.totalBlocks : null,
            sourceSignature: latestMeta.sourceSignature || null,
            isContentStale: false,
          },
        }
      })
  }
  else {
    const err = errorToJson(playbackError)
    return Promise.resolve({
      state: "STOPPED",
      speechInfo: null,
      playbackCompleted,
      playbackError: err,
      meta: {
        sourceType: null,
        mode: null,
        tabId: null,
        activeBlockId: null,
        blockIndex: null,
        totalBlocks: null,
        sourceSignature: null,
        isContentStale: false,
      },
    })
  }
}

function openDoc(source, onEnd) {
  playbackCompleted = false
  const doc = new Doc(source, function(err) {
    if (activeDoc !== doc) return
    playbackCompleted = !err
    handleError(err);
    closeDoc();
    if (typeof onEnd == "function") onEnd(err);
  })
  activeDoc = doc
  idleSubject.next(false)
  lastUrlPromise = Promise.resolve(source.getUri())
}

function closeDoc() {
  if (activeDoc) {
    activeDoc.close();
    activeDoc = null;
    idleSubject.next(true)
  }
}

function forward() {
  if (activeDoc) return activeDoc.forward();
  else return Promise.reject(new Error("Can't forward, not active"));
}

function rewind() {
  if (activeDoc) return activeDoc.rewind();
  else return Promise.reject(new Error("Can't rewind, not active"));
}

function seek(n) {
  if (activeDoc) return activeDoc.seek(n);
  else return Promise.reject(new Error("Can't seek, not active"));
}

function closePlayer() {
  if (top == self) window.close()
  else location.href = "about:blank"
}

function handleError(err) {
  if (err) console.error(err.stack || err.message || err)
}

function playAudio(urlPromise, options, playbackState$) {
  // Cloud playback can subscribe while Speech is still being constructed.
  // Remote engines instead deliver sentence audio after activeSpeech is set.
  const {rate$: speechRate$, ...audioOptions} = options
  return rxjs.defer(() => speechRate$ ? Promise.resolve({rate$: speechRate$})
    : activeDoc ? activeDoc.getActiveSpeech() : Promise.resolve(null)).pipe(
    rxjs.switchMap(speech => {
      const rate$ = speech?.rate$ || rxjs.of(options.rate || 1)
      if (brapi.offscreen) {
        return playAudioOffscreen(urlPromise, audioOptions, playbackState$, rate$)
      } else {
        return playAudioHere(requestAudioPlaybackPermission().then(() => urlPromise), audioOptions, playbackState$, rate$)
      }
    })
  )
}

var requestAudioPlaybackPermission = lazy(async function() {
  const thisTab = await brapi.tabs.getCurrent()
  const prevTab = await brapi.tabs.query({windowId: thisTab.windowId, active: true}).then(tabs => tabs[0])
  await brapi.tabs.update(thisTab.id, {active: true})
  $("#dialog-backdrop, #audio-playback-permission-dialog").show()
  await new Audio(brapi.runtime.getURL("sound/silence.mp3")).play()
  $("#dialog-backdrop, #audio-playback-permission-dialog").hide()
  await brapi.tabs.update(prevTab.id, {active: true})
})

// Commands are ordered even when RxJS cancels a pending asynchronous start.
// Session IDs make late cleanup and events harmless to subsequent playback.
var offscreenCommandQueue = Promise.resolve()
var offscreenEventHandlers = new Map()
messageHandlers.offscreenPlaybackEvent = (event, id) => {
  const handler = offscreenEventHandlers.get(id)
  if (handler) handler(event, id)
}
function queueOffscreenCommand(command) {
  const result = offscreenCommandQueue.then(command)
  offscreenCommandQueue = result.catch(() => {})
  return result
}

function playAudioOffscreen(urlPromise, options, playbackState$, rate$ = rxjs.of(options.rate || 1)) {
  return new rxjs.Observable(observer => {
    const id = crypto.randomUUID()
    let disposed = false
    let revision = 0
    let subscription
    let started = false
    const rateSubscription = rate$.pipe(rxjs.distinctUntilChanged()).subscribe(rate => {
      options = {...options, rate}
      if (started) {
        queueOffscreenCommand(async () => {
          if (!disposed) await sendToOffscreen({method: "setRate", args: [rate, id]})
        }).catch(err => {if (!disposed) observer.error(err)})
      }
    })
    const eventHandler = (event, sessionId) => {
      if (sessionId != id || disposed) return
      if (event.type == "error") observer.error(event.error)
      else {
        observer.next(event)
        if (event.type == "end") observer.complete()
      }
    }
    offscreenEventHandlers.set(id, eventHandler)

    Promise.resolve(urlPromise).then(url => {
      if (disposed) return
      subscription = playbackState$.pipe(rxjs.distinctUntilChanged()).subscribe({
        next(state) {
          const request = ++revision
          queueOffscreenCommand(async () => {
            if (disposed || request != revision) return
            if (state != "resumed") {
              await sendToOffscreen({method: "pause", args: [id]}).catch(() => {})
              return
            }
            for (let attempt = 0; attempt < 2; attempt++) {
              try {
                await offscreenTimeout(() => bgPageInvoke("ensureOffscreen"), 45000)
                if (disposed || request != revision) return
                // Idempotent for this session: resume existing audio, or start
                // again if Chrome discarded the document while it was paused.
                const playbackOptions = options
                const result = await sendToOffscreen({method: "play", args: [url, playbackOptions, id]})
                if (result !== true) throw new Error("Offscreen document inaccessible")
                started = true
                if (!disposed && options.rate != playbackOptions.rate) {
                  await sendToOffscreen({method: "setRate", args: [options.rate, id]})
                }
                return
              } catch (err) {
                if (disposed || request != revision) return
                if (attempt || err.offscreenApplicationError) throw err
              }
            }
          }).catch(err => {
            if (!disposed && request == revision) observer.error(err)
          })
        },
        error: err => observer.error(err)
      })
    }, err => observer.error(err))

    return () => {
      disposed = true
      revision++
      if (subscription) subscription.unsubscribe()
      rateSubscription.unsubscribe()
      offscreenEventHandlers.delete(id)
      queueOffscreenCommand(() => sendToOffscreen({method: "stop", args: [id]})).catch(() => {})
    }
  })
}

async function offscreenTimeout(operation, timeout = 5000) {
  let timer
  try {
    return await Promise.race([
      Promise.resolve().then(operation),
      new Promise((_, reject) => timer = setTimeout(() => reject(new Error("Offscreen operation timed out")), timeout))
    ])
  } finally {
    clearTimeout(timer)
  }
}

async function sendToOffscreen(message) {
  const result = await offscreenTimeout(() => brapi.runtime.sendMessage({...message, dest: "offscreen"}))
  if (result && result.error) {
    const err = new Error(result.error.message || String(result.error))
    err.offscreenApplicationError = true
    throw err
  }
  return result
}

async function shouldPlaySilence(providerId) {
  const should = await getPlaybackState().then(x => x.state == "PLAYING")
  const now = Date.now()
  if (providerId == this.providerId) {
    this.nextExpectedCheckIn = now + (now - this.lastCheckIn)
    this.lastCheckIn = now
    return should
  }
  else {
    if (now < this.nextExpectedCheckIn) {
      return false
    }
    else {
      this.providerId = providerId
      this.lastCheckIn = now
      return should
    }
  }
}
