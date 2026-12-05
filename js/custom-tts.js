/**
 * 无障碍听读 — Extensible Custom TTS API Engine
 * Supports 11 providers (OpenAI, OpenAI-Compatible, SiliconFlow, DashScope,
 * ElevenLabs, Azure Speech, Fish Audio, MiniMax, Volcengine, Gemini TTS,
 * and Generic Custom HTTP/REST) via MV3 Service Worker proxy to bypass
 * COEP (require-corp) and CORS cleanly without affecting Piper local TTS.
 */

var CUSTOM_TTS_PRESETS = [
  {
    id: "openai",
    provider: "openai",
    name: "OpenAI TTS",
    label: "OpenAI 官方 TTS",
    category: "international",
    description: "OpenAI 官方语音合成接口，支持 gpt-4o-mini-tts / tts-1 / tts-1-hd，多语种表现自然流畅。",
    hint: "前往 platform.openai.com 获取 API Key。支持 0.25x–4.0x 语速与中英混合朗读。",
    docsUrl: "https://platform.openai.com/docs/guides/text-to-speech",
    defaultBaseUrl: "https://api.openai.com/v1",
    defaultModel: "gpt-4o-mini-tts",
    models: ["gpt-4o-mini-tts", "tts-1", "tts-1-hd"],
    defaultVoice: "nova",
    voices: [
      { id: "alloy", label: "Alloy (中性平衡)", lang: "zh-CN" },
      { id: "ash", label: "Ash (沉稳清晰)", lang: "zh-CN" },
      { id: "ballad", label: "Ballad (叙事柔和)", lang: "zh-CN" },
      { id: "coral", label: "Coral (温暖亲切)", lang: "zh-CN" },
      { id: "echo", label: "Echo (温和男声)", lang: "zh-CN" },
      { id: "fable", label: "Fable (故事表现)", lang: "zh-CN" },
      { id: "nova", label: "Nova (自然女声)", lang: "zh-CN" },
      { id: "onyx", label: "Onyx (低沉磁性)", lang: "zh-CN" },
      { id: "sage", label: "Sage (知性理性)", lang: "zh-CN" },
      { id: "shimmer", label: "Shimmer (清亮轻快)", lang: "zh-CN" },
    ],
    defaultFormat: "mp3",
    formats: ["mp3", "opus", "aac", "flac", "wav"],
    defaultLang: "zh-CN",
    defaultLangs: ["zh-CN", "en-US"],
    fields: {
      baseUrl: true,
      apiKey: true,
      apiKeyRequired: true,
      model: true,
      voice: true,
      format: true,
      speed: true,
      region: false,
      groupId: false,
      appId: false,
      cluster: false,
      extraParamsJson: true,
      customRest: false
    }
  },
  {
    id: "openai-compatible",
    provider: "openai-compatible",
    name: "OpenAI 兼容接口",
    label: "OpenAI 兼容接口 (OneAPI / NewAPI / Kokoro / 中转站)",
    category: "universal",
    description: "兼容 OpenAI /v1/audio/speech 协议的任意服务：OneAPI、NewAPI、Kokoro-FastAPI、OpenedAI-Speech、Edge-TTS 代理或自建中转站。",
    hint: "填写到 /v1 的 Base URL（或完整 /audio/speech 地址）。本地 Kokoro-FastAPI / OpenedAI-Speech 可留空 API Key。",
    docsUrl: "",
    defaultBaseUrl: "http://localhost:8880/v1",
    defaultModel: "kokoro",
    models: ["kokoro", "tts-1", "tts-1-hd", "gpt-4o-mini-tts"],
    defaultVoice: "zf_xiaoyi",
    voices: [
      { id: "zf_xiaoyi", label: "Kokoro 晓伊 (zf_xiaoyi)", lang: "zh-CN" },
      { id: "zf_xiaoxiao", label: "Kokoro 晓晓 (zf_xiaoxiao)", lang: "zh-CN" },
      { id: "zm_yunxi", label: "Kokoro 云希 (zm_yunxi)", lang: "zh-CN" },
      { id: "af_heart", label: "Kokoro Heart (af_heart)", lang: "en-US" },
      { id: "af_bella", label: "Kokoro Bella (af_bella)", lang: "en-US" },
      { id: "alloy", label: "Alloy (通用)", lang: "zh-CN" },
      { id: "nova", label: "Nova (通用)", lang: "zh-CN" },
    ],
    defaultFormat: "mp3",
    formats: ["mp3", "wav", "opus", "flac", "aac"],
    defaultLang: "zh-CN",
    defaultLangs: ["zh-CN", "en-US"],
    fields: {
      baseUrl: true,
      apiKey: true,
      apiKeyRequired: false,
      model: true,
      voice: true,
      format: true,
      speed: true,
      region: false,
      groupId: false,
      appId: false,
      cluster: false,
      extraParamsJson: true,
      customRest: false
    }
  },
  {
    id: "siliconflow",
    provider: "siliconflow",
    name: "硅基流动 SiliconFlow",
    label: "硅基流动 SiliconFlow (CosyVoice2 / MOSS-TTSD)",
    category: "china",
    description: "国内直连低延迟大模型语音服务，内置阿里 CosyVoice2-0.5B 与 MOSS-TTSD，中文表现极佳且性价比高。",
    hint: "前往 cloud.siliconflow.cn 获取 API Key。音色格式通常为 模型名:音色名（支持逗号填入多个音色）。",
    docsUrl: "https://docs.siliconflow.cn/cn/api-reference/audio/create-speech",
    defaultBaseUrl: "https://api.siliconflow.cn/v1",
    defaultModel: "FunAudioLLM/CosyVoice2-0.5B",
    models: ["FunAudioLLM/CosyVoice2-0.5B", "fnlp/MOSS-TTSD-v0.5"],
    defaultVoice: "FunAudioLLM/CosyVoice2-0.5B:anna",
    voices: [
      { id: "FunAudioLLM/CosyVoice2-0.5B:alex", label: "Alex (沉稳男声)", lang: "zh-CN" },
      { id: "FunAudioLLM/CosyVoice2-0.5B:anna", label: "Anna (沉稳女声)", lang: "zh-CN" },
      { id: "FunAudioLLM/CosyVoice2-0.5B:bella", label: "Bella (激情女声)", lang: "zh-CN" },
      { id: "FunAudioLLM/CosyVoice2-0.5B:benjamin", label: "Benjamin (低沉男声)", lang: "zh-CN" },
      { id: "FunAudioLLM/CosyVoice2-0.5B:charles", label: "Charles (磁性男声)", lang: "zh-CN" },
      { id: "FunAudioLLM/CosyVoice2-0.5B:claire", label: "Claire (温柔女声)", lang: "zh-CN" },
      { id: "FunAudioLLM/CosyVoice2-0.5B:david", label: "David (欢快男声)", lang: "zh-CN" },
      { id: "FunAudioLLM/CosyVoice2-0.5B:diana", label: "Diana (欢快女声)", lang: "zh-CN" },
    ],
    defaultFormat: "mp3",
    formats: ["mp3", "wav", "opus", "pcm"],
    defaultLang: "zh-CN",
    defaultLangs: ["zh-CN", "en-US"],
    fields: {
      baseUrl: true,
      apiKey: true,
      apiKeyRequired: true,
      model: true,
      voice: true,
      format: true,
      speed: true,
      region: false,
      groupId: false,
      appId: false,
      cluster: false,
      extraParamsJson: true,
      customRest: false
    }
  },
  {
    id: "dashscope",
    provider: "dashscope",
    name: "阿里云百炼 DashScope",
    label: "阿里云百炼 DashScope (Qwen-Audio-TTS)",
    category: "china",
    description: "阿里云百炼 Qwen-Audio-TTS 语音合成，默认使用谢舒柔音色，自动解析 audio.url / audio.data。",
    hint: "使用北京地域业务空间对应的 DashScope API Key。默认音色为谢舒柔（xieshurou_v3.1），接口地址需包含完整 SpeechSynthesizer 路径。",
    docsUrl: "https://help.aliyun.com/zh/model-studio/qwen-audio-tts-http-api",
    defaultBaseUrl: "https://dashscope.aliyuncs.com/api/v1/services/aigc/multimodal-generation/generation",
    defaultModel: "qwen-audio-3.1-tts-flash",
    models: ["qwen-audio-3.1-tts-flash"],
    defaultVoice: "xieshurou_v3.1",
    voices: [
      { id: "xieshurou_v3.1", label: "谢舒柔", lang: "zh-CN" },
      { id: "longanhuan_v3.1", label: "龙安欢", lang: "zh-CN" },
      { id: "longanlingxin_v3.1", label: "龙安灵心", lang: "zh-CN" },
      { id: "longanfengyue_v3.1", label: "龙安风悦", lang: "zh-CN" },
      { id: "xunanchuan_v3.1", label: "许南川", lang: "zh-CN" },
    ],
    defaultFormat: "wav",
    formats: ["wav", "mp3"],
    defaultLang: "zh-CN",
    defaultLangs: ["zh-CN", "en-US"],
    fields: {
      baseUrl: true,
      apiKey: true,
      apiKeyRequired: true,
      model: true,
      voice: true,
      format: true,
      speed: false,
      region: false,
      groupId: false,
      appId: false,
      cluster: false,
      extraParamsJson: true,
      customRest: false
    }
  },
  {
    id: "elevenlabs",
    provider: "elevenlabs",
    name: "ElevenLabs",
    label: "ElevenLabs (顶级多语种拟真语音)",
    category: "international",
    description: "全球领先的拟真情感语音合成，支持 Multilingual v2 / Flash v2.5 / Turbo v2.5 低延迟模型。",
    hint: "填写 xi-api-key，音色栏填写 ElevenLabs Voice ID（可填预设 ID 或自定义克隆声线的 Voice ID）。",
    docsUrl: "https://elevenlabs.io/docs/api-reference/text-to-speech",
    defaultBaseUrl: "https://api.elevenlabs.io/v1",
    defaultModel: "eleven_multilingual_v2",
    models: ["eleven_multilingual_v2", "eleven_flash_v2_5", "eleven_turbo_v2_5"],
    defaultVoice: "21m00Tcm4TlvDq8ikWAM",
    voices: [
      { id: "21m00Tcm4TlvDq8ikWAM", label: "Rachel (自然叙事女声)", lang: "en-US" },
      { id: "EXAVITQu4vr4xnSDxMaL", label: "Sarah (柔和成熟女声)", lang: "en-US" },
      { id: "pNInz6obpgDQGcFmaJgB", label: "Adam (深沉播音男声)", lang: "en-US" },
      { id: "JBFqnCBsd6RMkjVDRZzb", label: "George (英伦叙事男声)", lang: "en-GB" },
      { id: "Xb7hH8MSUJpSbSDYk0k2", label: "Alice (清晰知性女声)", lang: "en-GB" },
      { id: "nPczCjzI2devNBz1zQrb", label: "Brian (沉稳纪录片男声)", lang: "en-US" },
    ],
    defaultFormat: "mp3",
    formats: ["mp3", "opus"],
    defaultLang: "zh-CN",
    defaultLangs: ["zh-CN", "en-US", "ja-JP", "de-DE", "fr-FR"],
    fields: {
      baseUrl: true,
      apiKey: true,
      apiKeyRequired: true,
      model: true,
      voice: true,
      format: true,
      speed: true,
      region: false,
      groupId: false,
      appId: false,
      cluster: false,
      extraParamsJson: true,
      customRest: false
    }
  },
  {
    id: "azure",
    provider: "azure",
    name: "Microsoft Azure Speech",
    label: "微软 Azure 神经网络语音 (SSML)",
    category: "international",
    description: "微软认知服务高稳定性神经网络语音（晓晓、云希、Jenny、Andrew Multilingual 等），免费额度每月 50 万字符。",
    hint: "填写 Azure 语音资源的 Region（如 eastasia / eastus / japaneast）与 Subscription Key。",
    docsUrl: "https://learn.microsoft.com/azure/ai-services/speech-service/rest-text-to-speech",
    defaultBaseUrl: "https://{region}.tts.speech.microsoft.com/cognitiveservices/v1",
    defaultRegion: "eastasia",
    defaultModel: "neural",
    models: ["neural"],
    defaultVoice: "zh-CN-XiaoxiaoNeural",
    voices: [
      { id: "zh-CN-XiaoxiaoNeural", label: "晓晓 (温暖自然女声)", lang: "zh-CN" },
      { id: "zh-CN-YunxiNeural", label: "云希 (阳光叙事男声)", lang: "zh-CN" },
      { id: "zh-CN-XiaoyiNeural", label: "晓伊 (活泼清晰女声)", lang: "zh-CN" },
      { id: "zh-CN-YunjianNeural", label: "云健 (专业播音男声)", lang: "zh-CN" },
      { id: "zh-CN-XiaoxiaoMultilingualNeural", label: "晓晓 Multilingual (多语种)", lang: "zh-CN" },
      { id: "en-US-JennyNeural", label: "Jenny (美式自然女声)", lang: "en-US" },
      { id: "en-US-AndrewMultilingualNeural", label: "Andrew Multilingual (多语种男声)", lang: "en-US" },
      { id: "en-US-AvaMultilingualNeural", label: "Ava Multilingual (多语种女声)", lang: "en-US" },
      { id: "ja-JP-NanamiNeural", label: "Nanami (日语女声)", lang: "ja-JP" },
    ],
    defaultFormat: "mp3",
    formats: ["mp3", "opus", "wav"],
    defaultLang: "zh-CN",
    defaultLangs: ["zh-CN", "en-US"],
    fields: {
      baseUrl: true,
      apiKey: true,
      apiKeyRequired: true,
      model: false,
      voice: true,
      format: true,
      speed: true,
      region: true,
      groupId: false,
      appId: false,
      cluster: false,
      extraParamsJson: false,
      customRest: false
    }
  },
  {
    id: "fishaudio",
    provider: "fishaudio",
    name: "Fish Audio",
    label: "Fish Audio (高表现力中英日语音)",
    category: "china",
    description: "Fish Audio 社区海量高质量克隆与情感声线，支持 speech-1.6 / s1 模型，通过 reference_id 指定音色。",
    hint: "前往 fish.audio 获取 API Key，并在音色 ID 中填写模型的 reference_id（留空将使用默认音色）。",
    docsUrl: "https://docs.fish.audio/api-reference/endpoint/openapi-v1/text-to-speech",
    defaultBaseUrl: "https://api.fish.audio/v1/tts",
    defaultModel: "speech-1.6",
    models: ["speech-1.6", "speech-1.5", "s1"],
    defaultVoice: "",
    voices: [
      { id: "7f92f8afb8ec43bf81429cc1c9199cb1", label: "示例中文女声 (可替换为任意 reference_id)", lang: "zh-CN" },
    ],
    defaultFormat: "mp3",
    formats: ["mp3", "wav", "opus"],
    defaultLang: "zh-CN",
    defaultLangs: ["zh-CN", "en-US", "ja-JP"],
    fields: {
      baseUrl: true,
      apiKey: true,
      apiKeyRequired: true,
      model: true,
      voice: true,
      format: true,
      speed: false,
      region: false,
      groupId: false,
      appId: false,
      cluster: false,
      extraParamsJson: true,
      customRest: false
    }
  },
  {
    id: "minimax",
    provider: "minimax",
    name: "MiniMax T2A",
    label: "MiniMax 海螺语音 T2A v2",
    category: "china",
    description: "MiniMax 新一代语音大模型 speech-02-hd / speech-02-turbo，自动解码十六进制音频流，中文韵律极具表现力。",
    hint: "前往 platform.minimaxi.com 获取 API Key 与 GroupId（账户基本信息中查看）。",
    docsUrl: "https://platform.minimaxi.com/document/T2A%20V2",
    defaultBaseUrl: "https://api.minimaxi.chat/v1/t2a_v2?GroupId={{groupId}}",
    defaultModel: "speech-02-hd",
    models: ["speech-02-hd", "speech-02-turbo", "speech-01-hd", "speech-01-turbo"],
    defaultVoice: "female-shaonv",
    voices: [
      { id: "female-shaonv", label: "少女音色 (female-shaonv)", lang: "zh-CN" },
      { id: "male-qn-qingse", label: "青涩青年 (male-qn-qingse)", lang: "zh-CN" },
      { id: "female-yujie", label: "御姐音色 (female-yujie)", lang: "zh-CN" },
      { id: "male-qn-jingying", label: "精英青年 (male-qn-jingying)", lang: "zh-CN" },
      { id: "Chinese (Mandarin)_Warm_Bestie", label: "温暖闺蜜", lang: "zh-CN" },
      { id: "Chinese (Mandarin)_News_Anchor", label: "新闻主播", lang: "zh-CN" },
      { id: "English_Graceful_Lady", label: "Graceful Lady (英文)", lang: "en-US" },
    ],
    defaultFormat: "mp3",
    formats: ["mp3", "wav", "flac"],
    defaultLang: "zh-CN",
    defaultLangs: ["zh-CN", "en-US"],
    fields: {
      baseUrl: true,
      apiKey: true,
      apiKeyRequired: true,
      model: true,
      voice: true,
      format: true,
      speed: true,
      region: false,
      groupId: true,
      appId: false,
      cluster: false,
      extraParamsJson: true,
      customRest: false
    }
  },
  {
    id: "volcengine",
    provider: "volcengine",
    name: "火山引擎 / 豆包 TTS",
    label: "火山引擎 / 豆包大模型语音合成",
    category: "china",
    description: "字节跳动火山引擎豆包语音合成（openspeech.bytedance.com），自动使用 Bearer;Token 鉴权并解码 Base64 音频。",
    hint: "前往火山引擎语音技术控制台获取 AppID、Access Token（填在 API Key）及 Cluster（默认 volcano_tts）。",
    docsUrl: "https://www.volcengine.com/docs/6561/79823",
    defaultBaseUrl: "https://openspeech.bytedance.com/api/v1/tts",
    defaultCluster: "volcano_tts",
    defaultModel: "volcano_tts",
    models: ["volcano_tts"],
    defaultVoice: "zh_female_cancan_mars_bigtts",
    voices: [
      { id: "zh_female_cancan_mars_bigtts", label: "灿灿 (大模型自然女声)", lang: "zh-CN" },
      { id: "zh_female_shuangkuaisisi_moon_bigtts", label: "爽快思思 (大模型女声)", lang: "zh-CN" },
      { id: "zh_male_M392_conversation_wvae_bigtts", label: "自然对话男声", lang: "zh-CN" },
      { id: "BV700_V2_streaming", label: "灿灿 2.0 (BV700)", lang: "zh-CN" },
      { id: "BV001_streaming", label: "通用女声 (BV001)", lang: "zh-CN" },
      { id: "BV002_streaming", label: "通用男声 (BV002)", lang: "zh-CN" },
    ],
    defaultFormat: "mp3",
    formats: ["mp3", "wav", "ogg_opus"],
    defaultLang: "zh-CN",
    defaultLangs: ["zh-CN", "en-US"],
    fields: {
      baseUrl: true,
      apiKey: true,
      apiKeyRequired: true,
      model: false,
      voice: true,
      format: true,
      speed: true,
      region: false,
      groupId: false,
      appId: true,
      cluster: true,
      extraParamsJson: true,
      customRest: false
    }
  },
  {
    id: "gemini",
    provider: "gemini",
    name: "Google Gemini TTS",
    label: "Google Gemini 2.5 原生语音合成",
    category: "international",
    description: "Google Gemini 2.5 Flash/Pro 原生多模态音频输出，自动将 24kHz PCM L16 封装为浏览器可直接播放的 WAV 音频。",
    hint: "前往 aistudio.google.com 获取 Gemini API Key，选择 Kore / Puck / Aoede 等内置音色。",
    docsUrl: "https://ai.google.dev/gemini-api/docs/speech-generation",
    defaultBaseUrl: "https://generativelanguage.googleapis.com/v1beta/models/{{model}}:generateContent",
    defaultModel: "gemini-2.5-flash-preview-tts",
    models: ["gemini-2.5-flash-preview-tts", "gemini-2.5-pro-preview-tts"],
    defaultVoice: "Kore",
    voices: [
      { id: "Kore", label: "Kore (坚定清晰)", lang: "zh-CN" },
      { id: "Puck", label: "Puck (活泼明快)", lang: "zh-CN" },
      { id: "Aoede", label: "Aoede (轻柔自然)", lang: "zh-CN" },
      { id: "Charon", label: "Charon (深沉稳重)", lang: "zh-CN" },
      { id: "Fenrir", label: "Fenrir (饱满有力)", lang: "zh-CN" },
      { id: "Zephyr", label: "Zephyr (清爽柔和)", lang: "zh-CN" },
      { id: "Leda", label: "Leda (年轻温和)", lang: "zh-CN" },
      { id: "Orus", label: "Orus (专业沉稳)", lang: "zh-CN" },
    ],
    defaultFormat: "wav",
    formats: ["wav"],
    defaultLang: "zh-CN",
    defaultLangs: ["zh-CN", "en-US"],
    fields: {
      baseUrl: true,
      apiKey: true,
      apiKeyRequired: true,
      model: true,
      voice: true,
      format: false,
      speed: false,
      region: false,
      groupId: false,
      appId: false,
      cluster: false,
      extraParamsJson: true,
      customRest: false
    }
  },
  {
    id: "custom-rest",
    provider: "custom-rest",
    name: "通用自定义 HTTP / REST",
    label: "通用自定义 HTTP / REST TTS（任意自建或第三方接口）",
    category: "universal",
    description: "完全自由定制 URL、Method、Headers JSON 模板与 Body 模板，支持 {{text}} {{voice}} {{model}} {{speed}} {{lang}} {{format}} {{apiKey}} 占位符，以及二进制音频 / JSON Base64 / JSON 音频链接三种响应解析。",
    hint: "适合自建 GPT-SoVITS、ChatTTS、CosyVoice、F5-TTS、Edge-TTS 服务或任意私有 HTTP 语音网关。",
    docsUrl: "",
    defaultBaseUrl: "http://localhost:9880/tts",
    defaultModel: "",
    models: [],
    defaultVoice: "default",
    voices: [
      { id: "default", label: "默认音色", lang: "zh-CN" },
    ],
    defaultMethod: "POST",
    defaultHeadersJson: '{\n  "Content-Type": "application/json",\n  "Authorization": "Bearer {{apiKey}}"\n}',
    defaultBodyTemplate: '{\n  "text": "{{text}}",\n  "voice": "{{voice}}",\n  "model": "{{model}}",\n  "speed": {{speed}},\n  "lang": "{{lang}}",\n  "format": "{{format}}"\n}',
    defaultResponseType: "audio",
    defaultResponsePath: "data.audio",
    defaultAudioMime: "audio/mpeg",
    defaultFormat: "mp3",
    formats: ["mp3", "wav", "opus", "ogg", "flac"],
    defaultLang: "zh-CN",
    defaultLangs: ["zh-CN", "en-US"],
    fields: {
      baseUrl: true,
      apiKey: true,
      apiKeyRequired: false,
      model: true,
      voice: true,
      format: true,
      speed: true,
      region: false,
      groupId: false,
      appId: false,
      cluster: false,
      extraParamsJson: false,
      customRest: true
    }
  }
];

CUSTOM_TTS_PRESETS.sort((a, b) => Number(b.provider === "dashscope") - Number(a.provider === "dashscope"));

var CUSTOM_TTS_PRESETS_MAP = Object.create(null);
for (var _presetIdx = 0; _presetIdx < CUSTOM_TTS_PRESETS.length; _presetIdx++) {
  CUSTOM_TTS_PRESETS_MAP[CUSTOM_TTS_PRESETS[_presetIdx].id] = CUSTOM_TTS_PRESETS[_presetIdx];
}

function getCustomTtsPreset(providerId) {
  return CUSTOM_TTS_PRESETS_MAP[providerId] || CUSTOM_TTS_PRESETS_MAP["openai-compatible"];
}

if (typeof isCustomApiVoice === "undefined") {
  globalThis.isCustomApiVoice = function isCustomApiVoice(voice) {
    return !!(voice && (voice.isCustomApi || /^CustomAPI \[/.test(voice.voiceName || "")));
  };
}

/**
 * Binary / encoding / template helpers
 */
function customTtsArrayBufferToBase64(buffer) {
  const bytes = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
  let binary = "";
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode.apply(null, bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

function customTtsBase64ToBytes(base64) {
  const cleaned = String(base64 || "").replace(/^data:[^;]+;base64,/i, "").replace(/\s+/g, "");
  const binary = atob(cleaned);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function customTtsHexToBase64(hex) {
  const cleaned = String(hex || "").trim().replace(/^0x/i, "");
  if (!cleaned || cleaned.length % 2 !== 0 || !/^[0-9a-fA-F]+$/.test(cleaned)) {
    throw new Error("无效的十六进制音频数据");
  }
  const bytes = new Uint8Array(cleaned.length / 2);
  for (let i = 0; i < bytes.length; i++) {
    bytes[i] = parseInt(cleaned.substr(i * 2, 2), 16);
  }
  return customTtsArrayBufferToBase64(bytes);
}

function customTtsDetectAudioMime(bytes, fallbackMime) {
  if (bytes && bytes.length >= 4) {
    // RIFF....WAVE
    if (bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46) {
      return "audio/wav";
    }
    // ID3 tag or MPEG frame sync
    if ((bytes[0] === 0x49 && bytes[1] === 0x44 && bytes[2] === 0x33) ||
        (bytes[0] === 0xFF && (bytes[1] & 0xE0) === 0xE0)) {
      return "audio/mpeg";
    }
    // OggS
    if (bytes[0] === 0x4F && bytes[1] === 0x67 && bytes[2] === 0x67 && bytes[3] === 0x53) {
      return "audio/ogg";
    }
    // fLaC
    if (bytes[0] === 0x66 && bytes[1] === 0x4C && bytes[2] === 0x61 && bytes[3] === 0x43) {
      return "audio/flac";
    }
  }
  return fallbackMime || "audio/mpeg";
}

function customTtsFormatToMime(format, fallback) {
  switch (String(format || "").toLowerCase()) {
    case "mp3":
    case "mpeg":
      return "audio/mpeg";
    case "wav":
    case "riff":
      return "audio/wav";
    case "opus":
    case "ogg":
    case "ogg_opus":
      return "audio/ogg";
    case "flac":
      return "audio/flac";
    case "aac":
      return "audio/aac";
    case "pcm":
      return "audio/wav";
    default:
      return fallback || "audio/mpeg";
  }
}

/**
 * Wrap raw signed 16-bit little-endian PCM bytes in a standard 44-byte WAV container.
 * Required by Google Gemini TTS (audio/L16;codec=pcm;rate=24000).
 */
function customTtsPcmToWavDataUrl(pcmBase64, sampleRate, numChannels, bitsPerSample) {
  const pcmBytes = customTtsBase64ToBytes(pcmBase64);
  const rate = Number(sampleRate) || 24000;
  const channels = Number(numChannels) || 1;
  const bits = Number(bitsPerSample) || 16;
  const byteRate = rate * channels * (bits / 8);
  const blockAlign = channels * (bits / 8);
  const dataSize = pcmBytes.byteLength;
  const wavBuffer = new ArrayBuffer(44 + dataSize);
  const view = new DataView(wavBuffer);

  function writeAscii(offset, str) {
    for (let i = 0; i < str.length; i++) {
      view.setUint8(offset + i, str.charCodeAt(i));
    }
  }

  writeAscii(0, "RIFF");
  view.setUint32(4, 36 + dataSize, true);
  writeAscii(8, "WAVE");
  writeAscii(12, "fmt ");
  view.setUint32(16, 16, true);           // PCM chunk size
  view.setUint16(20, 1, true);            // PCM format = 1
  view.setUint16(22, channels, true);
  view.setUint32(24, rate, true);
  view.setUint32(28, byteRate, true);
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, bits, true);
  writeAscii(36, "data");
  view.setUint32(40, dataSize, true);

  new Uint8Array(wavBuffer, 44).set(pcmBytes);
  return "data:audio/wav;base64," + customTtsArrayBufferToBase64(wavBuffer);
}

function customTtsGetByPath(obj, path) {
  if (obj == null || !path) return undefined;
  const segments = String(path)
    .replace(/\[(\d+)\]/g, ".$1")
    .split(".")
    .map(s => s.trim())
    .filter(Boolean);
  let cur = obj;
  for (let i = 0; i < segments.length; i++) {
    if (cur == null) return undefined;
    cur = cur[segments[i]];
  }
  return cur;
}

function customTtsEscapeJsonInner(val) {
  return JSON.stringify(String(val == null ? "" : val)).slice(1, -1);
}

function customTtsRenderTemplate(template, vars, mode) {
  if (template == null) return "";
  return String(template).replace(/\{\{\s*(\w+)\s*\}\}|\{(\w+)\}/g, function(match, k1, k2) {
    const key = k1 || k2;
    if (!(key in vars)) return match;
    const raw = vars[key];
    if (mode === "url") {
      return encodeURIComponent(raw == null ? "" : String(raw));
    }
    if (mode === "json") {
      if (typeof raw === "number" && Number.isFinite(raw)) {
        return String(raw);
      }
      return customTtsEscapeJsonInner(raw);
    }
    return raw == null ? "" : String(raw);
  });
}

function customTtsClamp(value, min, max, fallback) {
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

function customTtsExtractErrorMessage(payload, status, statusText) {
  const prefix = status ? ("HTTP " + status + (statusText ? " " + statusText : "") + ": ") : "";
  if (payload && typeof payload === "object") {
    const msg =
      (payload.error && (payload.error.message || payload.error.msg || (typeof payload.error === "string" ? payload.error : "")))
      || (payload.base_resp && payload.base_resp.status_msg)
      || payload.message
      || payload.msg
      || payload.detail
      || payload.error_description;
    if (msg) return prefix + String(msg);
  }
  if (typeof payload === "string" && payload.trim()) {
    const trimmed = payload.trim();
    try {
      const parsed = JSON.parse(trimmed);
      return customTtsExtractErrorMessage(parsed, status, statusText);
    } catch (_) {
      return prefix + trimmed.slice(0, 300);
    }
  }
  return prefix + "TTS 服务请求失败";
}

function customTtsParseExtraParams(extraParamsJson) {
  const raw = String(extraParamsJson || "").trim();
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      throw new Error("额外参数必须是 JSON 对象（例如 {\"instructions\": \"温柔朗读\"}）");
    }
    return parsed;
  } catch (err) {
    throw new Error("额外参数 JSON 格式错误: " + err.message);
  }
}

function customTtsXmlEscape(str) {
  return String(str || "").replace(/[<>&'"]/g, function(c) {
    switch (c) {
      case "<": return "&lt;";
      case ">": return "&gt;";
      case "&": return "&amp;";
      case "'": return "&apos;";
      case '"': return "&quot;";
      default: return c;
    }
  });
}

/**
 * Service Worker proxy fetch executor (CORS & COEP exempt).
 * Called directly in Service Worker, or via bgPageInvoke("proxyCustomTtsFetch", [req]) from extension pages.
 */
async function executeProxyCustomTtsFetch(req) {
  if (!req || !req.url) {
    return { ok: false, status: 0, statusText: "", contentType: "", error: "缺少请求地址 URL" };
  }
  let parsedUrl;
  try {
    parsedUrl = new URL(req.url);
  } catch (_) {
    return { ok: false, status: 0, statusText: "", contentType: "", error: "无效的 URL: " + req.url };
  }
  if (parsedUrl.protocol !== "http:" && parsedUrl.protocol !== "https:") {
    return { ok: false, status: 0, statusText: "", contentType: "", error: "仅支持 http:// 或 https:// 接口地址" };
  }

  const controller = typeof AbortController !== "undefined" ? new AbortController() : null;
  const timeoutMs = Number(req.timeoutMs) || 35000;
  let timer = null;
  if (controller) {
    timer = setTimeout(() => controller.abort(), timeoutMs);
  }

  try {
    const method = (req.method || "POST").toUpperCase();
    const fetchOpts = {
      method: method,
      headers: req.headers || {},
    };
    if (controller) fetchOpts.signal = controller.signal;
    if (method !== "GET" && method !== "HEAD" && req.body !== undefined && req.body !== null) {
      fetchOpts.body = req.body;
    }

    const res = await fetch(req.url, fetchOpts);
    const contentType = (res.headers.get("content-type") || "").trim();
    const lowerCt = contentType.toLowerCase();
    const responseType = req.responseType || "audio";

    if (!res.ok) {
      const errText = await res.text().catch(() => "");
      let errJson = null;
      try { errJson = errText ? JSON.parse(errText) : null; } catch (_) {}
      return {
        ok: false,
        status: res.status,
        statusText: res.statusText || "",
        contentType: contentType,
        json: errJson,
        text: errText.slice(0, 2000),
        error: customTtsExtractErrorMessage(errJson || errText, res.status, res.statusText),
      };
    }

    if (responseType === "audio") {
      // Detect proxies returning HTTP 200 with JSON/HTML error text
      if (lowerCt.includes("application/json") || lowerCt.includes("text/plain") || lowerCt.includes("text/html")) {
        const maybeText = await res.text();
        let maybeJson = null;
        try { maybeJson = JSON.parse(maybeText); } catch (_) {}
        return {
          ok: false,
          status: res.status,
          statusText: res.statusText || "",
          contentType: contentType,
          json: maybeJson,
          text: maybeText.slice(0, 2000),
          error: customTtsExtractErrorMessage(maybeJson || maybeText, res.status, "服务返回了非音频响应 (" + contentType + ")"),
        };
      }
      const buf = await res.arrayBuffer();
      if (!buf || buf.byteLength === 0) {
        return {
          ok: false,
          status: res.status,
          statusText: res.statusText || "",
          contentType: contentType,
          error: "TTS 接口返回了空音频数据",
        };
      }
      const bytes = new Uint8Array(buf);
      const mime = (lowerCt.startsWith("audio/") ? lowerCt.split(";")[0].trim() : null)
        || customTtsDetectAudioMime(bytes, req.audioMime || "audio/mpeg");
      const base64 = customTtsArrayBufferToBase64(bytes);
      return {
        ok: true,
        status: res.status,
        statusText: res.statusText || "",
        contentType: mime,
        dataUrl: "data:" + mime + ";base64," + base64,
      };
    }

    if (responseType === "json") {
      // Some endpoints (e.g., DashScope compatible mode) might return binary audio directly
      if (lowerCt.startsWith("audio/") || lowerCt.includes("application/octet-stream")) {
        const buf = await res.arrayBuffer();
        const bytes = new Uint8Array(buf);
        const mime = (lowerCt.startsWith("audio/") ? lowerCt.split(";")[0].trim() : null)
          || customTtsDetectAudioMime(bytes, req.audioMime || "audio/mpeg");
        return {
          ok: true,
          status: res.status,
          statusText: res.statusText || "",
          contentType: mime,
          dataUrl: "data:" + mime + ";base64," + customTtsArrayBufferToBase64(bytes),
        };
      }
      const rawText = await res.text();
      let parsedJson;
      try {
        parsedJson = JSON.parse(rawText);
      } catch (parseErr) {
        return {
          ok: false,
          status: res.status,
          statusText: res.statusText || "",
          contentType: contentType,
          text: rawText.slice(0, 2000),
          error: "接口返回的不是有效 JSON: " + parseErr.message,
        };
      }
      return {
        ok: true,
        status: res.status,
        statusText: res.statusText || "",
        contentType: contentType,
        json: parsedJson,
      };
    }

    const text = await res.text();
    return {
      ok: true,
      status: res.status,
      statusText: res.statusText || "",
      contentType: contentType,
      text: text,
    };
  } catch (err) {
    const isAbort = err && err.name === "AbortError";
    return {
      ok: false,
      status: 0,
      statusText: "",
      contentType: "",
      error: isAbort
        ? ("请求超时 (" + Math.round(timeoutMs / 1000) + "s)，请检查接口地址与网络连接")
        : ("网络请求失败: " + (err && err.message ? err.message : String(err))),
    };
  } finally {
    if (timer) clearTimeout(timer);
  }
}

/**
 * Resolve all voice entries from a CustomTtsProfile.
 */
function resolveCustomProfileVoices(profile) {
  if (!profile) return [];
  const preset = getCustomTtsPreset(profile.provider);
  const defaultLang = profile.lang || (preset && preset.defaultLang) || "zh-CN";
  const defaultLangs = (Array.isArray(profile.langs) && profile.langs.length)
    ? profile.langs
    : ((preset && preset.defaultLangs) ? preset.defaultLangs.slice() : [defaultLang, "en-US"]);

  let entries = [];
  if (Array.isArray(profile.voices) && profile.voices.length > 0) {
    entries = profile.voices
      .filter(v => v && (v.id || v.label))
      .map(v => ({
        id: String(v.id != null ? v.id : "").trim(),
        label: String(v.label || "").trim(),
        lang: v.lang || defaultLang,
        langs: (Array.isArray(v.langs) && v.langs.length) ? v.langs : defaultLangs,
      }));
  } else {
    const rawVoice = String(profile.voice != null ? profile.voice : "").trim();
    const parts = rawVoice
      ? rawVoice.split(/[,;\n]+/).map(s => s.trim()).filter(Boolean)
      : [preset && preset.defaultVoice != null ? preset.defaultVoice : ""];

    entries = parts.map((id, idx) => {
      let label = "";
      if (parts.length === 1 && profile.voiceLabel && String(profile.voiceLabel).trim()) {
        label = String(profile.voiceLabel).trim();
      } else if (preset && Array.isArray(preset.voices)) {
        const found = preset.voices.find(pv => pv.id === id);
        if (found) label = found.label;
      }
      if (!label) {
        if (id && id.includes(":")) label = id.split(":").pop();
        else label = id || (profile.model || preset.name || ("Voice " + (idx + 1)));
      }
      return {
        id: id,
        label: label,
        lang: defaultLang,
        langs: defaultLangs,
      };
    });
  }

  // Deduplicate labels within the same profile
  const usedLabels = Object.create(null);
  return entries.map(entry => {
    let label = entry.label || entry.id || "Default";
    if (usedLabels[label]) {
      usedLabels[label]++;
      label = label + " (" + (entry.id || usedLabels[label]) + ")";
    } else {
      usedLabels[label] = 1;
    }
    return {
      id: entry.id,
      label: label,
      lang: entry.lang,
      langs: entry.langs,
    };
  });
}

/**
 * CustomApiTtsEngine — Implements Read Aloud TtsEngine interface with LRU cache
 */
function CustomApiTtsEngine() {
  const lruCache = new Map();
  const MAX_CACHE_ENTRIES = 16;

  function fetchCached(key, factory, bypassCache) {
    if (bypassCache) return Promise.resolve().then(factory);
    const existing = lruCache.get(key);
    if (existing) {
      lruCache.delete(key);
      lruCache.set(key, existing);
      return existing;
    }
    const promise = Promise.resolve().then(factory).catch(err => {
      if (lruCache.get(key) === promise) lruCache.delete(key);
      throw err;
    });
    lruCache.set(key, promise);
    while (lruCache.size > MAX_CACHE_ENTRIES) {
      const oldestKey = lruCache.keys().next().value;
      lruCache.delete(oldestKey);
    }
    return promise;
  }

  function isServiceWorkerContext() {
    return typeof window === "undefined" || typeof document === "undefined";
  }

  async function proxyFetch(req) {
    if (isServiceWorkerContext() || typeof bgPageInvoke !== "function") {
      return executeProxyCustomTtsFetch(req);
    }
    return bgPageInvoke("proxyCustomTtsFetch", [req]);
  }

  this.clearCache = function() {
    lruCache.clear();
  };

  this.getVoices = async function(profilesArg) {
    let profiles = profilesArg;
    if (profiles === undefined) {
      try {
        profiles = await getSetting("customTtsProfiles");
      } catch (err) {
        console.error("Failed to read customTtsProfiles", err);
        profiles = [];
      }
    }
    if (!Array.isArray(profiles) || profiles.length === 0) return [];

    const voices = [];
    for (let i = 0; i < profiles.length; i++) {
      const profile = profiles[i];
      if (!profile || profile.enabled === false) continue;
      const profileName = String(profile.name || getCustomTtsPreset(profile.provider).name || "Custom").trim();
      const entries = resolveCustomProfileVoices(profile);
      for (let j = 0; j < entries.length; j++) {
        const entry = entries[j];
        voices.push({
          voiceName: "CustomAPI [" + profileName + "] " + entry.label,
          lang: entry.lang || profile.lang || "zh-CN",
          langs: (Array.isArray(entry.langs) && entry.langs.length) ? entry.langs : ["zh-CN", "en-US"],
          isCustomApi: true,
          customProfileId: profile.id,
          customVoiceId: entry.id,
          provider: profile.provider || "openai-compatible",
          remote: true,
        });
      }
    }
    return voices;
  };

  async function findProfileForVoice(voice) {
    const profiles = (await getSetting("customTtsProfiles")) || [];
    if (!Array.isArray(profiles) || !profiles.length) {
      throw new Error("未找到自定义 TTS 配置，请在选项页重新添加。");
    }
    if (voice.customProfileId) {
      const byId = profiles.find(p => p && p.id === voice.customProfileId);
      if (byId) return byId;
    }
    // Fallback match by voiceName prefix "CustomAPI [ProfileName] ..."
    const m = /^CustomAPI \[([^\]]+)\]\s*(.*)$/.exec(voice.voiceName || "");
    if (m) {
      const byName = profiles.find(p => p && String(p.name || "").trim() === m[1]);
      if (byName) return byName;
    }
    throw new Error("找不到语音对应的自定义 API 配置: " + (voice.voiceName || ""));
  }

  /**
   * Core synthesizer for a CustomTtsProfile.
   * Returns Promise<{ dataUrl: string, contentType: string }>
   */
  this.synthesizeProfile = async function(profile, text, opts) {
    opts = opts || {};
    if (!profile || typeof profile !== "object") {
      throw new Error("无效的自定义 TTS 配置");
    }
    const cleanText = String(text || "").trim();
    if (!cleanText) {
      throw new Error("朗读文本不能为空");
    }

    const provider = profile.provider || "openai-compatible";
    const preset = getCustomTtsPreset(provider);
    const voiceId = opts.voiceId !== undefined
      ? String(opts.voiceId)
      : (resolveCustomProfileVoices(profile)[0]?.id ?? String(profile.voice || preset.defaultVoice || ""));
    const model = String(profile.model || preset.defaultModel || "").trim();
    const format = String(profile.format || preset.defaultFormat || "mp3").trim().toLowerCase();
    const speed = customTtsClamp(profile.speed != null ? profile.speed : 1.0, 0.25, 4.0, 1.0);
    const lang = opts.lang || profile.lang || preset.defaultLang || "zh-CN";
    const apiKey = String(profile.apiKey || "").trim();
    const baseUrl = String(profile.baseUrl || preset.defaultBaseUrl || "").trim();

    if (!baseUrl) {
      throw new Error("请填写接口 Base URL");
    }
    if (preset.fields && preset.fields.apiKeyRequired && !apiKey) {
      throw new Error("请先填写 " + preset.name + " 的 API Key");
    }

    const cacheKey = JSON.stringify([
      profile.id || "draft",
      provider,
      baseUrl,
      model,
      voiceId,
      format,
      speed,
      profile.region || "",
      profile.groupId || "",
      profile.appId || "",
      profile.cluster || "",
      profile.extraParamsJson || "",
      cleanText
    ]);

    return fetchCached(cacheKey, async () => {
      switch (provider) {
        case "openai":
        case "openai-compatible":
        case "siliconflow":
          return synthOpenAiStyle({ profile, provider, baseUrl, apiKey, model, voiceId, format, speed, text: cleanText });
        case "dashscope":
          return synthDashScope({ profile, baseUrl, apiKey, model, voiceId, format, text: cleanText });
        case "elevenlabs":
          return synthElevenLabs({ profile, baseUrl, apiKey, model, voiceId, format, speed, text: cleanText });
        case "azure":
          return synthAzure({ profile, baseUrl, apiKey, voiceId, format, speed, lang, text: cleanText });
        case "fishaudio":
          return synthFishAudio({ profile, baseUrl, apiKey, model, voiceId, format, text: cleanText });
        case "minimax":
          return synthMiniMax({ profile, baseUrl, apiKey, model, voiceId, format, speed, text: cleanText });
        case "volcengine":
          return synthVolcengine({ profile, baseUrl, apiKey, voiceId, format, speed, text: cleanText });
        case "gemini":
          return synthGemini({ profile, baseUrl, apiKey, model, voiceId, text: cleanText });
        case "custom-rest":
          return synthCustomRest({ profile, baseUrl, apiKey, model, voiceId, format, speed, lang, text: cleanText });
        default:
          return synthOpenAiStyle({ profile, provider, baseUrl, apiKey, model, voiceId, format, speed, text: cleanText });
      }
    }, !!opts.bypassCache);
  };

  async function synthOpenAiStyle({ profile, provider, baseUrl, apiKey, model, voiceId, format, speed, text }) {
    const trimmedBase = baseUrl.replace(/\/+$/, "");
    const url = /\/audio\/speech(\?|$)/i.test(trimmedBase)
      ? trimmedBase
      : trimmedBase + "/audio/speech";

    let resolvedVoice = voiceId;
    if (provider === "siliconflow" && resolvedVoice && !resolvedVoice.includes(":") && model && !resolvedVoice.startsWith("speech:")) {
      resolvedVoice = model + ":" + resolvedVoice;
    }

    const extra = customTtsParseExtraParams(profile.extraParamsJson);
    const bodyObj = Object.assign({
      model: model || "tts-1",
      voice: resolvedVoice || "alloy",
      input: text,
      response_format: format || "mp3",
      speed: customTtsClamp(speed, 0.25, 4.0, 1.0),
    }, extra || {});

    const headers = { "Content-Type": "application/json" };
    if (apiKey) headers["Authorization"] = apiKey.startsWith("Bearer ") ? apiKey : ("Bearer " + apiKey);

    const res = await proxyFetch({
      url: url,
      method: "POST",
      headers: headers,
      body: JSON.stringify(bodyObj),
      responseType: "audio",
      audioMime: customTtsFormatToMime(format, "audio/mpeg"),
    });
    if (!res || !res.ok || !res.dataUrl) {
      throw new Error((res && res.error) || "OpenAI TTS 合成失败");
    }
    return { dataUrl: res.dataUrl, contentType: res.contentType };
  }

  async function synthDashScope({ profile, baseUrl, apiKey, model, voiceId, format, text }) {
    const trimmedBase = baseUrl.replace(/\/+$/, "");
    // Support OpenAI-compatible DashScope endpoint if user configured compatible-mode URL
    if (/\/compatible-mode\//i.test(trimmedBase) || /\/audio\/speech(\?|$)/i.test(trimmedBase)) {
      return synthOpenAiStyle({
        profile,
        provider: "openai-compatible",
        baseUrl: trimmedBase,
        apiKey,
        model: model || "qwen-tts",
        voiceId: voiceId || "Cherry",
        format: format || "mp3",
        speed: 1.0,
        text
      });
    }

    const extra = customTtsParseExtraParams(profile.extraParamsJson);
    const bodyObj = {
      model: model || "qwen-tts",
      input: {
        text: text,
        voice: voiceId || "Cherry",
      },
    };
    if (extra) {
      if (extra.input && typeof extra.input === "object") {
        bodyObj.input = Object.assign({}, bodyObj.input, extra.input);
      }
      for (const k of Object.keys(extra)) {
        if (k !== "input") bodyObj[k] = extra[k];
      }
    }

    const res = await proxyFetch({
      url: trimmedBase,
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Authorization": apiKey.startsWith("Bearer ") ? apiKey : ("Bearer " + apiKey),
      },
      body: JSON.stringify(bodyObj),
      responseType: "json",
      audioMime: customTtsFormatToMime(format, "audio/wav"),
    });
    if (!res || !res.ok) {
      throw new Error((res && res.error) || "阿里云百炼 DashScope 合成失败");
    }
    // Direct binary audio case
    if (res.dataUrl) {
      return { dataUrl: res.dataUrl, contentType: res.contentType };
    }
    const json = res.json;
    if (json && json.code && json.message) {
      throw new Error("DashScope 错误 (" + json.code + "): " + json.message);
    }
    const audioObj = (json && json.output && json.output.audio) || {};
    if (audioObj.data) {
      const cleaned = String(audioObj.data).trim();
      if (cleaned.startsWith("data:")) {
        return { dataUrl: cleaned, contentType: "audio/wav" };
      }
      const bytes = customTtsBase64ToBytes(cleaned);
      const mime = customTtsDetectAudioMime(bytes, customTtsFormatToMime(format, "audio/wav"));
      return { dataUrl: "data:" + mime + ";base64," + cleaned, contentType: mime };
    }
    if (audioObj.url) {
      const audioRes = await proxyFetch({
        url: audioObj.url,
        method: "GET",
        headers: {},
        responseType: "audio",
        audioMime: customTtsFormatToMime(format, "audio/wav"),
      });
      if (!audioRes || !audioRes.ok || !audioRes.dataUrl) {
        throw new Error((audioRes && audioRes.error) || "拉取 DashScope 音频链接失败");
      }
      return { dataUrl: audioRes.dataUrl, contentType: audioRes.contentType };
    }
    throw new Error("DashScope 响应中未找到 output.audio.url 或 output.audio.data");
  }

  async function synthElevenLabs({ profile, baseUrl, apiKey, model, voiceId, format, speed, text }) {
    if (!voiceId) throw new Error("请填写 ElevenLabs Voice ID");
    const trimmedBase = baseUrl.replace(/\/+$/, "");
    let url = /\/text-to-speech\//i.test(trimmedBase)
      ? trimmedBase
      : (trimmedBase + "/text-to-speech/" + encodeURIComponent(voiceId));
    if (!url.includes("output_format=")) {
      const outFmt = format === "opus" ? "opus_48000_64" : "mp3_44100_128";
      url += (url.includes("?") ? "&" : "?") + "output_format=" + outFmt;
    }

    const extra = customTtsParseExtraParams(profile.extraParamsJson);
    const voiceSettings = {
      stability: 0.5,
      similarity_boost: 0.75,
    };
    if (speed !== 1.0) {
      voiceSettings.speed = customTtsClamp(speed, 0.7, 1.2, 1.0);
    }
    const bodyObj = Object.assign({
      text: text,
      model_id: model || "eleven_multilingual_v2",
      voice_settings: voiceSettings,
    }, extra || {});

    const res = await proxyFetch({
      url: url,
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Accept": format === "opus" ? "audio/ogg" : "audio/mpeg",
        "xi-api-key": apiKey,
      },
      body: JSON.stringify(bodyObj),
      responseType: "audio",
      audioMime: format === "opus" ? "audio/ogg" : "audio/mpeg",
    });
    if (!res || !res.ok || !res.dataUrl) {
      throw new Error((res && res.error) || "ElevenLabs 合成失败");
    }
    return { dataUrl: res.dataUrl, contentType: res.contentType };
  }

  async function synthAzure({ profile, baseUrl, apiKey, voiceId, format, speed, lang, text }) {
    const region = String(profile.region || "eastasia").trim();
    if (!region) throw new Error("请填写 Azure 区域（例如 eastasia / eastus）");
    const resolvedVoice = voiceId || "zh-CN-XiaoxiaoNeural";
    const url = baseUrl.replace(/\{\{\s*region\s*\}\}|\{region\}/gi, encodeURIComponent(region));

    const langMatch = /^([a-z]{2,3}-[A-Z]{2})/.exec(resolvedVoice);
    const xmlLang = (langMatch && langMatch[1]) || lang || "zh-CN";

    let outputFormat = "audio-24khz-96kbitrate-mono-mp3";
    let audioMime = "audio/mpeg";
    if (format === "opus" || format === "ogg") {
      outputFormat = "ogg-48khz-16bit-mono-opus";
      audioMime = "audio/ogg";
    } else if (format === "wav") {
      outputFormat = "riff-24khz-16bit-mono-pcm";
      audioMime = "audio/wav";
    }

    const escaped = customTtsXmlEscape(text);
    const rateDelta = Math.round((customTtsClamp(speed, 0.5, 2.0, 1.0) - 1) * 100);
    const inner = rateDelta !== 0
      ? `<prosody rate="${rateDelta >= 0 ? "+" : ""}${rateDelta}%">${escaped}</prosody>`
      : escaped;
    const ssml = `<speak version='1.0' xml:lang='${customTtsXmlEscape(xmlLang)}'><voice name='${customTtsXmlEscape(resolvedVoice)}'>${inner}</voice></speak>`;

    const res = await proxyFetch({
      url: url,
      method: "POST",
      headers: {
        "Ocp-Apim-Subscription-Key": apiKey,
        "Content-Type": "application/ssml+xml",
        "X-Microsoft-OutputFormat": outputFormat,
        "User-Agent": "ReadAloudStudio",
      },
      body: ssml,
      responseType: "audio",
      audioMime: audioMime,
    });
    if (!res || !res.ok || !res.dataUrl) {
      throw new Error((res && res.error) || "Azure Speech 合成失败");
    }
    return { dataUrl: res.dataUrl, contentType: res.contentType };
  }

  async function synthFishAudio({ profile, baseUrl, apiKey, model, voiceId, format, text }) {
    const extra = customTtsParseExtraParams(profile.extraParamsJson);
    const bodyObj = Object.assign({
      text: text,
      format: format || "mp3",
    }, voiceId ? { reference_id: voiceId } : {}, extra || {});

    const headers = {
      "Content-Type": "application/json",
      "Authorization": apiKey.startsWith("Bearer ") ? apiKey : ("Bearer " + apiKey),
    };
    if (model) headers["model"] = model;

    const res = await proxyFetch({
      url: baseUrl,
      method: "POST",
      headers: headers,
      body: JSON.stringify(bodyObj),
      responseType: "audio",
      audioMime: customTtsFormatToMime(format, "audio/mpeg"),
    });
    if (!res || !res.ok || !res.dataUrl) {
      throw new Error((res && res.error) || "Fish Audio 合成失败");
    }
    return { dataUrl: res.dataUrl, contentType: res.contentType };
  }

  async function synthMiniMax({ profile, baseUrl, apiKey, model, voiceId, format, speed, text }) {
    const groupId = String(profile.groupId || "").trim();
    if (!groupId && /groupId/i.test(baseUrl)) {
      throw new Error("请填写 MiniMax GroupId");
    }
    let url = baseUrl.replace(/\{\{\s*groupId\s*\}\}|\{groupId\}/gi, encodeURIComponent(groupId));
    if (groupId && !/GroupId=/i.test(url)) {
      url += (url.includes("?") ? "&" : "?") + "GroupId=" + encodeURIComponent(groupId);
    }

    const extra = customTtsParseExtraParams(profile.extraParamsJson);
    const fmt = (format === "wav" || format === "flac") ? format : "mp3";
    const bodyObj = Object.assign({
      model: model || "speech-02-hd",
      text: text,
      stream: false,
      voice_setting: {
        voice_id: voiceId || "female-shaonv",
        speed: customTtsClamp(speed, 0.5, 2.0, 1.0),
        vol: 1.0,
        pitch: 0,
      },
      audio_setting: {
        sample_rate: 32000,
        bitrate: 128000,
        format: fmt,
        channel: 1,
      },
    }, extra || {});

    const res = await proxyFetch({
      url: url,
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Authorization": apiKey.startsWith("Bearer ") ? apiKey : ("Bearer " + apiKey),
      },
      body: JSON.stringify(bodyObj),
      responseType: "json",
    });
    if (!res || !res.ok) {
      throw new Error((res && res.error) || "MiniMax T2A 合成失败");
    }
    const json = res.json || {};
    if (json.base_resp && json.base_resp.status_code && json.base_resp.status_code !== 0) {
      throw new Error("MiniMax 错误 (" + json.base_resp.status_code + "): " + (json.base_resp.status_msg || "合成失败"));
    }
    const audioField = json.data && json.data.audio;
    if (!audioField) {
      throw new Error("MiniMax 响应中缺少 data.audio 字段");
    }
    const mime = customTtsFormatToMime(fmt, "audio/mpeg");
    if (/^https?:\/\//i.test(audioField)) {
      const audioRes = await proxyFetch({ url: audioField, method: "GET", headers: {}, responseType: "audio", audioMime: mime });
      if (!audioRes || !audioRes.ok || !audioRes.dataUrl) {
        throw new Error((audioRes && audioRes.error) || "拉取 MiniMax 音频链接失败");
      }
      return { dataUrl: audioRes.dataUrl, contentType: audioRes.contentType };
    }
    if (/^data:audio\//i.test(audioField)) {
      return { dataUrl: audioField, contentType: mime };
    }
    // MiniMax T2A v2 returns hex-encoded binary audio by default
    const trimmed = String(audioField).trim();
    const isHex = trimmed.length % 2 === 0 && /^[0-9a-fA-F]+$/.test(trimmed);
    const b64 = isHex ? customTtsHexToBase64(trimmed) : trimmed;
    return { dataUrl: "data:" + mime + ";base64," + b64, contentType: mime };
  }

  async function synthVolcengine({ profile, baseUrl, apiKey, voiceId, format, speed, text }) {
    const appId = String(profile.appId || "").trim();
    const cluster = String(profile.cluster || "volcano_tts").trim();
    if (!appId) throw new Error("请填写火山引擎 AppID");

    const extra = customTtsParseExtraParams(profile.extraParamsJson);
    const encoding = (format === "wav" || format === "ogg_opus")
      ? format
      : (format === "opus" || format === "ogg") ? "ogg_opus" : "mp3";
    const reqid = (typeof crypto !== "undefined" && crypto.randomUUID)
      ? crypto.randomUUID()
      : ("ra-" + Date.now() + "-" + Math.random().toString(36).slice(2, 10));

    const bodyObj = Object.assign({
      app: {
        appid: appId,
        token: "access_token",
        cluster: cluster,
      },
      user: {
        uid: "read-aloud-studio",
      },
      audio: {
        voice_type: voiceId || "zh_female_cancan_mars_bigtts",
        encoding: encoding,
        speed_ratio: customTtsClamp(speed, 0.2, 3.0, 1.0),
        volume_ratio: 1.0,
        pitch_ratio: 1.0,
      },
      request: {
        reqid: reqid,
        text: text,
        text_type: "plain",
        operation: "query",
      },
    }, extra || {});

    const authHeader = /^Bearer;/i.test(apiKey) ? apiKey : ("Bearer;" + apiKey);
    const res = await proxyFetch({
      url: baseUrl,
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Authorization": authHeader,
      },
      body: JSON.stringify(bodyObj),
      responseType: "json",
    });
    if (!res || !res.ok) {
      throw new Error((res && res.error) || "火山引擎 TTS 合成失败");
    }
    const json = res.json || {};
    if (json.code !== 3000) {
      throw new Error("火山引擎错误 (" + json.code + "): " + (json.message || "合成失败"));
    }
    if (!json.data) {
      throw new Error("火山引擎响应中缺少音频数据 data");
    }
    const mime = customTtsFormatToMime(encoding, "audio/mpeg");
    return { dataUrl: "data:" + mime + ";base64," + String(json.data).trim(), contentType: mime };
  }

  async function synthGemini({ profile, baseUrl, apiKey, model, voiceId, text }) {
    const resolvedModel = model || "gemini-2.5-flash-preview-tts";
    const url = baseUrl.replace(/\{\{\s*model\s*\}\}|\{model\}/gi, encodeURIComponent(resolvedModel));
    const extra = customTtsParseExtraParams(profile.extraParamsJson);

    const bodyObj = Object.assign({
      contents: [
        {
          parts: [{ text: text }]
        }
      ],
      generationConfig: {
        responseModalities: ["AUDIO"],
        speechConfig: {
          voiceConfig: {
            prebuiltVoiceConfig: {
              voiceName: voiceId || "Kore"
            }
          }
        }
      }
    }, extra || {});

    const res = await proxyFetch({
      url: url,
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-goog-api-key": apiKey,
      },
      body: JSON.stringify(bodyObj),
      responseType: "json",
    });
    if (!res || !res.ok) {
      throw new Error((res && res.error) || "Gemini TTS 合成失败");
    }
    const json = res.json || {};
    const parts = (json.candidates && json.candidates[0] && json.candidates[0].content && json.candidates[0].content.parts) || [];
    const audioPart = parts.find(p => p && (p.inlineData || p.inline_data));
    const inlineData = audioPart && (audioPart.inlineData || audioPart.inline_data);
    if (!inlineData || !inlineData.data) {
      throw new Error("Gemini 响应中未包含音频数据（inlineData）");
    }
    const rawMime = String(inlineData.mimeType || inlineData.mime_type || "audio/L16;codec=pcm;rate=24000");
    if (/audio\/(L16|pcm)/i.test(rawMime) || /codec=pcm/i.test(rawMime)) {
      const rateMatch = /rate=(\d+)/i.exec(rawMime);
      const sampleRate = rateMatch ? Number(rateMatch[1]) : 24000;
      const dataUrl = customTtsPcmToWavDataUrl(inlineData.data, sampleRate, 1, 16);
      return { dataUrl: dataUrl, contentType: "audio/wav" };
    }
    const cleanMime = rawMime.split(";")[0].trim() || "audio/wav";
    return {
      dataUrl: "data:" + cleanMime + ";base64," + String(inlineData.data).trim(),
      contentType: cleanMime,
    };
  }

  async function synthCustomRest({ profile, baseUrl, apiKey, model, voiceId, format, speed, lang, text }) {
    const vars = {
      text: text,
      voice: voiceId,
      model: model,
      speed: speed,
      lang: lang,
      format: format,
      apiKey: apiKey,
      region: profile.region || "",
      groupId: profile.groupId || "",
      appId: profile.appId || "",
      cluster: profile.cluster || "",
    };

    const url = customTtsRenderTemplate(baseUrl, vars, "url");
    const method = (profile.method || "POST").toUpperCase();
    const audioMime = String(profile.audioMime || customTtsFormatToMime(format, "audio/mpeg")).trim();

    let headers = {};
    const rawHeaders = String(profile.headersJson || "").trim();
    if (rawHeaders) {
      try {
        const renderedHeaders = customTtsRenderTemplate(rawHeaders, vars, "json");
        headers = JSON.parse(renderedHeaders);
      } catch (err) {
        throw new Error("自定义 Headers JSON 格式错误: " + err.message);
      }
    } else if (method !== "GET") {
      headers["Content-Type"] = "application/json";
      if (apiKey) headers["Authorization"] = "Bearer " + apiKey;
    }

    let body = undefined;
    if (method !== "GET" && method !== "HEAD") {
      const rawBody = String(profile.bodyTemplate || "").trim();
      if (rawBody) {
        const looksJson = rawBody.startsWith("{") || rawBody.startsWith("[") ||
          Object.keys(headers).some(k => k.toLowerCase() === "content-type" && String(headers[k]).toLowerCase().includes("json"));
        body = customTtsRenderTemplate(rawBody, vars, looksJson ? "json" : "raw");
      } else {
        body = JSON.stringify({ text, voice: voiceId, model, speed, lang, format });
      }
    }

    const respMode = profile.responseType || "audio";
    if (respMode === "audio") {
      const res = await proxyFetch({
        url: url,
        method: method,
        headers: headers,
        body: body,
        responseType: "audio",
        audioMime: audioMime,
      });
      if (!res || !res.ok || !res.dataUrl) {
        throw new Error((res && res.error) || "自定义 REST TTS 合成失败");
      }
      return { dataUrl: res.dataUrl, contentType: res.contentType };
    }

    const res = await proxyFetch({
      url: url,
      method: method,
      headers: headers,
      body: body,
      responseType: "json",
      audioMime: audioMime,
    });
    if (!res || !res.ok) {
      throw new Error((res && res.error) || "自定义 REST TTS 合成失败");
    }
    if (res.dataUrl) {
      return { dataUrl: res.dataUrl, contentType: res.contentType };
    }
    const extracted = customTtsGetByPath(res.json, profile.responsePath || "data.audio");
    if (!extracted || typeof extracted !== "string") {
      throw new Error("未能从响应 JSON 路径 '" + (profile.responsePath || "data.audio") + "' 中提取到有效音频字段");
    }

    if (respMode === "json-url") {
      const audioRes = await proxyFetch({
        url: extracted.trim(),
        method: "GET",
        headers: {},
        responseType: "audio",
        audioMime: audioMime,
      });
      if (!audioRes || !audioRes.ok || !audioRes.dataUrl) {
        throw new Error((audioRes && audioRes.error) || "拉取响应中的音频 URL 失败");
      }
      return { dataUrl: audioRes.dataUrl, contentType: audioRes.contentType };
    }

    // json-base64
    const trimmed = extracted.trim();
    if (/^data:audio\//i.test(trimmed)) {
      return { dataUrl: trimmed, contentType: audioMime };
    }
    const isHex = trimmed.length > 64 && trimmed.length % 2 === 0 && /^[0-9a-fA-F]+$/.test(trimmed);
    const b64 = isHex ? customTtsHexToBase64(trimmed) : trimmed;
    return { dataUrl: "data:" + audioMime + ";base64," + b64, contentType: audioMime };
  }

  async function getAudioUrl(utterance, options) {
    const voice = options && options.voice;
    if (!voice) throw new Error("未选择自定义 TTS 语音");
    const profile = await findProfileForVoice(voice);
    const result = await this.synthesizeProfile(profile, utterance, {
      voiceId: voice.customVoiceId,
      lang: options.lang || voice.lang,
    });
    return result.dataUrl;
  }

  this.speak = function(utterance, options, playbackState$) {
    const urlPromise = getAudioUrl.call(this, utterance, options);
    return playAudio(urlPromise, options, playbackState$);
  };

  this.prefetch = function(utterance, options) {
    getAudioUrl.call(this, utterance, options).catch(console.error);
  };
}

var customApiTtsEngine = new CustomApiTtsEngine();

globalThis.CUSTOM_TTS_PRESETS = CUSTOM_TTS_PRESETS;
globalThis.CUSTOM_TTS_PRESETS_MAP = CUSTOM_TTS_PRESETS_MAP;
globalThis.getCustomTtsPreset = getCustomTtsPreset;
globalThis.executeProxyCustomTtsFetch = executeProxyCustomTtsFetch;
globalThis.resolveCustomProfileVoices = resolveCustomProfileVoices;
globalThis.CustomApiTtsEngine = CustomApiTtsEngine;
globalThis.customApiTtsEngine = customApiTtsEngine;
