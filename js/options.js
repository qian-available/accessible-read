(function() {
  "use strict";

  const queryString = getQueryString();
  const domReadyPromise = domReady();
  const playerCheckIn$ = new rxjs.Subject();

  registerMessageListener("options", {
    playerCheckIn() {
      playerCheckIn$.next();
    }
  });

  // ========================================================================
  // Default Contracts & Fallback Custom TTS Presets
  // ========================================================================

  const DEFAULT_IMMERSIVE_SETTINGS = {
    enabled: true,
    paragraphButtonMode: "hover",
    paragraphButtonPosition: "end",
    defaultParagraphClick: "single",
    continuousModifier: "shift",
    highlightStyle: "soft-fill",
    autoScroll: true,
    floatingBallEnabled: true,
    floatingBallSide: "right",
    floatingBallTopPercent: 60,
    selectionPopupEnabled: true,
    selectionTriggerMode: "toolbar",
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

  const FALLBACK_TTS_PRESETS = [
    {
      provider: "openai",
      name: "OpenAI TTS",
      shortDesc: "官方 Speech API，自然度极高",
      accent: "terracotta",
      baseUrl: "https://api.openai.com/v1/audio/speech",
      model: "gpt-4o-mini-tts",
      format: "mp3",
      lang: "zh-CN",
      hint: "使用 OpenAI 官方 API Key，支持 gpt-4o-mini-tts、tts-1、tts-1-hd 等模型。",
      sampleVoices: [
        { id: "nova", label: "Nova (自然女声)", lang: "zh-CN" },
        { id: "alloy", label: "Alloy (均衡中性)", lang: "zh-CN" },
        { id: "shimmer", label: "Shimmer (柔和女声)", lang: "zh-CN" },
        { id: "echo", label: "Echo (沉稳男声)", lang: "en-US" },
        { id: "onyx", label: "Onyx (低沉男声)", lang: "en-US" },
        { id: "coral", label: "Coral (温暖表达)", lang: "zh-CN" }
      ]
    },
    {
      provider: "openai-compatible",
      name: "OpenAI 兼容接口",
      shortDesc: "OneAPI / NewAPI / Kokoro / 本地转发",
      accent: "blue",
      baseUrl: "http://127.0.0.1:8880/v1/audio/speech",
      model: "tts-1",
      format: "mp3",
      lang: "zh-CN",
      hint: "兼容任何实现 /v1/audio/speech 协议的聚合中转站或本地 TTS 服务（如 Kokoro-FastAPI、Edge-TTS-Proxy、GPT-SoVITS OpenAI 封装）。",
      sampleVoices: [
        { id: "alloy", label: "Alloy", lang: "zh-CN" },
        { id: "zf_xiaobei", label: "Kokoro 小贝", lang: "zh-CN" },
        { id: "af_heart", label: "Kokoro Heart", lang: "en-US" }
      ]
    },
    {
      provider: "siliconflow",
      name: "硅基流动 SiliconFlow",
      shortDesc: "CosyVoice2 / FishSpeech 中文高性价比",
      accent: "terracotta",
      baseUrl: "https://api.siliconflow.cn/v1/audio/speech",
      model: "FunAudioLLM/CosyVoice2-0.5B",
      format: "mp3",
      lang: "zh-CN",
      hint: "国内直连速度快，推荐使用 FunAudioLLM/CosyVoice2-0.5B，音色格式通常为 模型名:音色名（如 FunAudioLLM/CosyVoice2-0.5B:anna）。",
      sampleVoices: [
        { id: "FunAudioLLM/CosyVoice2-0.5B:anna", label: "Anna (沉稳女声)", lang: "zh-CN" },
        { id: "FunAudioLLM/CosyVoice2-0.5B:bella", label: "Bella (温暖女声)", lang: "zh-CN" },
        { id: "FunAudioLLM/CosyVoice2-0.5B:alex", label: "Alex (沉稳男声)", lang: "zh-CN" },
        { id: "FunAudioLLM/CosyVoice2-0.5B:claire", label: "Claire (温柔女声)", lang: "zh-CN" }
      ]
    },
    {
      provider: "dashscope",
      name: "阿里云百炼 DashScope",
      shortDesc: "Qwen-Audio-TTS · 默认谢舒柔",
      accent: "blue",
      baseUrl: "https://dashscope.aliyuncs.com/api/v1/services/aigc/multimodal-generation/generation",
      model: "qwen-audio-3.1-tts-flash",
      defaultVoice: "xieshurou_v3.1",
      format: "mp3",
      lang: "zh-CN",
      hint: "使用北京地域业务空间对应的 DashScope API Key，默认使用谢舒柔（xieshurou_v3.1）。",
      sampleVoices: [
        { id: "xieshurou_v3.1", label: "谢舒柔", lang: "zh-CN" },
        { id: "longanhuan_v3.1", label: "龙安欢", lang: "zh-CN" },
        { id: "longanlingxin_v3.1", label: "龙安灵心", lang: "zh-CN" },
        { id: "longanfengyue_v3.1", label: "龙安风悦", lang: "zh-CN" },
        { id: "xunanchuan_v3.1", label: "许南川", lang: "zh-CN" }
      ]
    },
    {
      provider: "elevenlabs",
      name: "ElevenLabs",
      shortDesc: "电影级情感表达与多语言配音",
      accent: "terracotta",
      baseUrl: "https://api.elevenlabs.io/v1/text-to-speech",
      model: "eleven_multilingual_v2",
      format: "mp3",
      lang: "en-US",
      hint: "填入 ElevenLabs xi-api-key，Voice ID 填入控制台中的 Voice ID（20 位字母数字组合）。",
      sampleVoices: [
        { id: "21m00Tcm4TlvDq8ikWAM", label: "Rachel", lang: "en-US" },
        { id: "EXAVITQu4vr4xnSDxMaL", label: "Bella", lang: "en-US" },
        { id: "pNInz6obpgDQGcFmaJgB", label: "Adam", lang: "en-US" }
      ]
    },
    {
      provider: "azure",
      name: "Azure Speech",
      shortDesc: "微软神经网络语音，晓晓 / 云希经典声线",
      accent: "blue",
      baseUrl: "https://{region}.tts.speech.microsoft.com/cognitiveservices/v1",
      model: "neural",
      format: "mp3",
      lang: "zh-CN",
      region: "eastasia",
      hint: "填入 Azure 语音资源密钥（Key）及区域代码（如 eastasia、eastus）。支持 SSML 语速控制。",
      sampleVoices: [
        { id: "zh-CN-XiaoxiaoNeural", label: "晓晓 (温暖女声)", lang: "zh-CN" },
        { id: "zh-CN-YunxiNeural", label: "云希 (阳光男声)", lang: "zh-CN" },
        { id: "zh-CN-XiaoyiNeural", label: "晓伊 (活泼女声)", lang: "zh-CN" },
        { id: "en-US-AriaNeural", label: "Aria (English)", lang: "en-US" }
      ]
    },
    {
      provider: "fishaudio",
      name: "Fish Audio",
      shortDesc: "开源社区超拟真中英多语语音模型",
      accent: "sage",
      baseUrl: "https://api.fish.audio/v1/tts",
      model: "s1",
      format: "mp3",
      lang: "zh-CN",
      hint: "填入 Fish Audio API Key，Voice ID 填入参考音色的 reference_id（留空使用默认音色）。",
      sampleVoices: [
        { id: "default", label: "Fish 默认音色", lang: "zh-CN" }
      ]
    },
    {
      provider: "minimax",
      name: "MiniMax T2A",
      shortDesc: "海螺语音 speech-02，中文表现力出众",
      accent: "terracotta",
      baseUrl: "https://api.minimax.chat/v1/t2a_v2",
      model: "speech-02-hd",
      format: "mp3",
      lang: "zh-CN",
      groupId: "",
      hint: "需要同时填写 MiniMax API Key 与控制台账号的 GroupId，支持 speech-02-hd / speech-02-turbo。",
      sampleVoices: [
        { id: "female-shaonv", label: "少女音色", lang: "zh-CN" },
        { id: "male-qn-qingse", label: "青涩青年男声", lang: "zh-CN" },
        { id: "female-yujie", label: "御姐知性女声", lang: "zh-CN" },
        { id: "presenter_female", label: "新闻播音女声", lang: "zh-CN" }
      ]
    },
    {
      provider: "volcengine",
      name: "火山引擎 / 豆包语音",
      shortDesc: "字节豆包大模型语音，自然拟人",
      accent: "blue",
      baseUrl: "https://openspeech.bytedance.com/api/v1/tts",
      model: "volcano_tts",
      format: "mp3",
      lang: "zh-CN",
      appId: "",
      cluster: "volcano_tts",
      hint: "填入火山引擎语音合成 Access Token（API Key 栏）、AppID 与 Cluster（一般为 volcano_tts）。",
      sampleVoices: [
        { id: "BV700_V2_streaming", label: "灿灿 2.0", lang: "zh-CN" },
        { id: "BV001_streaming", label: "通用女声", lang: "zh-CN" },
        { id: "BV002_streaming", label: "通用男声", lang: "zh-CN" }
      ]
    },
    {
      provider: "gemini",
      name: "Google Gemini TTS",
      shortDesc: "Gemini 2.5 原生多模态音频输出",
      accent: "sage",
      baseUrl: "https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent",
      model: "gemini-2.5-flash-preview-tts",
      format: "wav",
      lang: "zh-CN",
      hint: "使用 Google AI Studio API Key，支持 Gemini 2.5 Flash/Pro TTS 原生多语言朗读（返回 PCM 自动封装 WAV）。",
      sampleVoices: [
        { id: "Kore", label: "Kore (清澈坚定)", lang: "zh-CN" },
        { id: "Puck", label: "Puck (轻快自然)", lang: "zh-CN" },
        { id: "Zephyr", label: "Zephyr (明亮温和)", lang: "zh-CN" },
        { id: "Aoede", label: "Aoede (抒情细腻)", lang: "zh-CN" }
      ]
    },
    {
      provider: "custom-rest",
      name: "通用自定义 REST API",
      shortDesc: "自由定义 Method / Headers / Body / 响应解析",
      accent: "sage",
      baseUrl: "https://your-tts-server.example.com/tts",
      model: "default",
      format: "mp3",
      lang: "zh-CN",
      method: "POST",
      headersJson: '{\n  "Authorization": "Bearer {{apiKey}}",\n  "Content-Type": "application/json"\n}',
      bodyTemplate: '{\n  "text": "{{text}}",\n  "voice": "{{voice}}",\n  "model": "{{model}}",\n  "speed": {{speed}},\n  "format": "{{format}}"\n}',
      responseType: "audio",
      responsePath: "data.audio",
      audioMime: "audio/mpeg",
      hint: "适用于任何私有部署或第三方 HTTP TTS API。支持 {{text}}、{{voice}}、{{model}}、{{speed}}、{{lang}}、{{format}}、{{apiKey}} 模板替换。",
      sampleVoices: [
        { id: "default", label: "默认音色", lang: "zh-CN" }
      ]
    }
  ];

  // Merge window.CUSTOM_TTS_PRESETS (whether Array or Map) with rich fallback metadata
  function getProviderPresets() {
    const fallbackMap = new Map(FALLBACK_TTS_PRESETS.map(p => [p.provider, p]));
    const extRaw = typeof window !== "undefined" ? window.CUSTOM_TTS_PRESETS : null;
    if (!extRaw) return FALLBACK_TTS_PRESETS.slice().sort((a, b) => Number(b.provider === "dashscope") - Number(a.provider === "dashscope"));

    const extList = Array.isArray(extRaw)
      ? extRaw
      : Object.entries(extRaw).map(([key, val]) => Object.assign({ provider: key }, val));

    const merged = [];
    const seen = new Set();

    for (const item of extList) {
      if (!item) continue;
      const provider = item.provider || item.id || item.key;
      if (!provider || seen.has(provider)) continue;
      seen.add(provider);
      const fb = fallbackMap.get(provider) || {};
      const rawVoices = item.sampleVoices || item.voices || fb.sampleVoices || [];
      const sampleVoices = rawVoices.map(v => typeof v === "string"
        ? { id: v, label: v, lang: item.lang || fb.lang || "zh-CN" }
        : { id: v.id || v.voice || "", label: v.label || v.name || v.id || "", lang: v.lang || item.lang || fb.lang || "zh-CN" }
      ).filter(v => v.id);

      merged.push({
        provider,
        name: item.name || item.label || fb.name || provider,
        shortDesc: item.shortDesc || item.summary || fb.shortDesc || item.description || "",
        accent: item.accent || fb.accent || "terracotta",
        baseUrl: item.defaultBaseUrl || item.baseUrl || item.url || fb.baseUrl || "",
        model: item.defaultModel != null ? item.defaultModel : (item.model != null ? item.model : (fb.model || "")),
        defaultVoice: item.defaultVoice || fb.defaultVoice || "",
        format: item.defaultFormat || item.format || fb.format || "mp3",
        lang: item.defaultLang || item.lang || fb.lang || "zh-CN",
        region: item.defaultRegion || item.region || fb.region || "",
        groupId: item.defaultGroupId || item.groupId || fb.groupId || "",
        appId: item.defaultAppId || item.appId || fb.appId || "",
        cluster: item.defaultCluster || item.cluster || fb.cluster || "",
        method: item.defaultMethod || item.method || fb.method || "POST",
        headersJson: item.defaultHeadersJson || item.headersJson || fb.headersJson || "",
        bodyTemplate: item.defaultBodyTemplate || item.bodyTemplate || fb.bodyTemplate || "",
        responseType: item.defaultResponseType || item.responseType || fb.responseType || "audio",
        responsePath: item.defaultResponsePath || item.responsePath || fb.responsePath || "",
        audioMime: item.defaultAudioMime || item.audioMime || fb.audioMime || "audio/mpeg",
        hint: item.hint || item.setupHint || item.description || fb.hint || "",
        docsUrl: item.docsUrl || "",
        sampleVoices
      });
    }

    // Include any fallback providers not yet present in external presets
    for (const fb of FALLBACK_TTS_PRESETS) {
      if (!seen.has(fb.provider)) merged.push(fb);
    }
    return merged.sort((a, b) => Number(b.provider === "dashscope") - Number(a.provider === "dashscope"));
  }

  function findPreset(provider) {
    const presets = getProviderPresets();
    return presets.find(p => p.provider === provider) || presets[0];
  }

  function isCustomVoiceObj(voice) {
    if (!voice) return false;
    if (typeof isCustomApiVoice === "function") return isCustomApiVoice(voice);
    return Boolean(voice.isCustomApi || /^CustomAPI \[/.test(voice.voiceName || ""));
  }

  function buildCustomVoiceName(profile, entry) {
    const label = (entry && (entry.label || entry.id)) || profile.voiceLabel || profile.voice || "default";
    return "CustomAPI [" + (profile.name || profile.provider) + "] " + label;
  }

  function getProfileVoices(profile) {
    if (Array.isArray(profile.voices) && profile.voices.length) {
      return profile.voices.filter(v => v && v.id);
    }
    if (profile.voice) {
      return [{ id: profile.voice, label: profile.voiceLabel || profile.voice, lang: profile.lang || "zh-CN" }];
    }
    return [];
  }

  // ========================================================================
  // State for Studio Tabs & Custom TTS Editor
  // ========================================================================

  let cachedCustomProfiles = [];
  let cachedCurrentVoiceName = "";
  let cachedImmersiveSettings = cloneImmersive(DEFAULT_IMMERSIVE_SETTINGS);
  let editingProfileId = null;
  let lastFocusedRestField = null;
  let activeAuditionAudio = null;

  function cloneImmersive(src) {
    const base = Object.assign({}, DEFAULT_IMMERSIVE_SETTINGS, src || {});
    base.siteRules = Object.assign({}, (src && src.siteRules) || {});
    base.shortcuts = Object.assign({}, DEFAULT_IMMERSIVE_SETTINGS.shortcuts, (src && src.shortcuts) || {});
    return base;
  }

  // ========================================================================
  // 1. i18n, Close Button, Tabs & Navigation
  // ========================================================================

  domReadyPromise.then(() => {
    setI18nText();

    if (queryString.referer) {
      $("button.close").show().click(() => history.back());
    }

    initStudioTabs();
    initThemeControls();
    $("#btn-configure-api").click(() => { location.hash = "custom-tts"; });
    initCustomTtsStudio();
    initImmersiveStudio();
    initExtractionStudio();
    initAppearanceStudio();
  });

  function initStudioTabs() {
    const validTabs = ["voice", "custom-tts", "immersive", "extraction", "appearance"];

    function activateTab(tabId, updateHash) {
      const target = validTabs.includes(tabId) ? tabId : "voice";
      $(".ra-nav-item").each(function() {
        const active = $(this).data("tab") === target;
        $(this).toggleClass("is-active", active).attr("aria-selected", String(active));
      });
      $(".ra-panel").each(function() {
        const active = this.id === "panel-" + target;
        $(this).toggleClass("is-active", active).prop("hidden", !active);
      });
      if (updateHash && history.replaceState) {
        history.replaceState(null, "", "#" + target);
      }
      window.scrollTo({ top: 0, behavior: "instant" });
    }

    $(".ra-nav-item").click(function() {
      activateTab($(this).data("tab"), true);
    });

    $("#btn-goto-custom-tts").click(() => activateTab("custom-tts", true));

    const initialHash = (location.hash || "").replace(/^#/, "");
    if (validTabs.includes(initialHash)) {
      activateTab(initialHash, false);
    }

    window.addEventListener("hashchange", () => {
      const h = (location.hash || "").replace(/^#/, "");
      if (validTabs.includes(h)) activateTab(h, false);
    });
  }

  function initThemeControls() {
    function syncThemeButtons(mode) {
      const m = mode || (window.raTheme ? window.raTheme.getMode() : "system");
      $("#sidebar-theme-switcher button[data-theme-mode]").each(function() {
        $(this).toggleClass("is-active", $(this).data("themeMode") === m);
      });
      $("#appearance-theme-picker button[data-theme-mode]").each(function() {
        $(this).toggleClass("is-active", $(this).data("themeMode") === m);
      });
    }

    if (window.raTheme && window.raTheme.subscribe) {
      window.raTheme.subscribe(({ mode }) => syncThemeButtons(mode));
    } else {
      syncThemeButtons("system");
    }

    $(document).on("click", "[data-theme-mode]", function() {
      const mode = $(this).data("themeMode");
      if (window.raTheme) window.raTheme.setMode(mode);
      else updateSettings({ themeMode: mode, darkMode: mode === "dark" });
      syncThemeButtons(mode);
      showConfirmation();
    });
  }

  // ========================================================================
  // 2. Hotkeys, Voice Selector, Rate/Pitch/Volume, Test
  // ========================================================================

  domReadyPromise.then(() => {
    $("#hotkeys-link").click(function() {
      brapi.tabs.create({ url: getHotkeySettingsUrl() });
    });

    initSettingInfoPopup("voice-info-button", "voice-info", "voices", "options_voice_information");
    initSettingInfoPopup("rate-info-button", "rate-warning", "rate", "options_rate_information");

    $("#voices").change(function() {
      var voiceName = $(this).val();
      if (voiceName == "@languages") brapi.tabs.create({ url: "languages.html" });
      else if (voiceName == "@natural") brapi.tabs.create({ url: "natural-voices.html" });
      else if (voiceName == "@api") location.hash = "custom-tts";
      else updateSettings({ voiceName });
    });

    $("#languages-edit-button").click(function() {
      brapi.tabs.create({ url: "languages.html" });
    });
  });

  // Voices population (includes Custom API optgroup seamlessly!)
  const voicesPopulatedObservable = rxjs.combineLatest([
    voices$,
    observeSetting("languages"),
    observeSetting("customTtsProfiles"),
    brapi.i18n.getAcceptLanguages().catch(err => { console.error(err); return []; }),
    domReadyPromise
  ]).pipe(
    rxjs.tap(([voices, languages, customProfiles, acceptLangs]) => {
      cachedCustomProfiles = Array.isArray(customProfiles) ? customProfiles : [];
      populateVoices(voices, { languages, customProfiles: cachedCustomProfiles }, acceptLangs);
      renderCustomTtsProfilesList();
    }),
    rxjs.share()
  );



  rxjs.combineLatest([observeSetting("voiceName"), voicesPopulatedObservable])
    .subscribe(([voiceName]) => {
      cachedCurrentVoiceName = voiceName || "";
      $("#voices").val(voiceName || "");
      renderCustomTtsProfilesList();
    });

  // Rate slider & quick presets
  const rateSliderPromise = domReadyPromise.then(() => {
    const slider = createSlider($("#rate").get(0), {
      onSlideChange(value) {
        const rate = Math.pow($("#rate").data("pow"), value);
        updateRateVisual(Number(rate.toFixed(2)));
      },
      onChange(value) {
        const rate = Math.pow($("#rate").data("pow"), value);
        const rounded = Number(rate.toFixed(3));
        updateRateVisual(rounded);
        savePlaybackRate(rounded).catch(handleError);
      }
    });

    $("#rate-edit-button").click(function() {
      $("#rate, #rate-input-div").toggle();
      if ($("#rate-input-div").is(":visible")) $("#rate-input").focus().select();
    });

    $("#rate-input").change(function() {
      var val = $(this).val().trim();
      if (isNaN(val) || val === "") $(this).val(1);
      else if (val < 0.1) $(this).val(0.1);
      else if (val > 10) $(this).val(10);
      const num = Number($(this).val());
      updateRateVisual(num);
      savePlaybackRate(num).catch(handleError);
    });

    $("#rate-presets").on("click", "button[data-rate]", function() {
      const rate = Number($(this).data("rate"));
      if (!Number.isFinite(rate)) return;
      slider.setValue(Math.log(rate) / Math.log($("#rate").data("pow")));
      $("#rate-input").val(rate);
      updateRateVisual(rate);
      savePlaybackRate(rate).catch(handleError);
    });

    return slider;
  });

  function updateRateVisual(rate) {
    const val = Number(rate || defaults.rate);
    $("#rate-display-value").text(val.toFixed(2).replace(/\.00$/, ".0") + "×");
    $("#rate-presets button[data-rate]").each(function() {
      const preset = Number($(this).data("rate"));
      $(this).toggleClass("is-active", Math.abs(preset - val) < 0.02);
    });
  }

  async function savePlaybackRate(rate) {
    const key = "rate" + ($("#voices").val() || "");
    if (await getSetting(key) === rate) return;
    await bgPageInvoke("stop").catch(() => "OK");
    await updateSetting(key, rate);
  }

  const rateObservable = observeSetting("voiceName").pipe(
    rxjs.switchMap(voiceName => observeSetting("rate" + (voiceName || ""))),
    rxjs.share()
  );

  rxjs.combineLatest([rateObservable, rateSliderPromise])
    .subscribe(([rate, slider]) => {
      const effectiveRate = rate || defaults.rate;
      slider.setValue(Math.log(effectiveRate) / Math.log($("#rate").data("pow")));
      $("#rate-input").val(effectiveRate);
      updateRateVisual(effectiveRate);
    });

  rxjs.combineLatest([observeSetting("voiceName"), rateObservable, domReadyPromise])
    .subscribe(([voiceName, rate]) => {
      document.getElementById("rate-info-button").hidden = !((!voiceName || isNativeVoice({ voiceName })) && rate > 2);
      document.getElementById("rate-warning").hidden = true;
      document.getElementById("rate-info-button").setAttribute("aria-expanded", "false");
    });

  // Pitch slider
  const pitchSliderPromise = domReadyPromise.then(() => {
    return createSlider($("#pitch").get(0), {
      onSlideChange(value) {
        $("#pitch-display-value").text(Number(value).toFixed(2));
      },
      onChange(value) {
        const rounded = Number(value.toFixed(2));
        $("#pitch-display-value").text(rounded.toFixed(2));
        updateSettings({ pitch: rounded });
      }
    });
  });

  rxjs.combineLatest([observeSetting("pitch"), pitchSliderPromise])
    .subscribe(([pitch, slider]) => {
      const val = pitch != null ? pitch : defaults.pitch;
      slider.setValue(val);
      $("#pitch-display-value").text(Number(val).toFixed(2));
    });

  // Volume slider
  const volumeSliderPromise = domReadyPromise.then(() => {
    return createSlider($("#volume").get(0), {
      onSlideChange(value) {
        $("#volume-display-value").text(Math.round(value * 100) + "%");
      },
      onChange(value) {
        const rounded = Number(value.toFixed(2));
        $("#volume-display-value").text(Math.round(rounded * 100) + "%");
        updateSettings({ volume: rounded });
      }
    });
  });

  rxjs.combineLatest([observeSetting("volume"), volumeSliderPromise])
    .subscribe(([volume, slider]) => {
      const val = volume != null ? volume : defaults.volume;
      slider.setValue(val);
      $("#volume-display-value").text(Math.round(val * 100) + "%");
    });

  // audioPlayback
  Promise.all([brapi.storage.local.get(["useEmbeddedPlayer"]), domReadyPromise])
    .then(([settings]) => {
      $("#audio-playback").change(function() {
        updateSettings({ useEmbeddedPlayer: JSON.parse($(this).val()) });
        brapi.runtime.sendMessage({ dest: "player", method: "close" }).catch(() => "OK");
      });
      $(".audio-playback-visible").toggle(Boolean(settings.useEmbeddedPlayer));
    });

  rxjs.combineLatest([observeSetting("useEmbeddedPlayer"), domReadyPromise])
    .subscribe(([useEmbeddedPlayer]) => {
      $("#audio-playback").val(useEmbeddedPlayer ? "true" : "false");
    });

  // Voice Test
  const demoSpeech = {
    get(lang) {
      return Promise.resolve({text: lang && lang.startsWith("zh")
        ? "你好，这是无障碍听读的语音测试。随时为你朗读网页内容。"
        : "Welcome to accessible listening. This is a voice test."});
    }
  };

  const voiceTestSubject = new rxjs.Subject();
  rxjs.defer(() => domReadyPromise).pipe(
    rxjs.exhaustMap(() =>
      voiceTestSubject.pipe(
        rxjs.switchScan(({ state }) =>
          rxjs.iif(
            () => state == "STOPPED",
            rxjs.defer(() => voices$.pipe(rxjs.take(1))).pipe(
              rxjs.exhaustMap(voices => {
                const voiceName = $("#voices").val();
                const voice = voiceName && findVoiceByName(voices, voiceName);
                const { lang } = parseLang(voice && getFirstLanguage(voice) || "zh-CN");
                return rxjs.defer(() => demoSpeech.get(lang)).pipe(
                  rxjs.exhaustMap(({ text }) => bgPageInvoke("playText", [text, { lang }]))
                );
              }),
              rxjs.exhaustMap(() =>
                rxjs.timer(100, 500).pipe(
                  rxjs.exhaustMap(() => bgPageInvoke("getPlaybackState")),
                  rxjs.takeWhile(({ state }) => state != "STOPPED", true)
                )
              )
            ),
            rxjs.defer(() => bgPageInvoke("stop")).pipe(
              rxjs.map(() => ({ state: "STOPPED" }))
            )
          ),
          { state: "STOPPED" }
        ),
        rxjs.startWith({ state: "STOPPED" })
      )
    )
  ).subscribe({
    next({ state, playbackError }) {
      $("#test-voice .spinner").toggle(state == "LOADING");
      $("#test-voice [data-i18n]").text(
        brapi.i18n.getMessage(state == "STOPPED" ? "options_test_button" : "options_stop_button")
      );
      if (state == "STOPPED" && playbackError) handleError(playbackError);
      else $("#status").parent().hide();
    },
    error: handleError
  });

  domReadyPromise.then(() => {
    $("#test-voice").click(() => voiceTestSubject.next());
    $("#reset").click(function() {
      bgPageInvoke("stop").catch(() => "OK");
      clearSettings();
    });
    $("#status").parent().hide();
  });

  settingsChange$.subscribe(changes => {
    showConfirmation();
    if (Object.keys(changes).some(key =>
      ["voiceName", "pitch", "volume", "wordReplacements", "preferredVoices"].includes(key)
      && JSON.stringify(changes[key].oldValue) != JSON.stringify(changes[key].newValue)
    )) {
      bgPageInvoke("stop").catch(() => "OK");
    }
  });

  function populateVoices(allVoices, settings, acceptLangs) {
    const $voices = $("#voices").empty();
    $("<option>").val("").text("自动选择语音 (Auto select)").appendTo($voices);

    // Ensure custom API profiles appear even if voices$ hasn't emitted them yet
    const mergedVoices = Array.isArray(allVoices) ? allVoices.slice() : [];
    const existingNames = new Set(mergedVoices.map(v => v && v.voiceName));
    for (const profile of (settings.customProfiles || [])) {
      if (!profile || profile.enabled === false) continue;
      for (const entry of getProfileVoices(profile)) {
        const vn = buildCustomVoiceName(profile, entry);
        if (!existingNames.has(vn)) {
          existingNames.add(vn);
          mergedVoices.push({
            voiceName: vn,
            lang: entry.lang || profile.lang || "zh-CN",
            langs: [entry.lang || profile.lang || "zh-CN", "en-US"],
            isCustomApi: true,
            customProfileId: profile.id,
            customVoiceId: entry.id,
            provider: profile.provider,
            remote: true
          });
        }
      }
    }

    var selectedLangs = immediate(() => {
      if (settings.languages) return settings.languages.split(",");
      if (settings.languages == "") return null;
      const accept = new Set(acceptLangs.map(x => x.split("-", 1)[0]));
      const langs = Object.keys(groupVoicesByLang(mergedVoices)).filter(x => accept.has(x));
      return langs.length ? langs : null;
    });

    var voices = !selectedLangs ? mergedVoices : mergedVoices.filter(function(voice) {
      const voiceLanguages = getVoiceLanguages(voice);
      return !voiceLanguages
        || voiceLanguages.map(parseLang).some(({ lang }) => selectedLangs.includes(lang))
        || isCustomVoiceObj(voice);
    });

    var groups = Object.assign({
      customApi: [],
      offline: [],
      standard: [],
    }, voices.groupBy(function(voice) {
      if (isCustomVoiceObj(voice)) return "customApi";
      if (isOfflineVoice(voice)) return "offline";
      return "standard";
    }));

    for (var name in groups) groups[name].sort(voiceSorter);

    // Custom TTS API group (featured near the top when configured!)
    if (groups.customApi.length) {
      const customApiGroup = $("<optgroup>")
        .attr("label", "自定义 TTS API 语音")
        .appendTo($voices);
      for (const voice of groups.customApi) {
        $("<option>").val(voice.voiceName).text(voice.voiceName).appendTo(customApiGroup);
      }
    }

    // Offline voices
    const offline = $("<optgroup>")
      .attr("label", brapi.i18n.getMessage("options_voicegroup_offline") || "离线语音")
      .appendTo($voices);
    for (const voice of groups.offline) {
      $("<option>").val(voice.voiceName).text(voice.voiceName).appendTo(offline);
    }
    if (canEnableGoogleNaturalVoices()) {
      $("<option>")
        .val("@natural")
        .text("✨ " + (brapi.i18n.getMessage("options_enable_natural_voices") || "Enable Google Natural voices..."))
        .appendTo(offline);
    }

    // Standard voices
    const standard = $("<optgroup>")
      .attr("label", brapi.i18n.getMessage("options_voicegroup_standard") || "标准语音")
      .appendTo($voices);
    for (const voice of groups.standard) {
      $("<option>").val(voice.voiceName).text(voice.voiceName).appendTo(standard);
    }

    // API and language configuration
    const additional = $("<optgroup>")
      .attr("label", brapi.i18n.getMessage("options_voicegroup_additional") || "更多语音")
      .appendTo($voices);
    $("<option>").val("@languages").text(brapi.i18n.getMessage("options_add_more_languages") || "添加更多语言").appendTo(additional);
    $("<option>").val("@api").text("配置自定义 TTS API…").appendTo(additional);
  }

  function canEnableGoogleNaturalVoices() {
    return isGoogleChrome() && !isChromeOS();
  }

  function voiceSorter(a, b) {
    return (a.extensionId || "").localeCompare(b.extensionId || "")
      || a.voiceName.localeCompare(b.voiceName);
  }

  // ========================================================================
  // 3. Tab 2: Custom TTS API Studio
  // ========================================================================

  function initCustomTtsStudio() {
    renderPresetGallery();
    populateEditorProviderSelect();

    $("#btn-add-blank-profile").click(() => openProfileEditor(null, "openai-compatible"));
    $("#btn-close-editor, #btn-cancel-editor").click(closeProfileEditor);
    $("#custom-tts-editor-backdrop").click(function(e) {
      if (e.target === this) closeProfileEditor();
    });

    document.addEventListener("keydown", e => {
      if (e.key === "Escape" && !$("#custom-tts-editor-backdrop").prop("hidden")) {
        closeProfileEditor();
      }
    });

    $("#ed-provider").change(function() {
      const provider = $(this).val();
      applyProviderFieldsVisibility(provider);
      // For brand-new profiles, conveniently auto-populate preset defaults when switching provider
      if (!editingProfileId) {
        const preset = findPreset(provider);
        fillEditorFromPreset(preset);
      } else {
        const preset = findPreset(provider);
        renderEditorHintAndSamples(preset);
      }
    });

    $("#btn-toggle-apikey").click(() => {
      const $inp = $("#ed-api-key");
      $inp.attr("type", $inp.attr("type") === "password" ? "text" : "password");
    });

    $("#btn-add-voice-row").click(() => {
      appendVoiceEditorRow({ id: "", label: "", lang: $("#ed-lang").val() || "zh-CN" });
    });

    $("#ed-rest-headers, #ed-rest-body").on("focus", function() {
      lastFocusedRestField = this;
    });

    $("#ed-placeholder-chips").on("click", "button[data-token]", function() {
      const token = $(this).data("token");
      const target = lastFocusedRestField || document.getElementById("ed-rest-body");
      if (!target) return;
      const start = target.selectionStart != null ? target.selectionStart : target.value.length;
      const end = target.selectionEnd != null ? target.selectionEnd : target.value.length;
      target.value = target.value.slice(0, start) + token + target.value.slice(end);
      target.focus();
      target.setSelectionRange(start + token.length, start + token.length);
    });

    $("#ed-rest-response-type").change(updateRestPathVisibility);

    $("#ed-extra-params").on("input", validateExtraParamsJson);

    $("#btn-editor-test").click(async () => {
      const draft = readEditorDraft();
      if (!draft.ok) {
        showEditorTestResult("is-error", draft.error);
        return;
      }
      const sampleText = $("#ed-test-text").val().trim() || "你好，这是 无障碍听读 的语音试听测试。";
      await runProfileAudition(draft.profile, sampleText, (cls, msg) => showEditorTestResult(cls, msg));
    });

    $("#btn-save-editor").click(saveEditorProfile);
  }

  function renderPresetGallery() {
    const presets = getProviderPresets();
    const $grid = $("#custom-tts-presets").empty();
    for (const preset of presets) {
      const $card = $("<button type='button' class='ra-preset-card'>").appendTo($grid);
      $card.append(
        $("<div class='ra-preset-head'>").append(
          $("<span class='ra-field-label-row'>").append(
            $("<span>").addClass("ra-preset-dot accent-" + (preset.accent || "terracotta")),
            $("<span class='ra-preset-name'>").text(preset.name)
          ),
          $("<span class='ra-preset-add'>").text("+ 添加")
        ),
        preset.model ? $("<span class='ra-preset-model'>").text(preset.model) : null,
        $("<span class='ra-preset-desc'>").text(preset.shortDesc || "")
      );
      $card.click(() => openProfileEditor(null, preset.provider));
    }
  }

  function populateEditorProviderSelect() {
    const $sel = $("#ed-provider").empty();
    for (const preset of getProviderPresets()) {
      $("<option>").val(preset.provider).text(preset.name).appendTo($sel);
    }
  }

  function renderCustomTtsProfilesList() {
    const $list = $("#custom-tts-list");
    if (!$list.length) return;
    $list.empty();

    const enabledCount = cachedCustomProfiles.filter(p => p && p.enabled !== false).length;
    const $badge = $("#nav-custom-tts-count");
    if (enabledCount > 0) $badge.text(enabledCount).prop("hidden", false);
    else $badge.prop("hidden", true);

    if (!cachedCustomProfiles.length) {
      $list.append(
        $("<div class='ra-empty-state'>").append(
          $("<strong>").text("尚未配置自定义 TTS API"),
          $("<p>").text("从下方选择一个主流服务商模板，或点击右上角「新建配置」接入任意兼容接口。")
        )
      );
      return;
    }

    for (const profile of cachedCustomProfiles) {
      const preset = findPreset(profile.provider);
      const voices = getProfileVoices(profile);
      const isEnabled = profile.enabled !== false;
      const isAnyVoiceActive = voices.some(v => buildCustomVoiceName(profile, v) === cachedCurrentVoiceName);

      let hostLabel = profile.baseUrl || "";
      try {
        const sanitizedUrl = String(profile.baseUrl || "")
          .replace(/\{\{?region\}?\}/g, profile.region || "region")
          .replace(/\{\{?model\}?\}/g, profile.model || "model");
        hostLabel = new URL(sanitizedUrl).host;
      } catch (err) {
        // Keep raw baseUrl if template
      }

      const $card = $("<div class='ra-profile-card'>")
        .toggleClass("is-active-voice", isAnyVoiceActive)
        .toggleClass("is-disabled", !isEnabled)
        .appendTo($list);

      // Top row
      const $switchInput = $("<input type='checkbox'>").prop("checked", isEnabled);
      $switchInput.change(async function() {
        await updateProfileEnabled(profile.id, this.checked);
      });

      const $titleRow = $("<div class='ra-profile-title-row'>").append(
        $("<span class='ra-profile-name'>").text(profile.name || preset.name),
        $("<span class='ra-badge ra-badge-blue'>").text(preset.name),
        isAnyVoiceActive ? $("<span class='ra-badge ra-badge-accent'>").text("当前使用中") : null
      );

      const $metaRow = $("<div class='ra-profile-meta'>").append(
        profile.model ? $("<span>").append("模型：", $("<code>").text(profile.model)) : null,
        hostLabel ? $("<span>").append("节点：", $("<code>").text(hostLabel)) : null,
        $("<span>").text("格式：" + (profile.format || "mp3").toUpperCase())
      );

      $card.append(
        $("<div class='ra-profile-top'>").append(
          $("<div class='ra-profile-info'>").append($titleRow, $metaRow),
          $("<label class='ra-switch' title='启用或停用此语音源'>").append(
            $switchInput,
            $("<span class='ra-switch-track'>")
          )
        )
      );

      // Voice chips
      if (voices.length) {
        const $chips = $("<div class='ra-profile-voices'>").appendTo($card);
        for (const entry of voices) {
          const fullVoiceName = buildCustomVoiceName(profile, entry);
          const selected = fullVoiceName === cachedCurrentVoiceName;
          $("<button type='button' class='ra-voice-chip'>")
            .toggleClass("is-selected", selected)
            .text((selected ? "✓ " : "") + (entry.label || entry.id))
            .attr("title", "点击设为当前朗读语音：" + fullVoiceName)
            .click(() => activateCustomProfileVoice(profile, entry))
            .appendTo($chips);
        }
      }

      // Inline test feedback slot
      const $testStatus = $("<div class='ra-test-result' hidden>").appendTo($card);

      // Actions bar
      const $useBtn = $("<button type='button' class='ra-btn ra-btn-sm'>")
        .toggleClass("ra-btn-soft", !isAnyVoiceActive)
        .text(isAnyVoiceActive ? "✓ 已设为当前语音" : "设为当前语音")
        .click(() => activateCustomProfileVoice(profile, voices[0]));

      const $testBtn = $("<button type='button' class='ra-btn ra-btn-sm'>")
        .text("在线试听测试")
        .click(async () => {
          $testBtn.prop("disabled", true);
          try {
            await runProfileAudition(
              profile,
              "你好，这是 无障碍听读 的语音试听测试。Welcome to accessible listening.",
              (cls, msg) => {
                $testStatus.attr("class", "ra-test-result " + cls).text(msg).prop("hidden", false);
              }
            );
          } finally {
            $testBtn.prop("disabled", false);
          }
        });

      const $editBtn = $("<button type='button' class='ra-btn ra-btn-ghost ra-btn-sm'>")
        .text("编辑")
        .click(() => openProfileEditor(profile, profile.provider));

      const $dupBtn = $("<button type='button' class='ra-btn ra-btn-ghost ra-btn-sm'>")
        .text("复制")
        .click(() => duplicateProfile(profile));

      const $delBtn = $("<button type='button' class='ra-btn ra-btn-danger ra-btn-sm'>")
        .text("删除")
        .click(() => deleteProfile(profile));

      $card.append(
        $("<div class='ra-profile-actions'>").append(
          $("<div class='ra-profile-actions-left'>").append($useBtn, $testBtn),
          $("<div class='ra-profile-actions-right'>").append($editBtn, $dupBtn, $delBtn)
        )
      );
    }
  }

  async function activateCustomProfileVoice(profile, entry) {
    if (!profile) return;
    if (profile.enabled === false) {
      await updateProfileEnabled(profile.id, true);
    }
    const targetVoice = entry || getProfileVoices(profile)[0];
    if (!targetVoice) return;
    const fullVoiceName = buildCustomVoiceName(profile, targetVoice);
    await updateSettings({ voiceName: fullVoiceName });
    showConfirmation();
  }

  async function updateProfileEnabled(id, enabled) {
    const next = cachedCustomProfiles.map(p => p.id === id ? Object.assign({}, p, { enabled }) : p);
    cachedCustomProfiles = next;
    await updateSettings({ customTtsProfiles: next });
    renderCustomTtsProfilesList();
  }

  async function duplicateProfile(profile) {
    const copy = JSON.parse(JSON.stringify(profile));
    copy.id = "custom_" + Date.now() + "_" + Math.random().toString(36).slice(2, 7);
    copy.name = (profile.name || "自定义语音") + " 副本";
    const next = cachedCustomProfiles.concat([copy]);
    cachedCustomProfiles = next;
    await updateSettings({ customTtsProfiles: next });
    renderCustomTtsProfilesList();
  }

  async function deleteProfile(profile) {
    if (!confirm("确定删除自定义语音配置「" + (profile.name || profile.provider) + "」吗？")) return;
    const next = cachedCustomProfiles.filter(p => p.id !== profile.id);
    cachedCustomProfiles = next;
    await updateSettings({ customTtsProfiles: next });
    renderCustomTtsProfilesList();
  }

  async function runProfileAudition(profile, sampleText, setStatus) {
    stopActiveAudition();
    setStatus("is-loading", "正在连接接口并合成测试音频…");
    const startedAt = performance.now();

    try {
      let res;
      try {
        res = await bgPageInvoke("testCustomTtsProfile", [profile, sampleText]);
      } catch (ipcErr) {
        // Fallback if window.customApiTtsEngine.synthesizeProfile is directly available
        if (window.customApiTtsEngine && typeof window.customApiTtsEngine.synthesizeProfile === "function") {
          res = await window.customApiTtsEngine.synthesizeProfile(profile, sampleText, {});
        } else {
          throw ipcErr;
        }
      }

      if (!res || res.error || res.ok === false) {
        const msg = (res && (res.error && res.error.message || res.error || res.message)) || "合成接口返回未知错误";
        setStatus("is-error", "试听失败：" + msg);
        return;
      }

      const latency = res.latencyMs != null ? Math.round(res.latencyMs) : Math.round(performance.now() - startedAt);
      const audioSrc = res.dataUrl || res.url;

      if (audioSrc) {
        const audio = new Audio(audioSrc);
        activeAuditionAudio = audio;
        audio.onended = () => {
          if (activeAuditionAudio === audio) activeAuditionAudio = null;
        };
        audio.onerror = () => {
          setStatus("is-error", "音频已返回（" + latency + "ms），但浏览器解码播放失败，请检查音频格式或 MIME 设置。");
        };
        await audio.play();
        setStatus("is-ok", "✓ 试听播放中 · 耗时 " + latency + " ms" + (res.contentType ? " (" + res.contentType + ")" : ""));
      } else {
        setStatus("is-ok", "✓ 接口测试成功 · 耗时 " + latency + " ms");
      }
    } catch (err) {
      setStatus("is-error", "试听失败：" + (err && err.message ? err.message : String(err)));
    }
  }

  function stopActiveAudition() {
    if (activeAuditionAudio) {
      try {
        activeAuditionAudio.pause();
        activeAuditionAudio.src = "";
      } catch (err) {}
      activeAuditionAudio = null;
    }
  }

  function openProfileEditor(profile, defaultProvider) {
    stopActiveAudition();
    editingProfileId = profile ? profile.id : null;
    const provider = (profile && profile.provider) || defaultProvider || "openai";
    const preset = findPreset(provider);

    $("#editor-modal-title").text(profile ? "编辑自定义 TTS 配置" : "新建自定义 TTS 配置");
    $("#editor-provider-eyebrow").text(preset.name.toUpperCase());
    $("#ed-provider").val(provider);
    $("#ed-api-key").attr("type", "password");
    $("#ed-test-result").prop("hidden", true).text("");
    lastFocusedRestField = null;

    if (profile) {
      $("#ed-name").val(profile.name || "");
      $("#ed-base-url").val(profile.baseUrl || "");
      $("#ed-api-key").val(profile.apiKey || "");
      $("#ed-model").val(profile.model || "");
      $("#ed-format").val(profile.format || "mp3");
      $("#ed-speed").val(profile.speed != null ? profile.speed : 1);
      $("#ed-lang").val(profile.lang || "zh-CN");
      $("#ed-region").val(profile.region || "");
      $("#ed-group-id").val(profile.groupId || "");
      $("#ed-app-id").val(profile.appId || "");
      $("#ed-cluster").val(profile.cluster || "volcano_tts");
      $("#ed-extra-params").val(profile.extraParamsJson || "");
      $("#ed-rest-method").val(profile.method || "POST");
      $("#ed-rest-response-type").val(profile.responseType || "audio");
      $("#ed-rest-response-path").val(profile.responsePath || "");
      $("#ed-rest-mime").val(profile.audioMime || "audio/mpeg");
      $("#ed-rest-headers").val(profile.headersJson || "");
      $("#ed-rest-body").val(profile.bodyTemplate || "");
      $("#ed-enabled").prop("checked", profile.enabled !== false);

      renderVoiceEditorRows(getProfileVoices(profile));
      renderEditorHintAndSamples(preset);
    } else {
      fillEditorFromPreset(preset);
      $("#ed-enabled").prop("checked", true);
    }

    applyProviderFieldsVisibility(provider);
    updateRestPathVisibility();
    validateExtraParamsJson();

    $("#custom-tts-editor-backdrop").prop("hidden", false);
    setTimeout(() => $("#ed-name").focus(), 40);
  }

  function fillEditorFromPreset(preset) {
    $("#editor-provider-eyebrow").text(preset.name.toUpperCase());
    $("#ed-name").val(preset.name);
    $("#ed-base-url").val(preset.baseUrl || "");
    $("#ed-api-key").val("");
    $("#ed-model").val(preset.model || "");
    $("#ed-format").val(preset.format || "mp3");
    $("#ed-speed").val(1);
    $("#ed-lang").val(preset.lang || "zh-CN");
    $("#ed-region").val(preset.region || "eastasia");
    $("#ed-group-id").val(preset.groupId || "");
    $("#ed-app-id").val(preset.appId || "");
    $("#ed-cluster").val(preset.cluster || "volcano_tts");
    $("#ed-extra-params").val("");
    $("#ed-rest-method").val(preset.method || "POST");
    $("#ed-rest-response-type").val(preset.responseType || "audio");
    $("#ed-rest-response-path").val(preset.responsePath || "data.audio");
    $("#ed-rest-mime").val(preset.audioMime || "audio/mpeg");
    $("#ed-rest-headers").val(preset.headersJson || "");
    $("#ed-rest-body").val(preset.bodyTemplate || "");

    const defaultEntry = preset.defaultVoice && preset.sampleVoices
      ? preset.sampleVoices.find(v => v.id === preset.defaultVoice)
      : null;
    const initialVoices = defaultEntry
      ? [defaultEntry]
      : (preset.sampleVoices && preset.sampleVoices.length
        ? [preset.sampleVoices[0]]
        : [{ id: "default", label: "默认音色", lang: preset.lang || "zh-CN" }]);
    renderVoiceEditorRows(initialVoices);
    renderEditorHintAndSamples(preset);
  }

  function renderEditorHintAndSamples(preset) {
    const $hint = $("#editor-provider-hint").empty();
    if (preset.hint) {
      $hint.append($("<span>").text(preset.hint));
      if (preset.docsUrl) {
        $hint.append(
          " ",
          $("<a target='_blank' rel='noopener'>").attr("href", preset.docsUrl).text("查看接口文档 ↗")
        );
      }
      $hint.prop("hidden", false);
    } else {
      $hint.prop("hidden", true);
    }

    const $samples = $("#ed-sample-voices").empty();
    if (preset.sampleVoices && preset.sampleVoices.length) {
      $samples.prop("hidden", false);
      $samples.append($("<span class='ra-card-sub' style='width:100%;margin:0 0 2px'>").text("快捷添加推荐音色："));
      for (const sv of preset.sampleVoices) {
        $("<button type='button'>")
          .text("+ " + (sv.label || sv.id))
          .attr("title", "ID: " + sv.id)
          .click(() => {
            // Avoid duplicate voice IDs in editor rows
            const existing = readVoiceEditorRows();
            if (existing.some(r => r.id === sv.id)) return;
            // Replace single blank row if present
            if (existing.length === 1 && !existing[0].id) {
              $("#ed-voices-rows").empty();
            }
            appendVoiceEditorRow(sv);
          })
          .appendTo($samples);
      }
    } else {
      $samples.prop("hidden", true);
    }
  }

  function applyProviderFieldsVisibility(provider) {
    $("#ed-extra-azure").prop("hidden", provider !== "azure");
    $("#ed-extra-minimax").prop("hidden", provider !== "minimax");
    $("#ed-extra-volcengine").prop("hidden", provider !== "volcengine");
    $("#ed-custom-rest-section").prop("hidden", provider !== "custom-rest");
  }

  function updateRestPathVisibility() {
    const rt = $("#ed-rest-response-type").val();
    $("#ed-rest-path-wrap").prop("hidden", rt === "audio");
  }

  function renderVoiceEditorRows(voices) {
    const $wrap = $("#ed-voices-rows").empty();
    const list = voices && voices.length ? voices : [{ id: "", label: "", lang: "zh-CN" }];
    for (const v of list) appendVoiceEditorRow(v);
  }

  function appendVoiceEditorRow(entry) {
    const $row = $("<div class='ra-voice-edit-row'>").appendTo("#ed-voices-rows");
    $("<input type='text' class='ra-input ra-mono ed-v-id' placeholder='Voice ID（必填）'>").val(entry.id || "").appendTo($row);
    $("<input type='text' class='ra-input ed-v-label' placeholder='显示名称（如 晓晓）'>").val(entry.label || "").appendTo($row);
    $("<input type='text' class='ra-input ra-mono ed-v-lang' placeholder='zh-CN'>").val(entry.lang || "zh-CN").appendTo($row);
    $("<button type='button' class='ra-btn ra-btn-ghost ra-btn-sm' title='移除音色'>")
      .text("移除")
      .click(() => {
        if ($("#ed-voices-rows .ra-voice-edit-row").length > 1) {
          $row.remove();
        } else {
          $row.find("input").val("");
        }
      })
      .appendTo($row);
  }

  function readVoiceEditorRows() {
    const rows = [];
    $("#ed-voices-rows .ra-voice-edit-row").each(function() {
      const id = $(this).find(".ed-v-id").val().trim();
      const label = $(this).find(".ed-v-label").val().trim();
      const lang = $(this).find(".ed-v-lang").val().trim() || "zh-CN";
      if (id) rows.push({ id, label: label || id, lang });
    });
    return rows;
  }

  function validateExtraParamsJson() {
    const raw = $("#ed-extra-params").val().trim();
    const $status = $("#ed-extra-json-status");
    if (!raw) {
      $status.text("").removeClass("is-valid is-invalid");
      return true;
    }
    try {
      const parsed = JSON.parse(raw);
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
        throw new Error("必须是 JSON 对象");
      }
      $status.text("JSON 有效").removeClass("is-invalid").addClass("is-valid");
      return true;
    } catch (err) {
      $status.text("JSON 语法有误：" + err.message).removeClass("is-valid").addClass("is-invalid");
      return false;
    }
  }

  function readEditorDraft() {
    const name = $("#ed-name").val().trim();
    const provider = $("#ed-provider").val();
    const baseUrl = $("#ed-base-url").val().trim();
    const apiKey = $("#ed-api-key").val().trim();
    const model = $("#ed-model").val().trim();
    const format = $("#ed-format").val() || "mp3";
    const speed = Number($("#ed-speed").val()) || 1;
    const lang = $("#ed-lang").val().trim() || "zh-CN";
    const voices = readVoiceEditorRows();

    if (!name) return { ok: false, error: "请填写配置名称。" };
    if (!baseUrl) return { ok: false, error: "请填写 API 接口地址 (Base URL)。" };
    if (!voices.length) return { ok: false, error: "请至少填写一个有效的音色 ID。" };
    if (!validateExtraParamsJson()) return { ok: false, error: "附加请求参数不是合法的 JSON 对象。" };

    if (provider === "azure" && !$("#ed-region").val().trim()) {
      return { ok: false, error: "Azure Speech 需要填写区域 (Region)，例如 eastasia。" };
    }
    if (provider === "minimax" && !$("#ed-group-id").val().trim()) {
      return { ok: false, error: "MiniMax T2A 需要填写 GroupId。" };
    }
    if (provider === "volcengine" && !$("#ed-app-id").val().trim()) {
      return { ok: false, error: "火山引擎语音需要填写 AppID。" };
    }

    const langsSet = new Set([lang, "en-US"]);
    voices.forEach(v => { if (v.lang) langsSet.add(v.lang); });

    const profile = {
      id: editingProfileId || ("custom_" + Date.now() + "_" + Math.random().toString(36).slice(2, 7)),
      name,
      provider,
      enabled: $("#ed-enabled").is(":checked"),
      baseUrl,
      apiKey,
      model,
      voice: voices[0].id,
      voiceLabel: voices[0].label,
      voices,
      lang,
      langs: Array.from(langsSet),
      speed,
      format,
      region: $("#ed-region").val().trim(),
      groupId: $("#ed-group-id").val().trim(),
      appId: $("#ed-app-id").val().trim(),
      cluster: $("#ed-cluster").val().trim() || "volcano_tts",
      extraParamsJson: $("#ed-extra-params").val().trim(),
      method: $("#ed-rest-method").val() || "POST",
      headersJson: $("#ed-rest-headers").val().trim(),
      bodyTemplate: $("#ed-rest-body").val().trim(),
      responseType: $("#ed-rest-response-type").val() || "audio",
      responsePath: $("#ed-rest-response-path").val().trim(),
      audioMime: $("#ed-rest-mime").val().trim() || "audio/mpeg"
    };

    return { ok: true, profile };
  }

  function showEditorTestResult(cls, msg) {
    $("#ed-test-result")
      .attr("class", "ra-test-result " + cls)
      .text(msg)
      .prop("hidden", false);
  }

  async function saveEditorProfile() {
    const draft = readEditorDraft();
    if (!draft.ok) {
      showEditorTestResult("is-error", draft.error);
      return;
    }

    const exists = cachedCustomProfiles.some(p => p.id === draft.profile.id);
    const next = exists
      ? cachedCustomProfiles.map(p => p.id === draft.profile.id ? draft.profile : p)
      : cachedCustomProfiles.concat([draft.profile]);

    cachedCustomProfiles = next;
    await updateSettings({ customTtsProfiles: next });
    renderCustomTtsProfilesList();
    closeProfileEditor();
    showConfirmation();
  }

  function closeProfileEditor() {
    stopActiveAudition();
    editingProfileId = null;
    $("#custom-tts-editor-backdrop").prop("hidden", true);
  }

  // ========================================================================
  // 4. Tab 3: Immersive Reading Settings
  // ========================================================================

  function initImmersiveStudio() {
    async function patchImmersive(patch) {
      const next = cloneImmersive(Object.assign({}, cachedImmersiveSettings, patch));
      cachedImmersiveSettings = next;
      renderImmersiveUi(next);
      const storageUpdate = { immersiveSettings: next };
      if ("skipCodeBlocks" in patch) {
        storageUpdate.skipCodeBlocks = Boolean(patch.skipCodeBlocks);
      }
      await updateSettings(storageUpdate);
    }

    $("#imm-enabled").change(function() { patchImmersive({ enabled: this.checked }); });
    $("#imm-auto-scroll").change(function() { patchImmersive({ autoScroll: this.checked }); });
    $("#imm-skip-code").change(function() { patchImmersive({ skipCodeBlocks: this.checked }); });
    $("#imm-mini-player").change(function() { patchImmersive({ miniPlayerEnabled: this.checked }); });
    $("#imm-progress").change(function() { patchImmersive({ showPageReadingProgress: this.checked }); });
    $("#imm-floating-ball").change(function() { patchImmersive({ floatingBallEnabled: this.checked }); });
    $("#imm-selection-popup").change(function() { patchImmersive({ selectionPopupEnabled: this.checked }); });
    $("#imm-ignore-inputs").change(function() { patchImmersive({ selectionIgnoreInputs: this.checked }); });

    $("#imm-paragraph-mode").on("click", "button[data-value]", function() {
      patchImmersive({ paragraphButtonMode: $(this).data("value") });
    });
    $("#imm-highlight-style").on("click", "button[data-value]", function() {
      patchImmersive({ highlightStyle: $(this).data("value") });
    });
    $("#imm-ball-side").on("click", "button[data-value]", function() {
      patchImmersive({ floatingBallSide: $(this).data("value") });
    });
    $("#imm-selection-trigger").on("click", "button[data-value]", function() {
      patchImmersive({ selectionTriggerMode: $(this).data("value") });
    });

    // Interactive shortcut recorder
    $(".ra-shortcut-input").on("keydown", function(e) {
      e.preventDefault();
      e.stopPropagation();
      if (["Control", "Shift", "Alt", "Meta"].includes(e.key)) return;
      if (e.key === "Escape") {
        $(this).blur();
        return;
      }
      const parts = [];
      if (e.ctrlKey) parts.push("Ctrl");
      if (e.altKey) parts.push("Alt");
      if (e.shiftKey) parts.push("Shift");
      if (e.metaKey) parts.push("Meta");
      const keyName = e.code === "Space" ? "Space" : (e.key.length === 1 ? e.key.toUpperCase() : e.key);
      if (!parts.length) parts.push("Alt");
      parts.push(keyName);
      const combo = parts.join("+");
      const field = $(this).data("shortcut");
      const nextShortcuts = Object.assign({}, cachedImmersiveSettings.shortcuts, { [field]: combo });
      patchImmersive({ shortcuts: nextShortcuts });
      $(this).blur();
    });

    $("#btn-reset-shortcuts").click(() => {
      patchImmersive({ shortcuts: Object.assign({}, DEFAULT_IMMERSIVE_SETTINGS.shortcuts) });
    });
  }

  function renderImmersiveUi(settings) {
    const s = cloneImmersive(settings);
    $("#imm-enabled").prop("checked", s.enabled !== false);
    $("#immersive-subsettings").toggleClass("is-muted", s.enabled === false);

    setActiveDataButton("#imm-paragraph-mode", s.paragraphButtonMode);
    setActiveDataButton("#imm-highlight-style", s.highlightStyle);
    setActiveDataButton("#imm-ball-side", s.floatingBallSide);
    setActiveDataButton("#imm-selection-trigger", s.selectionTriggerMode);

    $("#imm-auto-scroll").prop("checked", s.autoScroll !== false);
    $("#imm-skip-code").prop("checked", s.skipCodeBlocks !== false);
    $("#imm-mini-player").prop("checked", s.miniPlayerEnabled !== false);
    $("#imm-progress").prop("checked", s.showPageReadingProgress !== false);
    $("#imm-floating-ball").prop("checked", s.floatingBallEnabled !== false);
    $("#imm-selection-popup").prop("checked", s.selectionPopupEnabled !== false);
    $("#imm-ignore-inputs").prop("checked", s.selectionIgnoreInputs !== false);

    $("#imm-ball-side-row").toggle(s.floatingBallEnabled !== false);
    $("#imm-selection-mode-row").toggle(s.selectionPopupEnabled !== false);

    $(".ra-shortcut-input").each(function() {
      const key = $(this).data("shortcut");
      $(this).val(s.shortcuts[key] || DEFAULT_IMMERSIVE_SETTINGS.shortcuts[key] || "");
    });

    renderSiteRulesList(s.siteRules || {});
  }

  rxjs.combineLatest([observeSetting("immersiveSettings"), domReadyPromise])
    .subscribe(([immersiveSettings]) => {
      cachedImmersiveSettings = cloneImmersive(immersiveSettings);
      renderImmersiveUi(cachedImmersiveSettings);
    });

  // ========================================================================
  // 5. Tab 4: Extraction & SPA Sync
  // ========================================================================

  function initExtractionStudio() {
    $("#ext-mode-cards").on("click", "button[data-value]", function() {
      const mode = $(this).data("value");
      setActiveDataButton("#ext-mode-cards", mode);
      const patch = { extractionMode: mode };
      if (mode === "full") patch.includeNavigation = true;
      updateSettings(patch);
    });

    $("#ext-include-nav").change(function() {
      updateSettings({ includeNavigation: this.checked });
    });

    $("#ext-skip-code").change(function() {
      const checked = this.checked;
      const nextImm = cloneImmersive(Object.assign({}, cachedImmersiveSettings, { skipCodeBlocks: checked }));
      cachedImmersiveSettings = nextImm;
      updateSettings({ skipCodeBlocks: checked, immersiveSettings: nextImm });
    });

    $("#ext-spa-strategy").on("click", "button[data-value]", function() {
      const val = $(this).data("value");
      setActiveDataButton("#ext-spa-strategy", val);
      updateSettings({ spaAutoRefresh: val });
    });

    let selectorTimer = null;
    $("#ext-custom-include, #ext-custom-exclude").on("input", function() {
      clearTimeout(selectorTimer);
      selectorTimer = setTimeout(() => {
        updateSettings({
          customIncludeSelectors: $("#ext-custom-include").val().trim(),
          customExcludeSelectors: $("#ext-custom-exclude").val().trim()
        });
      }, 380);
    });
  }

  rxjs.combineLatest([
    observeSetting("extractionMode"),
    observeSetting("includeNavigation"),
    observeSetting("skipCodeBlocks"),
    observeSetting("spaAutoRefresh"),
    observeSetting("customIncludeSelectors"),
    observeSetting("customExcludeSelectors"),
    domReadyPromise
  ]).subscribe(([extractionMode, includeNavigation, skipCodeBlocks, spaAutoRefresh, customInclude, customExclude]) => {
    const mode = extractionMode || "smart";
    setActiveDataButton("#ext-mode-cards", mode);
    $("#ext-include-nav").prop("checked", mode === "full" ? true : Boolean(includeNavigation));
    $("#ext-skip-code").prop("checked", skipCodeBlocks !== false);
    setActiveDataButton("#ext-spa-strategy", spaAutoRefresh || "auto-reset");
    if (document.activeElement !== document.getElementById("ext-custom-include")) {
      $("#ext-custom-include").val(customInclude || "");
    }
    if (document.activeElement !== document.getElementById("ext-custom-exclude")) {
      $("#ext-custom-exclude").val(customExclude || "");
    }
  });

  // ========================================================================
  // 6. Tab 5: Appearance & Site Rules
  // ========================================================================

  function initAppearanceStudio() {
    $("#app-font-size").on("input change", function() {
      const val = Number($(this).val()) || 3;
      renderFontPreview(val);
      updateSettings({ highlightFontSize: val });
    });

    $("#app-window-size").on("click", "button[data-value]", function() {
      const val = Number($(this).data("value")) || 2;
      setActiveDataButton("#app-window-size", String(val));
      updateSettings({ highlightWindowSize: val });
    });

    $("#btn-add-site-rule").click(async () => {
      let host = $("#site-rule-domain").val().trim().toLowerCase();
      if (!host) return;
      try {
        if (/^https?:\/\//.test(host)) host = new URL(host).hostname;
      } catch (err) {}
      host = host.replace(/\/.*$/, "").trim();
      if (!host) return;

      const preset = $("#site-rule-preset").val();
      const rule = {};
      if (preset === "disabled") rule.disabled = true;
      else if (preset === "no-paragraphs") rule.paragraphButtonMode = "off";
      else if (preset === "hover-only") rule.paragraphButtonMode = "hover";
      else if (preset === "no-ball") rule.floatingBallEnabled = false;
      else if (preset === "no-selection") rule.selectionPopupEnabled = false;

      const nextRules = Object.assign({}, cachedImmersiveSettings.siteRules || {}, { [host]: rule });
      const nextImm = cloneImmersive(Object.assign({}, cachedImmersiveSettings, { siteRules: nextRules }));
      cachedImmersiveSettings = nextImm;
      await updateSettings({ immersiveSettings: nextImm });
      $("#site-rule-domain").val("");
      renderSiteRulesList(nextRules);
    });
  }

  function renderFontPreview(sizeLevel) {
    const pxMap = { 1: 13.5, 2: 14.5, 3: 16, 4: 17.5, 5: 19, 6: 21, 7: 23, 8: 25 };
    const px = pxMap[sizeLevel] || 16;
    $("#app-font-size").val(sizeLevel);
    $("#app-font-size-val").text(sizeLevel + " / 8 (" + px + "px)");
    $("#app-font-preview").css("font-size", px + "px");
  }

  function renderSiteRulesList(rules) {
    const $list = $("#site-rules-list");
    if (!$list.length) return;
    $list.empty();
    const entries = Object.entries(rules || {});
    if (!entries.length) {
      $list.append(
        $("<div class='ra-empty-state'>").append(
          $("<strong>").text("暂无站点规则"),
          $("<p>").text("所有网页均按全局沉浸式设置运行；你也可以在网页悬浮球菜单中随时对当前网站一键禁用。")
        )
      );
      return;
    }

    for (const [host, rule] of entries) {
      const tags = [];
      if (rule.disabled) tags.push({ text: "已禁用沉浸功能", cls: "ra-badge-accent" });
      if (rule.paragraphButtonMode === "off") tags.push({ text: "关闭段落小喇叭", cls: "" });
      if (rule.paragraphButtonMode === "hover") tags.push({ text: "悬停显示小喇叭", cls: "ra-badge-blue" });
      if (rule.paragraphButtonMode === "always") tags.push({ text: "常驻段落小喇叭", cls: "ra-badge-sage" });
      if (rule.floatingBallEnabled === false) tags.push({ text: "关闭悬浮球", cls: "" });
      if (rule.selectionPopupEnabled === false) tags.push({ text: "关闭划词浮窗", cls: "" });
      if (!tags.length) tags.push({ text: "自定义规则", cls: "" });

      const $row = $("<div class='ra-site-rule-row'>").appendTo($list);
      const $tagsWrap = $("<div class='ra-site-rule-tags'>");
      for (const t of tags) {
        $("<span class='ra-badge'>").addClass(t.cls).text(t.text).appendTo($tagsWrap);
      }

      $row.append(
        $("<span class='ra-site-rule-host'>").text(host),
        $tagsWrap,
        $("<button type='button' class='ra-btn ra-btn-danger ra-btn-sm'>")
          .text("移除")
          .click(async () => {
            const nextRules = Object.assign({}, cachedImmersiveSettings.siteRules || {});
            delete nextRules[host];
            const nextImm = cloneImmersive(Object.assign({}, cachedImmersiveSettings, { siteRules: nextRules }));
            cachedImmersiveSettings = nextImm;
            await updateSettings({ immersiveSettings: nextImm });
            renderSiteRulesList(nextRules);
          })
      );
    }
  }

  rxjs.combineLatest([
    observeSetting("highlightFontSize"),
    observeSetting("highlightWindowSize"),
    domReadyPromise
  ]).subscribe(([fontSize, windowSize]) => {
    renderFontPreview(fontSize || defaults.highlightFontSize);
    setActiveDataButton("#app-window-size", String(windowSize || defaults.highlightWindowSize));
  });

  // ========================================================================
  // Shared Helpers (Slider, Confirm Toast, Error Handling)
  // ========================================================================

  function setActiveDataButton(containerSelector, value) {
    $(containerSelector).find("button[data-value]").each(function() {
      const active = String($(this).data("value")) === String(value);
      $(this).toggleClass("is-active", active).attr("aria-pressed", String(active));
    });
  }

  function showConfirmation() {
    $(".green-check").finish().css("display", "inline-flex").delay(900).fadeOut(280);
  }

  function handleError(err) {
    if (!err) return;
    if (/^{/.test(err.message)) {
      var errInfo = JSON.parse(err.message);
      $("#status").html(formatError(errInfo)).parent().show();
      $("#status a").click(function() {
        switch ($(this).attr("href")) {
          case "#configure-api":
            location.hash = "custom-tts";
            break;
        }
      });
    } else if (isOpera() && /locked fullscreen/.test(err.message)) {
      $("#status").html("Click <a href='#open-player-tab'>here</a> to start read aloud.").parent().show();
      $("#status a").click(async function() {
        try {
          playerCheckIn$.pipe(rxjs.take(1)).subscribe(() => $("#test-voice").click());
          const tab = await brapi.tabs.create({
            url: "player.html?opener=options&autoclose=long",
            index: 0,
            active: false,
          });
          brapi.tabs.update(tab.id, { pinned: true }).catch(console.error);
        } catch (err) {
          handleError(err);
        }
      });
    } else {
      $("#status").text(err.message || String(err)).parent().show();
    }
  }

  function createSlider(elem, { onChange, onSlideChange }) {
    var min = $(elem).data("min") || 0;
    var max = $(elem).data("max") || 1;
    var step = 1 / ($(elem).data("steps") || 20);
    var $bg = $(elem).empty().toggleClass("slider", true);
    var $bar = $("<div class='bar'>").appendTo(elem);
    var $track = $("<div class='track'>").appendTo(elem);
    var $knob = $("<div class='knob'>").appendTo($track);

    $bg.click(function(e) {
      var pos = calcPosition(e);
      setPosition(pos);
      onChange(min + pos * (max - min));
    });
    $knob.click(function() {
      return false;
    });
    $knob.on("mousedown touchstart", function() {
      onSlideStart(function(e) {
        var pos = calcPosition(e);
        setPosition(pos);
        if (onSlideChange) onSlideChange(min + pos * (max - min));
      }, function(e) {
        var pos = calcPosition(e);
        setPosition(pos);
        onChange(min + pos * (max - min));
      });
      return false;
    });
    return {
      setValue(value) {
        var clamped = Math.max(min, Math.min(value, max));
        setPosition((clamped - min) / (max - min));
      }
    };

    function setPosition(pos) {
      var percent = (100 * pos) + "%";
      $knob.css("left", percent);
      $bar.css("width", percent);
    }
    function calcPosition(e) {
      var rect = $track.get(0).getBoundingClientRect();
      var position = (e.clientX - rect.left) / rect.width;
      position = Math.min(1, Math.max(position, 0));
      return step * Math.round(position / step);
    }
  }

  function onSlideStart(onSlideMove, onSlideStop) {
    $(document).on("mousemove", onSlideMove);
    $(document).on("mouseup mouseleave", onStop);
    $(document).on("touchmove", onTouchMove);
    $(document).on("touchend touchcancel", onTouchEnd);

    function onTouchMove(e) {
      e.clientX = e.originalEvent.changedTouches[0].clientX;
      e.clientY = e.originalEvent.changedTouches[0].clientY;
      onSlideMove(e);
      return false;
    }
    function onTouchEnd(e) {
      e.clientX = e.originalEvent.changedTouches[0].clientX;
      e.clientY = e.originalEvent.changedTouches[0].clientY;
      onStop(e);
      return false;
    }
    function onStop(e) {
      $(document).off("mousemove", onSlideMove);
      $(document).off("mouseup mouseleave", onStop);
      $(document).off("touchmove", onTouchMove);
      $(document).off("touchend touchcancel", onTouchEnd);
      if (onSlideStop) onSlideStop(e);
      return false;
    }
  }
})();

function initSettingInfoPopup(buttonId, popupId, anchorId, labelKey) {
  const button = document.getElementById(buttonId);
  const popup = document.getElementById(popupId);
  if (!button || !popup) return;
  const label = brapi.i18n.getMessage(labelKey) || "";
  button.setAttribute("aria-label", label);
  button.title = label;
  const close = () => {
    popup.hidden = true;
    button.setAttribute("aria-expanded", "false");
  };
  button.addEventListener("click", () => {
    if (!popup.hidden) return close();
    const anchorElement = document.getElementById(anchorId);
    const anchor = (anchorElement && anchorElement.getClientRects().length ? anchorElement : button).getBoundingClientRect();
    const width = Math.min(320, window.innerWidth - 32);
    popup.style.width = `${width}px`;
    popup.style.left = `${Math.max(16, Math.min(anchor.right - width, window.innerWidth - width - 16))}px`;
    popup.style.top = "16px";
    popup.hidden = false;
    const height = popup.getBoundingClientRect().height;
    popup.style.top = `${Math.max(16, Math.min(anchor.bottom + 8, window.innerHeight - height - 16))}px`;
    button.setAttribute("aria-expanded", "true");
  });
  document.addEventListener("click", event => {
    if (!button.contains(event.target) && !popup.contains(event.target)) close();
  });
  document.addEventListener("keydown", event => {
    if (event.key === "Escape" && !popup.hidden) {
      close();
      button.focus();
      event.preventDefault();
    }
  });
  document.addEventListener("focusin", event => {
    if (!button.contains(event.target) && !popup.contains(event.target)) close();
  });
  window.addEventListener("resize", close);
  window.addEventListener("scroll", close);
  const voicesEl = document.getElementById("voices");
  if (voicesEl) voicesEl.addEventListener("change", close);
}
