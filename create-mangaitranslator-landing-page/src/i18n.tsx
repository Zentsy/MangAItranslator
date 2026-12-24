import { createContext, useContext, useEffect, useState, type ReactNode } from "react";

export type Language = "en" | "pt";

const STORAGE_KEY = "mangai-site-lang";

export type TickerItem = { t: string; brush?: boolean };

export type SiteCopy = {
  meta: {
    title: string;
    description: string;
  };
  nav: {
    logoAlt: string;
    links: {
      features: string;
      flow: string;
      engines: string;
      inside: string;
      roadmap: string;
    };
    download: string;
    switcherAria: string;
    enAria: string;
    ptAria: string;
  };
  opening: {
    mitBadge: string;
    eyebrow: string;
    h1Top: string;
    h1Accent: string;
    h1AfterAccent: string;
    h1Outline: string;
    leadPre: string;
    leadBold1: string;
    leadMid: string;
    leadBold2: string;
    leadEnd: string;
    github: string;
    kofi: string;
    microcopy: string;
    appLocaleBadge: string;
    appLocaleTitle: string;
    appLocaleDesc: string;
    betaStamp: string;
    desktopAlt: string;
    desktopCaption: string;
    androidAlt: string;
    androidCaption: string;
    speechBubble: string;
    stats: Array<{ big: string; small: string; jp: string; verm: boolean }>;
  };
  features: {
    eyebrow: string;
    titleLines: [string, string];
    titleOutline: string;
    desc: string;
    viewSource: string;
    items: Array<{
      title: string;
      desc: string;
      tags: string[];
    }>;
    batch: {
      burst: string;
      pacingEta: string;
      queuedPrefix: string;
      done: string;
      running: string;
      queued: string;
      footnote: string;
    };
  };
  flow: {
    eyebrow: string;
    titleLine1: string;
    titlePre: string;
    titleAccent: string;
    readNote: string;
    steps: Array<{
      title: string;
      desc: string;
    }>;
    shortcutMerge: string;
    shortcutSwap: string;
  };
  engines: {
    eyebrow: string;
    titlePre: string;
    titleOutline: string;
    desc: string;
    gemini: {
      badge: string;
      desc: string;
      chips: string[];
    };
    chatgpt: {
      badge: string;
      name: string;
      desc: string;
      chips: string[];
    };
    groq: {
      badge: string;
      desc: string;
    };
    others: Array<{
      name: string;
      tag: string;
      desc: string;
    }>;
    modelsHeading: string;
    models: Array<{ label: string; isNew: boolean }>;
    newBadge: string;
    disclaimerBeforeLink: string;
    disclaimerLink: string;
  };
  gallery: {
    eyebrow: string;
    titlePre: string;
    titleAccent: string;
    desc: (version: string) => string;
    captions: Record<string, string>;
    quote: string;
    quoteCredit: string;
  };
  changelog: {
    eyebrow: string;
    title: string;
    summary: string;
    notesCta: string;
    items: Array<{ title: string; desc: string }>;
  };
  roadmap: {
    eyebrow: string;
    titlePre: string;
    titleOutline: string;
    subtitle: string;
    columns: Array<{
      title: string;
      jp: string;
      tone: "ink" | "paper" | "ghost";
      items: string[];
    }>;
  };
  download: {
    eyebrow: string;
    titleLine1: string;
    titleAccent: string;
    desc: string;
    releases: string;
    kofi: string;
    micro: (version: string) => string;
    specsTitle: string;
    specs: (version: string) => Array<{ k: string; v: string }>;
    smartScreen: {
      title: string;
      beforeBold1: string;
      bold1: string;
      between: string;
      bold2: string;
      after: string;
    };
    playProtect: {
      title: string;
      beforeBold: string;
      bold: string;
      after: string;
    };
    responsibleUse: string;
  };
  footer: {
    logoAlt: string;
    taglinePre: string;
    taglineBold1: string;
    taglineMid: string;
    taglineBold2: string;
    taglineEnd: string;
    craftNote: string;
    projectHeading: string;
    projectLinks: {
      github: string;
      release: (version: string) => string;
      license: string;
      bug: string;
      roadmap: string;
    };
    communityHeading: string;
    kofi: string;
    suggest: string;
    star: string;
    status: string;
    copyright: string;
    betaLabel: string;
  };
  ticker: TickerItem[];
};

export const COPY: Record<Language, SiteCopy> = {
  en: {
    meta: {
      title: "MangAI Translator — AI translates with you, not for you",
      description:
        "MangAI Translator — open source desktop and Android app for AI-assisted manga and comic localization. AI translates with you, not for you. English app UI coming soon.",
    },
    nav: {
      logoAlt: "MangAI Logo",
      links: {
        features: "Features",
        flow: "Workflow",
        engines: "Engines",
        inside: "Inside",
        roadmap: "Roadmap",
      },
      download: "DOWNLOAD",
      switcherAria: "Select website language",
      enAria: "Switch language to English",
      ptAria: "Mudar idioma para Português",
    },
    opening: {
      mitBadge: "MIT LICENSE",
      eyebrow: "Assisted manga & comic localization",
      h1Top: "AI TRANSLATES",
      h1Accent: "WITH",
      h1AfterAccent: " YOU,",
      h1Outline: "NOT FOR YOU.",
      leadPre: "Import a chapter, generate an AI draft, review it ",
      leadBold1: "bubble by bubble",
      leadMid: ", and export clean text without losing page context. Now on ",
      leadBold2: "Windows and Android",
      leadEnd: ", open source and built your way.",
      github: "GITHUB",
      kofi: "support on ko-fi ↗",
      microcopy: "free · no account required · your keys stay on your device",
      appLocaleBadge: "EN SOON",
      appLocaleTitle: "English app localization is coming soon",
      appLocaleDesc:
        "The desktop and Android app UI is currently in Portuguese. AI translation output already supports English, Portuguese (PT-BR), and Spanish.",
      betaStamp: "BETA · 試験版",
      desktopAlt: "MangAI Translator on Windows — side-by-side editor",
      desktopCaption: "windows · side-by-side editor",
      androidAlt: "MangAI Translator on Android — translate and read on mobile",
      androidCaption: "android · apk",
      speechBubble: "on PC and mobile",
      stats: [
        { big: "6", small: "AI engines", jp: "エンジン", verm: false },
        { big: "100+", small: "pages · ULTRA mode", jp: "雷", verm: true },
        { big: ".DOCX", small: "editorial export", jp: "出力", verm: false },
        { big: "100%", small: "open source · MIT", jp: "無料", verm: false },
      ],
    },
    features: {
      eyebrow: "/// what it does",
      titleLines: ["Complete", "toolkit"],
      titleOutline: "for translators.",
      desc: "The editor is the heart of the app: batch queue, persistent glossary, context memory, and shortcuts built around your workflow — from raw to final script.",
      viewSource: "VIEW SOURCE CODE",
      items: [
        {
          title: "Smart import",
          desc: "Whole chapter folders or single pages, with automatic neighboring-page detection so nothing ever falls out of order.",
          tags: ["chapters", "single pages"],
        },
        {
          title: "ULTRA mode (100+ pages)",
          desc: "Queue full chapters or long webtoons with automatic pacing, auto-slicing, pause/resume, and failed-page retry while you keep reviewing.",
          tags: ["ultra mode", "100+ pages", "webtoons"],
        },
        {
          title: "Persistent glossary",
          desc: "Terms, character names, and attack names saved locally per project and sent right inside the AI prompt. Consistency from chapter 1 to 200.",
          tags: ["saved locally", "per project"],
        },
        {
          title: "Short-term memory",
          desc: "Context carries over between consecutive pages to keep pronouns, tone, and ongoing dialogue consistent.",
          tags: ["cross-page context"],
        },
        {
          title: "Review shortcuts",
          desc: "M merges adjacent bubbles, S swaps reading order, and full navigation flows right from the keyboard. Your hands never leave the home row.",
          tags: ["M = merge", "S = swap"],
        },
        {
          title: "Encrypted key vault",
          desc: "API keys and ChatGPT sessions stay encrypted on your own device. No plaintext password files sitting in a folder.",
          tags: ["local vault", "encrypted"],
        },
        {
          title: "Block editor",
          desc: "Review drafts block by block while preserving editorial markers — narration boxes, shouts, thoughts, double bubbles, and SFX stay intact.",
          tags: ["editorial markers"],
        },
        {
          title: "Export & auto-update",
          desc: "Save your final script as .txt or .docx without leaving the workflow, and let the app check and install updates on its own.",
          tags: [".txt", ".docx", "updater"],
        },
      ],
      batch: {
        burst: "5× BURST",
        pacingEta: "auto pacing · ETA",
        queuedPrefix: "/120 pages processed · engine: ",
        done: "DONE",
        running: "TRANSLATING",
        queued: "QUEUED…",
        footnote: "glossary: 42 terms · webtoon slicing · instant save · pause/resume",
      },
    },
    flow: {
      eyebrow: "/// quick workflow",
      titleLine1: "From raw to .docx",
      titlePre: "in ",
      titleAccent: "5 panels.",
      readNote: "read right to left, like a good manga",
      steps: [
        {
          title: "Pick an engine",
          desc: "Gemini, ChatGPT (OAuth Plan), Groq, OpenRouter, or 100% local with LM Studio and Ollama.",
        },
        {
          title: "Import a chapter",
          desc: "Full folder or single pages — neighboring pages are detected automatically.",
        },
        {
          title: "Run AI Draft",
          desc: "A single page or a whole batch, with a live progress monitor.",
        },
        {
          title: "Review the blocks",
          desc: "Glossary in prompt, M merges bubbles, S swaps reading order.",
        },
        {
          title: "Export the script",
          desc: "Finished chapter in .txt or .docx, ready for lettering and release.",
        },
      ],
      shortcutMerge: "merges adjacent bubbles · ",
      shortcutSwap: " swaps reading order · full keyboard navigation",
    },
    engines: {
      eyebrow: "/// AI engines",
      titlePre: "Choose your ",
      titleOutline: "engine.",
      desc: "Frontier cloud models, your ChatGPT subscription, or local GPU — your keys stay encrypted right on your device.",
      gemini: {
        badge: "★ RECOMMENDED",
        desc: "Best overall experience for quality, OCR, and consistency — with native Gemini 4 Hydrogen & Argon reading bubbles straight off the page.",
        chips: ["GEMINI 4 HYDROGEN", "1M TOKENS", "STRONG OCR"],
      },
      chatgpt: {
        badge: "★ NEW · OAUTH BETA",
        name: "ChatGPT (Plan)",
        desc: "Connect your ChatGPT Plus, Pro, Go, or Business subscription via OAuth 2.0 right inside the app — no separate API key or extra API credits needed.",
        chips: ["NO API KEY", "PLUS / PRO / GO", "AES-256 VAULT"],
      },
      groq: {
        badge: "⚡ TURBO",
        desc: "Near-instant speed on lighter pages running on LPU hardware with Qwen 3.8 27B.",
      },
      others: [
        {
          name: "OpenRouter Auto",
          tag: "FREE",
          desc: "Automatically picks free vision models with safe fallback — and fixes duplicated, empty, or malformed responses along the way.",
        },
        {
          name: "LM Studio",
          tag: "LOCAL · GPU",
          desc: "The best local option today: GPU acceleration and modern vision models like Qwen 3 VL, with nothing leaving your machine.",
        },
        {
          name: "Ollama",
          tag: "LOCAL",
          desc: "Simple, experimental local option for anyone already running the Ollama ecosystem.",
        },
      ],
      modelsHeading: "Latest-gen models supported →",
      models: [
        { label: "Gemini 4 Hydrogen", isNew: true },
        { label: "ChatGPT (OAuth Plan · Beta)", isNew: true },
        { label: "Gemini 4 Argon", isNew: true },
        { label: "Gemini 3.8 Flash", isNew: false },
        { label: "Claude Fable 5.2", isNew: true },
        { label: "Claude Sonnet 5.5", isNew: true },
        { label: "GPT-6 Astra", isNew: true },
        { label: "Qwen 4 Max", isNew: true },
        { label: "Qwen 3.8 27B · Groq", isNew: false },
      ],
      newBadge: "NEW",
      disclaimerBeforeLink:
        "ChatGPT OAuth login requires an active paid subscription (Plus, Pro, Go, or Business) per OpenAI policy. On free OpenRouter models, output quality depends on whichever model is currently available — ",
      disclaimerLink: "always review before publishing.",
    },
    gallery: {
      eyebrow: "/// inside the app",
      titlePre: "The editor is the ",
      titleAccent: "heart.",
      desc: (version) =>
        `Real captures from ${version} (Windows & Android) — hover a shot to straighten it on the drawing board. (App UI is currently in Portuguese; English localization is coming soon.)`,
      captions: {
        "editor.png": "block-by-block review + batch monitor",
        "home.png": "dashboard & recent projects",
        "batch.png": "ULTRA mode (100+ pages & webtoons)",
        "glossario.png": "saved terms per project",
        "exportar.png": ".txt / .docx export",
        "configs.png": "engines & models",
        "tema-claro.png": "daylight editorial theme",
        "android-inicio.png": "Android app · Night Kissa",
        "android-ajustes.png": "Android · cloud & light theme",
        "feedback.png": "login-free feedback channel",
      },
      quote: "“AI translates with you — the rest is lettering.”",
      quoteCredit: "project philosophy · README",
    },
    changelog: {
      eyebrow: "/// changelog",
      title: "What's new in",
      summary:
        "Official Android app (APK), .cbz/.zip chapter imports, .mangai packages to move work between PC and phone, in-app feedback channel, and ULTRA batch translation for 100+ pages.",
      notesCta: "FULL RELEASE NOTES ↗",
      items: [
        {
          title: "Official Android App (APK arm64-v8a)",
          desc: "Dedicated mobile UI with Night Kissa and Paper Light themes, floating bottom bar, 4-step guide, swipe page turning, thumbnail scrubber, free zoom, and in-app updates.",
        },
        {
          title: ".CBZ / .ZIP Import & .mangai Package (PC ↔ Mobile)",
          desc: "Open archived chapters straight inside the app and share complete projects (images, translations, and glossary) between Windows and Android in a single file.",
        },
        {
          title: "Anonymous Feedback Channel (Desktop & Android)",
          desc: "Report bugs, pitch ideas, or send feedback directly from inside the app without signing in to GitHub.",
        },
        {
          title: "ULTRA Batch Translation Mode (100+ Pages & Webtoons)",
          desc: "Pick Untranslated, All, Custom Range, or Next N with Safe/Fast/ULTRA profiles, automatic pacing, long-webtoon slicing, Pause/Resume/Cancel, and Retry Failed.",
        },
        {
          title: "Sign in with ChatGPT (OAuth 2.0 · Beta)",
          desc: "ChatGPT Plus, Pro, Go, and Business subscribers can link their account directly in the app without creating a separate API key, backed by an AES-256-GCM encrypted vault and dynamic model catalog.",
        },
        {
          title: "Instant Saving & Stability",
          desc: "Every translated page saves immediately without freezing the UI, with fast loading even on large chapters and hardened security.",
        },
        {
          title: "Smart Zoom Fit on the Editor Canvas",
          desc: "Tall vertical pages and double spreads now fit cleanly at 100% (and on Reset), keeping bubble overlay boxes aligned and long strips readable.",
        },
        {
          title: "Untranslated-English Guard (Gemini)",
          desc: "Uses native systemInstruction, preserves translation profiles across retries, and auto-repairs blocks if lightweight models like Gemini 3.5 Flash-Lite return untranslated English.",
        },
        {
          title: "Security Hardening & Windowless DEV Launcher",
          desc: "All 38 Dependabot alerts cleared across Rust/Tauri and npm (tauri 2.12.7, zip 9.7.3, rustls 0.23.46) plus the Abrir-MangAI.vbs launcher for Windows.",
        },
        {
          title: "Gemini 4 Hydrogen & New AI Models",
          desc: "Added Gemini 4 Hydrogen (recommended 1M-token default), Gemini 4 Argon, Claude Fable 5.2 / Sonnet 5.5, GPT-6 Astra, and Qwen 4 Max with a ★ NEW badge.",
        },
        {
          title: "English System Prompts & Multimodal Engineering",
          desc: "System instructions rewritten in technical English for tighter semantic fidelity and strict JSON schema compliance, outputting directly in your chosen target language.",
        },
        {
          title: "Paper Light Design System (Raw Washi)",
          desc: "Tactile, high-contrast visual identity inspired by traditional Washi paper, India ink, and Hanko stamps for comfortable daylight editing sessions.",
        },
        {
          title: "Second Pass Naturalness Polish",
          desc: "Optional AI refinement pass after the initial draft to make dialogue flow naturally and expressively while keeping each bubble's dramatic context intact.",
        },
        {
          title: "Direct Japanese Raw Translation Preset",
          desc: "High-precision prompt engineering for raw Japanese comics, disambiguating homophone kanji, furigana, and vertical reading order (tategaki).",
        },
        {
          title: "Translation Profiles by Medium",
          desc: "Dedicated presets for Manga (JP), Manhwa (KR), Manhua (CN), and Comics (US) with tone controls (Natural, Informal, Formal, Raw) and a live prompt inspector.",
        },
        {
          title: "Custom Vector Iconography",
          desc: "Replaced generic icons with original pure-SVG artwork: G-pens, inkwells, Hanko stamps, and manga speech bubbles — trimming 1.8 MB from the bundle.",
        },
        {
          title: "Stabilized OpenRouter Auto-Free",
          desc: "Smart free vision-model router with instant fallback, <think> token stripping, and an extended 4,096-token ceiling.",
        },
        {
          title: "Batch Translation & Local Glossary",
          desc: "Continuous processing queue with live progress tracking and per-project lexical memory for consistent storytelling.",
        },
      ],
    },
    roadmap: {
      eyebrow: "/// roadmap",
      titlePre: "Where we're ",
      titleOutline: "headed.",
      subtitle: "built in public — every issue becomes a panel on this board",
      columns: [
        {
          title: "Next Cycle: v0.6.0",
          jp: "次の改善",
          tone: "ink",
          items: [
            "English app UI localization (desktop & Android)",
            "Manga aggregator integration (pull pages straight in to translate)",
            "Mobile reading modes (horizontal paged and continuous vertical scroll)",
            "Glossary import and export in CSV/JSON",
          ],
        },
        {
          title: "Up Next: v0.7.0",
          jp: "吹き出し",
          tone: "paper",
          items: [
            "Automatic speech-bubble detection on the page",
            "AI-assisted bubble cleaning and redraw",
            "Typesetting preview with classic manga fonts",
          ],
        },
        {
          title: "Vision v1.0.0",
          jp: "未来",
          tone: "ghost",
          items: [
            "Windows code signing — goodbye, SmartScreen warning",
            "Official multiplatform builds: native Linux and macOS installers",
            "100% offline translation with bundled runtime and local models",
          ],
        },
      ],
    },
    download: {
      eyebrow: "/// download",
      titleLine1: "Ready to",
      titleAccent: "translate?",
      desc: "Grab the installer, hook up your favorite engine, and start today's chapter. Public beta — today's issue is tomorrow's roadmap.",
      releases: "releases",
      kofi: "ko-fi",
      micro: (version) =>
        `${version} · .exe installer & arm64 APK · no account, no hidden telemetry`,
      specsTitle: "tech sheet",
      specs: (version) => [
        { k: "version", v: `${version} · public beta` },
        { k: "platforms", v: "Windows x64 (.exe) & Android (.apk)" },
        { k: "app ui", v: "PT-BR · English coming soon" },
        { k: "stack", v: "Tauri v2 · Rust · React" },
        { k: "license", v: "MIT — open source" },
        { k: "updates", v: "automatic on Windows & Android" },
        { k: "security", v: "encrypted local key vault" },
      ],
      smartScreen: {
        title: "Windows · SmartScreen warning?",
        beforeBold1:
          "Because MangAI is a free, independent app, Windows may show an “unrecognized app” prompt when you open the installer. That's normal: click ",
        bold1: "More info",
        between: " and then ",
        bold2: "Run anyway",
        after: ".",
      },
      playProtect: {
        title: "Android · Play Protect prompt?",
        beforeBold:
          "Since the APK is installed outside the Play Store, your phone may ask for permission and Google Play Protect may offer to scan the file. Tap ",
        bold: "Scan app",
        after: " — within seconds it verifies the package and lets you install.",
      },
      responsibleUse:
        "※ use only on materials you own, have licensed, or have permission to localize ※",
    },
    footer: {
      logoAlt: "MangAI Logo",
      taglinePre: "AI translates ",
      taglineBold1: "with",
      taglineMid: " you, not ",
      taglineBold2: "for",
      taglineEnd: " you. Models make mistakes — always review before publishing.",
      craftNote: "· crafted with India ink & G-pen",
      projectHeading: "project",
      projectLinks: {
        github: "GitHub ↗",
        release: (version) => `Release ${version} ↗`,
        license: "MIT License ↗",
        bug: "Report a bug ↗",
        roadmap: "Roadmap",
      },
      communityHeading: "community",
      kofi: "Support on Ko-fi ↗",
      suggest: "Suggest a feature ↗",
      star: "Star on GitHub ↗",
      status:
        "status: working beta on Windows & Android — focused on reading polish, batch workflows, and English app localization coming soon.",
      copyright: "© 2026 Zentsy — open source under MIT license",
      betaLabel: "beta",
    },
    ticker: [
      { t: "Official Android App" },
      { t: "携帯", brush: true },
      { t: ".CBZ & .mangai Packages" },
      { t: "巻", brush: true },
      { t: "English App UI Soon" },
      { t: "英語", brush: true },
      { t: "Login-Free Feedback" },
      { t: "声", brush: true },
      { t: "ULTRA Mode 100+" },
      { t: "雷", brush: true },
      { t: "ChatGPT (OAuth Plan)" },
      { t: "連携", brush: true },
      { t: "Webtoon Auto-Slice" },
      { t: "縦読", brush: true },
      { t: "Second Pass Polish" },
      { t: "推敲", brush: true },
      { t: "Japanese Raw Preset" },
      { t: "和文", brush: true },
      { t: "Paper Light Theme" },
      { t: "和紙", brush: true },
      { t: "Local Glossary" },
      { t: "用語集", brush: true },
      { t: "Context Memory" },
      { t: "文脈", brush: true },
      { t: "Gemini · ChatGPT · Groq · OpenRouter" },
      { t: "Export .txt / .docx" },
      { t: "出力", brush: true },
      { t: "Encrypted Vault" },
      { t: "Open source · MIT" },
    ],
  },

  pt: {
    meta: {
      title: "MangAI Translator — A IA traduz com você, não por você",
      description:
        "Desktop e app Android open source para localização assistida de mangá e quadrinhos. A IA traduz com você, não por você.",
    },
    nav: {
      logoAlt: "Logo do MangAI",
      links: {
        features: "Recursos",
        flow: "Fluxo",
        engines: "Motores",
        inside: "Por dentro",
        roadmap: "Roadmap",
      },
      download: "BAIXAR",
      switcherAria: "Selecionar idioma do site",
      enAria: "Switch language to English",
      ptAria: "Mudar idioma para Português",
    },
    opening: {
      mitBadge: "LICENÇA MIT",
      eyebrow: "Localização assistida de mangá & quadrinhos",
      h1Top: "A IA TRADUZ",
      h1Accent: "COM",
      h1AfterAccent: " VOCÊ,",
      h1Outline: "NÃO POR VOCÊ.",
      leadPre: "Importe o capítulo, gere o rascunho com IA, revise ",
      leadBold1: "balão por balão",
      leadMid: " e exporte o texto final sem perder o contexto da página. Agora no ",
      leadBold2: "Windows e Android",
      leadEnd: ", open source e do seu jeito.",
      github: "GITHUB",
      kofi: "apoiar no ko-fi ↗",
      microcopy: "grátis · sem conta · suas chaves ficam salvas só no seu aparelho",
      appLocaleBadge: "EN EM BREVE",
      appLocaleTitle: "Localização em inglês para o app em breve",
      appLocaleDesc:
        "A interface do app desktop e Android está em português por enquanto. A tradução da IA já suporta saída em PT-BR, inglês e espanhol.",
      betaStamp: "BETA · 試験版",
      desktopAlt: "MangAI Translator no Windows — editor lado a lado",
      desktopCaption: "windows · editor lado a lado",
      androidAlt: "MangAI Translator no Android — leitura e tradução no celular",
      androidCaption: "android · apk",
      speechBubble: "no PC e no celular",
      stats: [
        { big: "6", small: "motores de IA", jp: "エンジン", verm: false },
        { big: "100+", small: "págs · modo ULTRA", jp: "雷", verm: true },
        { big: ".DOCX", small: "exportação editorial", jp: "出力", verm: false },
        { big: "100%", small: "open source · MIT", jp: "無料", verm: false },
      ],
    },
    features: {
      eyebrow: "/// o que o app faz",
      titleLines: ["Arsenal", "completo"],
      titleOutline: "do tradutor.",
      desc: "O editor é o coração do app: fila em lote, glossário persistido, memória de contexto e atalhos que respeitam o seu fluxo — do raw ao texto final.",
      viewSource: "VER CÓDIGO FONTE",
      items: [
        {
          title: "Importação inteligente",
          desc: "Pastas completas de capítulos ou páginas avulsas, com detecção automática de vizinhas para nada ficar fora de ordem.",
          tags: ["capítulos", "páginas avulsas"],
        },
        {
          title: "Modo ULTRA (100+ páginas)",
          desc: "Enfileire capítulos inteiros ou Webtoons longos com ajuste automático de ritmo, fatiamento automático, pausa/retomada e reprocessamento de falhas — enquanto revisa.",
          tags: ["modo ultra", "100+ págs", "webtoons"],
        },
        {
          title: "Glossário persistente",
          desc: "Termos, nomes de personagens e golpes salvos no aparelho por projeto e enviados junto para a IA. Coerência do capítulo 1 ao 200.",
          tags: ["salvo no aparelho", "por projeto"],
        },
        {
          title: "Memória de curto prazo",
          desc: "Contexto carregado entre páginas consecutivas para manter pronomes, tom e falas contínuas consistentes.",
          tags: ["contexto entre páginas"],
        },
        {
          title: "Atalhos de revisão",
          desc: "M mescla balões adjacentes, S inverte a ordem de leitura, e a navegação inteira flui pelo teclado. Mão não sai do home row.",
          tags: ["M = mesclar", "S = inverter"],
        },
        {
          title: "Cofre de chaves criptografado",
          desc: "Chaves de API e sessões do ChatGPT ficam protegidas e criptografadas no próprio aparelho. Nada de arquivo de senha solto na pasta.",
          tags: ["cofre local", "criptografado"],
        },
        {
          title: "Editor de blocos",
          desc: "Revise o rascunho bloco por bloco preservando marcadores editoriais — caixas de narração, gritos/SFX, pensamentos e balões duplos.",
          tags: ["marcadores editoriais"],
        },
        {
          title: "Export & auto-update",
          desc: "Texto final em .txt ou .docx sem sair do fluxo, e o próprio app checa e instala atualizações sozinho.",
          tags: [".txt", ".docx", "updater"],
        },
      ],
      batch: {
        burst: "5× RAJADA",
        pacingEta: "ritmo automático · ETA",
        queuedPrefix: "/120 páginas processadas · motor: ",
        done: "CONCLUÍDA",
        running: "TRADUZINDO",
        queued: "NA FILA…",
        footnote: "glossário: 42 termos · fatiamento de webtoons · salva cada página na hora · pausar/retomar",
      },
    },
    flow: {
      eyebrow: "/// fluxo rápido",
      titleLine1: "Do raw ao .docx",
      titlePre: "em ",
      titleAccent: "5 painéis.",
      readNote: "leia da direita pra esquerda, como um bom mangá",
      steps: [
        {
          title: "Escolha o motor",
          desc: "Gemini, ChatGPT (Plano OAuth), Groq, OpenRouter ou 100% local com LM Studio e Ollama.",
        },
        {
          title: "Importe o capítulo",
          desc: "Pasta completa ou páginas avulsas — vizinhas detectadas na hora.",
        },
        {
          title: "Gere o AI Draft",
          desc: "Página individual ou lote inteiro, com monitor de progresso ao vivo.",
        },
        {
          title: "Revise os blocos",
          desc: "Glossário no prompt, M mescla balões, S inverte a ordem de leitura.",
        },
        {
          title: "Exporte o final",
          desc: "Capítulo fechado em .txt ou .docx, pronto pra soltar o release.",
        },
      ],
      shortcutMerge: "mescla balões adjacentes · ",
      shortcutSwap: " inverte a ordem de leitura · navegação inteira pelo teclado",
    },
    engines: {
      eyebrow: "/// motores de IA",
      titlePre: "Escolha seu ",
      titleOutline: "motor.",
      desc: "Nuvem de ponta, sua assinatura ChatGPT ou GPU local — suas chaves ficam protegidas e criptografadas direto no seu aparelho.",
      gemini: {
        badge: "★ RECOMENDADO",
        desc: "Melhor experiência geral para qualidade, OCR e consistência — com Gemini 4 Hydrogen & Argon nativos lendo os balões direto da página.",
        chips: ["GEMINI 4 HYDROGEN", "1M TOKENS", "OCR FORTE"],
      },
      chatgpt: {
        badge: "★ NOVO · OAUTH BETA",
        name: "ChatGPT (Plano)",
        desc: "Conecte sua assinatura ChatGPT Plus, Pro, Go ou Business via OAuth 2.0 direto no app — sem precisar criar API Key nem pagar créditos extras na API.",
        chips: ["SEM API KEY", "PLUS / PRO / GO", "COFRE AES-256"],
      },
      groq: {
        badge: "⚡ TURBO",
        desc: "Velocidade quase instantânea em páginas leves rodando em hardware LPU com Qwen 3.8 27B.",
      },
      others: [
        {
          name: "OpenRouter Auto",
          tag: "GRÁTIS",
          desc: "Seleciona automaticamente modelos vision gratuitos com fallback seguro — e o app ainda corrige respostas duplicadas, vazias ou mal formatadas.",
        },
        {
          name: "LM Studio",
          tag: "LOCAL · GPU",
          desc: "A melhor opção local hoje: aceleração por GPU e modelos vision modernos como Qwen 3 VL, sem nada sair da sua máquina.",
        },
        {
          name: "Ollama",
          tag: "LOCAL",
          desc: "Opção local simples e experimental para quem já vive dentro do ecossistema Ollama.",
        },
      ],
      modelsHeading: "Modelos de última geração suportados →",
      models: [
        { label: "Gemini 4 Hydrogen", isNew: true },
        { label: "ChatGPT (Plano OAuth · Beta)", isNew: true },
        { label: "Gemini 4 Argon", isNew: true },
        { label: "Gemini 3.8 Flash", isNew: false },
        { label: "Claude Fable 5.2", isNew: true },
        { label: "Claude Sonnet 5.5", isNew: true },
        { label: "GPT-6 Astra", isNew: true },
        { label: "Qwen 4 Max", isNew: true },
        { label: "Qwen 3.8 27B · Groq", isNew: false },
      ],
      newBadge: "NEW",
      disclaimerBeforeLink:
        "O login OAuth com ChatGPT exige assinatura paga ativa (Plus, Pro, Go ou Business) conforme política da OpenAI. Nos modelos grátis do OpenRouter, a qualidade varia conforme o modelo disponível — ",
      disclaimerLink: "revise sempre antes de publicar.",
    },
    gallery: {
      eyebrow: "/// por dentro do app",
      titlePre: "O editor é o ",
      titleAccent: "coração.",
      desc: (version) =>
        `Capturas reais da ${version} (Windows e Android) — passe o cursor pra endireitar a página na mesa de arte.`,
      captions: {
        "editor.png": "revisão bloco a bloco + monitor de lote",
        "home.png": "dashboard & projetos recentes",
        "batch.png": "modo ULTRA (100+ págs & webtoons)",
        "glossario.png": "termos salvos por projeto",
        "exportar.png": "exportação .txt / .docx",
        "configs.png": "motores & modelos",
        "tema-claro.png": "interface editorial diurna",
        "android-inicio.png": "app Android · Kissa Noturno",
        "android-ajustes.png": "Android · nuvem & tema claro",
        "feedback.png": "canal de feedback sem login",
      },
      quote: "“A IA traduz com você — o resto é lettering.”",
      quoteCredit: "filosofia do projeto · README",
    },
    changelog: {
      eyebrow: "/// changelog",
      title: "Novidades da",
      summary:
        "App oficial para Android (APK), abertura de capítulos em .cbz/.zip, pacotes .mangai para continuar no PC ou celular, canal de feedback direto no app e tradução em lote ULTRA para 100+ páginas.",
      notesCta: "NOTAS COMPLETAS DO RELEASE ↗",
      items: [
        {
          title: "App Android Oficial (APK arm64-v8a)",
          desc: "Interface mobile dedicada nos temas Kissa Noturno e Papel Claro, barra inferior flutuante, guia de 4 passos, swipe para virar páginas, slider com prévia em miniatura, zoom livre e atualização direta pelo app.",
        },
        {
          title: "Importação .CBZ / .ZIP & Pacote .mangai (PC ↔ Celular)",
          desc: "Abra capítulos compactados direto no app e compartilhe projetos completos (imagens, traduções e glossário) entre Windows e Android em um único arquivo.",
        },
        {
          title: "Canal de Feedback Anônimo (Desktop & Android)",
          desc: "Relate bugs, sugira ideias ou envie feedback direto de dentro do app sem precisar fazer login no GitHub.",
        },
        {
          title: "Modo ULTRA de Tradução em Lote (100+ Páginas & Webtoons)",
          desc: "Escolha Não Traduzidas, Todas, Intervalo personalizado ou Próximas N com perfis Seguro/Rápido/ULTRA, ajuste automático de ritmo, fatiamento de Webtoons longos, Pausar/Retomar/Cancelar e Reprocessar Falhas.",
        },
        {
          title: "Entrar com ChatGPT (OAuth 2.0 · Beta)",
          desc: "Assinantes ChatGPT Plus, Pro, Go e Business podem conectar sua própria conta direto no app sem precisar criar API Key separada, com cofre criptografado AES-256-GCM e catálogo dinâmico de modelos.",
        },
        {
          title: "Salvamento Instantâneo & Estabilidade",
          desc: "Cada página traduzida é salva na hora sem travar o app, carregamento rápido mesmo em capítulos grandes e segurança reforçada.",
        },
        {
          title: "Ajuste de Zoom Inteligente na Prancheta",
          desc: "Páginas verticais e spreads duplos agora se ajustam por completo na tela em 100% (e no botão Reset), com alinhamento perfeito das caixas de balões e suporte a tiras longas.",
        },
        {
          title: "Proteção Anti-Transcrição em Inglês (Gemini)",
          desc: "Uso de systemInstruction nativo, preservação de perfil em retentativas e reparo automático caso modelos leves como Gemini 3.5 Flash-Lite devolvam texto sem traduzir.",
        },
        {
          title: "Blindagem de Segurança & Launcher DEV Sem CMD",
          desc: "Todos os 38 alertas do Dependabot zerados em Rust/Tauri e npm (tauri 2.12.7, zip 9.7.3, rustls 0.23.46) + novo atalho Abrir-MangAI.vbs para Windows.",
        },
        {
          title: "Suporte a Gemini 4 Hydrogen & Novos Modelos de IA",
          desc: "Integração do Gemini 4 Hydrogen (novo padrão recomendado de 1M tokens), Gemini 4 Argon, Claude Fable 5.2 / Sonnet 5.5, GPT-6 Astra e Qwen 4 Max com insígnia visual ★ NEW.",
        },
        {
          title: "System Prompts em Inglês & Engenharia Multimodal",
          desc: "Instruções de sistema reescritas integralmente em inglês técnico para máxima fidelidade semântica e adesão estrita ao formato JSON, com tradução final direta em PT-BR.",
        },
        {
          title: "Design System Paper Light (Washi Cru)",
          desc: "Nova identidade visual densa e imersiva inspirada em papel Washi tradicional, nanquim puro e selos Hanko, com contraste editorial perfeito para leituras diurnas.",
        },
        {
          title: "Segunda Passada de Naturalidade (PT-BR)",
          desc: "Polimento refinado por IA após o rascunho literal inicial para deixar os diálogos naturais, fluidos e expressivos, preservando o contexto dramático de cada balão.",
        },
        {
          title: "Preset Japonês Raw → PT-BR Direto",
          desc: "Engenharia de prompt de alta precisão para quadrinhos em japonês original, com desambiguação de kanjis homófonos, furigana e respeito à leitura vertical (tategaki).",
        },
        {
          title: "Perfis de Tradução por Mídia",
          desc: "Presets dedicados para Mangá (JP), Manhwa (KR), Manhua (CN) e Comics (US) com controle de tom de voz (Natural, Informal, Formal, Cru) e live inspector.",
        },
        {
          title: "Iconografia Autoral & Adeus AI Slop",
          desc: "Substituição completa de ícones genéricos por arte vetorial autoral em SVG puro: Penas G, tinteiros, selos Hanko e balões de mangá com economia de 1.8MB no bundle.",
        },
        {
          title: "OpenRouter Auto-Free Estabilizado",
          desc: "Roteador inteligente de modelos vision gratuitos com fallback instantâneo, supressão de tokens de pensamento (<think>) e teto estendido de 4096 tokens.",
        },
        {
          title: "Tradução em Lote & Glossário Local",
          desc: "Fila de processamento contínuo com monitor de progresso em tempo real e memória léxica persistente por projeto para coerência narrativa total.",
        },
      ],
    },
    roadmap: {
      eyebrow: "/// roadmap",
      titlePre: "Pra onde ",
      titleOutline: "vamos.",
      subtitle: "construído em público — cada issue vira painel deste kanban",
      columns: [
        {
          title: "Próximo Ciclo: v0.6.0",
          jp: "次の改善",
          tone: "ink",
          items: [
            "Localização da interface do app em inglês (desktop e Android)",
            "Integração com agregadores de mangá (puxar páginas direto para traduzir)",
            "Modos de leitura mobile (horizontal paginado e rolagem vertical contínua)",
            "Importação e exportação de glossários em CSV/JSON",
          ],
        },
        {
          title: "Em Seguida: v0.7.0",
          jp: "吹き出し",
          tone: "paper",
          items: [
            "Detecção automática de balões de fala na página",
            "Limpeza e redraw assistido por IA dentro dos balões",
            "Pré-visualização de typesetting com fontes clássicas de mangá",
          ],
        },
        {
          title: "Visão v1.0.0",
          jp: "未来",
          tone: "ghost",
          items: [
            "Code signing no Windows — adeus, aviso do SmartScreen",
            "Multiplataforma oficial: instaladores nativos para Linux e macOS",
            "Tradução 100% offline com runtime e modelos locais embarcados",
          ],
        },
      ],
    },
    download: {
      eyebrow: "/// download",
      titleLine1: "Pronto pra",
      titleAccent: "traduzir?",
      desc: "Baixe o instalador, conecte seu motor favorito e comece o capítulo de hoje. Beta público — sua issue de hoje é o roadmap de amanhã.",
      releases: "releases",
      kofi: "ko-fi",
      micro: (version) =>
        `${version} · instalador .exe & APK arm64 · sem conta, sem telemetria escondida`,
      specsTitle: "ficha técnica",
      specs: (version) => [
        { k: "versão", v: `${version} · beta público` },
        { k: "plataformas", v: "Windows x64 (.exe) & Android (.apk)" },
        { k: "interface", v: "PT-BR · Inglês em breve" },
        { k: "stack", v: "Tauri v2 · Rust · React" },
        { k: "licença", v: "MIT — open source" },
        { k: "atualização", v: "automática no Windows e Android" },
        { k: "segurança", v: "chaves criptografadas no aparelho" },
      ],
      smartScreen: {
        title: "Windows · Aviso do SmartScreen?",
        beforeBold1:
          "Como o MangAI é um app independente e gratuito, o Windows pode mostrar um aviso de “aplicativo não reconhecido” ao abrir o instalador. É normal: basta clicar em ",
        bold1: "Mais informações",
        between: " e depois em ",
        bold2: "Executar assim mesmo",
        after: ".",
      },
      playProtect: {
        title: "Android · Aviso do Play Protect?",
        beforeBold:
          "Como o app é instalado por fora da Play Store, o celular pode pedir permissão e o Google Play Protect pode sugerir verificar o arquivo. Toque em ",
        bold: "Verificar app",
        after: " — em poucos segundos ele confirma que está seguro e libera a instalação.",
      },
      responsibleUse:
        "※ use apenas em materiais próprios, licenciados ou com permissão de localização ※",
    },
    footer: {
      logoAlt: "Logo do MangAI",
      taglinePre: "A IA traduz ",
      taglineBold1: "com",
      taglineMid: " você, não ",
      taglineBold2: "por",
      taglineEnd: " você. Modelos erram — revise sempre antes de publicar.",
      craftNote: "· feito com nanquim & pena G",
      projectHeading: "projeto",
      projectLinks: {
        github: "GitHub ↗",
        release: (version) => `Release ${version} ↗`,
        license: "Licença MIT ↗",
        bug: "Reportar bug ↗",
        roadmap: "Roadmap",
      },
      communityHeading: "comunidade",
      kofi: "Apoiar no Ko-fi ↗",
      suggest: "Sugerir recurso ↗",
      star: "Dar uma ★ no repo ↗",
      status:
        "status: beta funcional no Windows e Android — foco em polir a leitura, tradução em lote e localização em inglês do app em breve.",
      copyright: "© 2026 Zentsy — open source sob licença MIT",
      betaLabel: "beta",
    },
    ticker: [
      { t: "App Android Oficial" },
      { t: "携帯", brush: true },
      { t: "Pacotes .CBZ & .mangai" },
      { t: "巻", brush: true },
      { t: "App em Inglês em Breve" },
      { t: "英語", brush: true },
      { t: "Feedback Sem Login" },
      { t: "声", brush: true },
      { t: "Modo ULTRA 100+" },
      { t: "雷", brush: true },
      { t: "ChatGPT (Plano OAuth)" },
      { t: "連携", brush: true },
      { t: "Webtoon Auto-Slice" },
      { t: "縦読", brush: true },
      { t: "Segunda Passada" },
      { t: "推敲", brush: true },
      { t: "Preset Japonês Raw" },
      { t: "和文", brush: true },
      { t: "Design Paper Light" },
      { t: "和紙", brush: true },
      { t: "Glossário Local" },
      { t: "用語集", brush: true },
      { t: "Memória de contexto" },
      { t: "文脈", brush: true },
      { t: "Gemini · ChatGPT · Groq · OpenRouter" },
      { t: "Export .txt / .docx" },
      { t: "出力", brush: true },
      { t: "Cofre Criptografado" },
      { t: "Open source · MIT" },
    ],
  },
};

function detectInitialLanguage(): Language {
  if (typeof window === "undefined") return "en";
  try {
    const param = new URLSearchParams(window.location.search).get("lang")?.toLowerCase();
    if (param === "pt" || param === "pt-br") return "pt";
    if (param === "en") return "en";
    const stored = window.localStorage.getItem(STORAGE_KEY);
    if (stored === "pt" || stored === "en") return stored;
  } catch {
    // ignore storage errors
  }
  return "en";
}

type LanguageContextValue = {
  lang: Language;
  setLang: (lang: Language) => void;
  t: SiteCopy;
};

const LanguageContext = createContext<LanguageContextValue>({
  lang: "en",
  setLang: () => {},
  t: COPY.en,
});

export function LanguageProvider({ children }: { children: ReactNode }) {
  const [lang, setLangState] = useState<Language>(detectInitialLanguage);

  const setLang = (next: Language) => {
    setLangState(next);
    try {
      window.localStorage.setItem(STORAGE_KEY, next);
    } catch {
      // ignore storage errors
    }
  };

  useEffect(() => {
    const copy = COPY[lang];
    document.documentElement.lang = lang === "en" ? "en" : "pt-BR";
    document.title = copy.meta.title;
    const desc = document.querySelector<HTMLMetaElement>('meta[name="description"]');
    if (desc) desc.content = copy.meta.description;
  }, [lang]);

  return (
    <LanguageContext.Provider value={{ lang, setLang, t: COPY[lang] }}>
      {children}
    </LanguageContext.Provider>
  );
}

export function useLanguage() {
  return useContext(LanguageContext);
}
