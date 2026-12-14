import { createContext, useContext, useEffect, useState, type ComponentType, type ReactNode } from "react";
import {
  IconImport,
  IconQueue,
  IconGlossary,
  IconMemory,
  IconKeys,
  IconVault,
  IconEditor,
  IconExport,
} from "./icons";

declare const __APP_VERSION__: string;

export const APP_VERSION_RAW =
  typeof __APP_VERSION__ !== "undefined" ? __APP_VERSION__ : "0.5.0";
export const APP_VERSION = `v${APP_VERSION_RAW}`;

export const LINKS = {
  repo: "https://github.com/Zentsy/MangAItranslator",
  latest: "https://github.com/Zentsy/MangAItranslator/releases/latest",
  downloadDirect: `https://github.com/Zentsy/MangAItranslator/releases/download/${APP_VERSION}/MangAI.Translator_${APP_VERSION_RAW}_x64-setup.exe`,
  androidDownloadDirect: `https://github.com/Zentsy/MangAItranslator/releases/download/${APP_VERSION}/MangAI-Translator-android-arm64-v8a.apk`,
  currentRelease: `https://github.com/Zentsy/MangAItranslator/releases/tag/${APP_VERSION}`,
  v045: "https://github.com/Zentsy/MangAItranslator/releases/tag/v0.4.5",
  v042: "https://github.com/Zentsy/MangAItranslator/releases/tag/v0.4.2",
  v041: "https://github.com/Zentsy/MangAItranslator/releases/tag/v0.4.1",
  v040: "https://github.com/Zentsy/MangAItranslator/releases/tag/v0.4.0",
  v030: "https://github.com/Zentsy/MangAItranslator/releases/tag/v0.3.5",
  issues: "https://github.com/Zentsy/MangAItranslator/issues",
  license: "https://github.com/Zentsy/MangAItranslator/blob/master/LICENSE",
  kofi: "https://ko-fi.com/zentsy",
};

export type DownloadInfo = {
  downloadUrl: string;
  androidDownloadUrl: string;
  version: string;
};

export const DownloadContext = createContext<DownloadInfo>({
  downloadUrl: LINKS.downloadDirect,
  androidDownloadUrl: LINKS.androidDownloadDirect,
  version: APP_VERSION,
});

export function DownloadProvider({ children }: { children: ReactNode }) {
  const [info, setInfo] = useState<DownloadInfo>({
    downloadUrl: LINKS.downloadDirect,
    androidDownloadUrl: LINKS.androidDownloadDirect,
    version: APP_VERSION,
  });

  useEffect(() => {
    fetch("https://api.github.com/repos/Zentsy/MangAItranslator/releases/latest")
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!data) return;
        const exe = data.assets?.find(
          (a: { name?: string; browser_download_url?: string }) =>
            typeof a.name === "string" && a.name.endsWith(".exe") && !a.name.endsWith(".sig")
        );
        const apk = data.assets?.find(
          (a: { name?: string; browser_download_url?: string }) =>
            typeof a.name === "string" && a.name.endsWith(".apk")
        );
        setInfo((prev) => ({
          downloadUrl: exe?.browser_download_url || prev.downloadUrl,
          androidDownloadUrl: apk?.browser_download_url || prev.androidDownloadUrl,
          version: data.tag_name || prev.version,
        }));
      })
      .catch(() => {});
  }, []);

  return <DownloadContext.Provider value={info}>{children}</DownloadContext.Provider>;
}

export function useDownloadInfo() {
  return useContext(DownloadContext);
}

const SHOT = (f: string) =>
  `https://raw.githubusercontent.com/Zentsy/MangAItranslator/master/screenshots/${f}`;

export type Shot = {
  src: string;
  file: string;
  caption: string;
  jp: string;
  wide?: boolean;
};

export const SHOTS: Shot[] = [
  {
    src: SHOT("editor.png"),
    file: "editor.png",
    caption: "revisão bloco a bloco + monitor de lote",
    jp: "編集",
    wide: true,
  },
  {
    src: SHOT("home.png"),
    file: "home.png",
    caption: "dashboard & projetos recentes",
    jp: "家",
  },
  {
    src: SHOT("batch.png"),
    file: "batch.png",
    caption: "modo ULTRA (100+ págs & webtoons)",
    jp: "雷",
  },
  {
    src: SHOT("glossario.png"),
    file: "glossario.png",
    caption: "termos salvos por projeto",
    jp: "用語集",
  },
  {
    src: SHOT("exportar.png"),
    file: "exportar.png",
    caption: "exportação .txt / .docx",
    jp: "出力",
  },
  {
    src: SHOT("configs.png"),
    file: "configs.png",
    caption: "motores & modelos",
    jp: "設定",
  },
  {
    src: SHOT("tema%20branco%20-%20home.png"),
    file: "tema-claro.png",
    caption: "interface editorial diurna",
    jp: "白",
  },
  {
    src: SHOT("mobile_inicio.png"),
    file: "android-inicio.png",
    caption: "app Android · Kissa Noturno",
    jp: "携帯",
  },
  {
    src: SHOT("mobile_ajustes.png"),
    file: "android-ajustes.png",
    caption: "Android · nuvem & tema claro",
    jp: "設定",
  },
  {
    src: SHOT("feedback.png"),
    file: "feedback.png",
    caption: "canal de feedback sem login",
    jp: "声",
  },
];

export type Feature = {
  n: string;
  title: string;
  desc: string;
  Icon: ComponentType<{ className?: string }>;
  tags: string[];
};

export const FEATURES: Feature[] = [
  {
    n: "01",
    title: "Importação inteligente",
    desc: "Pastas completas de capítulos ou páginas avulsas, com detecção automática de vizinhas para nada ficar fora de ordem.",
    Icon: IconImport,
    tags: ["capítulos", "páginas avulsas"],
  },
  {
    n: "02",
    title: "Modo ULTRA (100+ páginas)",
    desc: "Enfileire capítulos inteiros ou Webtoons longos com ajuste automático de ritmo, fatiamento automático, pausa/retomada e reprocessamento de falhas — enquanto revisa.",
    Icon: IconQueue,
    tags: ["modo ultra", "100+ págs", "webtoons"],
  },
  {
    n: "03",
    title: "Glossário persistente",
    desc: "Termos, nomes de personagens e golpes salvos no aparelho por projeto e enviados junto para a IA. Coerência do capítulo 1 ao 200.",
    Icon: IconGlossary,
    tags: ["salvo no aparelho", "por projeto"],
  },
  {
    n: "04",
    title: "Memória de curto prazo",
    desc: "Contexto carregado entre páginas consecutivas para manter pronomes, tom e falas contínuas consistentes.",
    Icon: IconMemory,
    tags: ["contexto entre páginas"],
  },
  {
    n: "05",
    title: "Atalhos de revisão",
    desc: "M mescla balões adjacentes, S inverte a ordem de leitura, e a navegação inteira flui pelo teclado. Mão não sai do home row.",
    Icon: IconKeys,
    tags: ["M = mesclar", "S = inverter"],
  },
  {
    n: "06",
    title: "Cofre de chaves criptografado",
    desc: "Chaves de API e sessões do ChatGPT ficam protegidas e criptografadas no próprio aparelho. Nada de arquivo de senha solto na pasta.",
    Icon: IconVault,
    tags: ["cofre local", "criptografado"],
  },
  {
    n: "07",
    title: "Editor de blocos",
    desc: "Revise o rascunho bloco por bloco com preservação de formatação editorial — itálicos, gritos, onomatopeias, tudo sobrevive.",
    Icon: IconEditor,
    tags: ["preservação editorial"],
  },
  {
    n: "08",
    title: "Export & auto-update",
    desc: "Texto final em .txt ou .docx sem sair do fluxo, e o próprio app checa e instala atualizações sozinho.",
    Icon: IconExport,
    tags: [".txt", ".docx", "updater"],
  },
];

export type Step = {
  n: string;
  jp: string;
  title: string;
  desc: string;
  sfx: string;
};

export const STEPS: Step[] = [
  {
    n: "1",
    jp: "ステップ一",
    title: "Escolha o motor",
    desc: "Gemini, ChatGPT (Plano OAuth), Groq, OpenRouter ou 100% local com LM Studio e Ollama.",
    sfx: "スッ",
  },
  {
    n: "2",
    jp: "ステップ二",
    title: "Importe o capítulo",
    desc: "Pasta completa ou páginas avulsas — vizinhas detectadas na hora.",
    sfx: "タタタッ",
  },
  {
    n: "3",
    jp: "ステップ三",
    title: "Gere o AI Draft",
    desc: "Página individual ou lote inteiro, com monitor de progresso ao vivo.",
    sfx: "ドン!",
  },
  {
    n: "4",
    jp: "ステップ四",
    title: "Revise os blocos",
    desc: "Glossário no prompt, M mescla balões, S inverte a ordem de leitura.",
    sfx: "シュッ",
  },
  {
    n: "5",
    jp: "ステップ五",
    title: "Exporte o final",
    desc: "Capítulo fechado em .txt ou .docx, pronto pra soltar o release.",
    sfx: "完成!",
  },
];

export const MODELS = [
  "Gemini 4 Hydrogen",
  "ChatGPT (Plano OAuth · Beta)",
  "Gemini 4 Argon",
  "Gemini 3.8 Flash",
  "Claude Fable 5.2",
  "Claude Sonnet 5.5",
  "GPT-6 Astra",
  "Qwen 4 Max",
  "Qwen 3.8 27B · Groq",
];

export const CHANGELOG = [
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
];

export const ROADMAP = [
  {
    title: "Próximo Ciclo: v0.6.0",
    jp: "次の改善",
    tone: "ink" as const,
    items: [
      "Integração com agregadores de mangá (puxar páginas direto para traduzir)",
      "Modos de leitura mobile (horizontal paginado e rolagem vertical contínua)",
      "Importação e exportação de glossários em CSV/JSON",
    ],
  },
  {
    title: "Em Seguida: v0.7.0",
    jp: "吹き出し",
    tone: "paper" as const,
    items: [
      "Detecção automática de balões de fala na página",
      "Limpeza e redraw assistido por IA dentro dos balões",
      "Pré-visualização de typesetting com fontes clássicas de mangá",
    ],
  },
  {
    title: "Visão v1.0.0",
    jp: "未来",
    tone: "ghost" as const,
    items: [
      "Code signing no Windows — adeus, aviso do SmartScreen",
      "Multiplataforma oficial: instaladores nativos para Linux e macOS",
      "Tradução 100% offline com runtime e modelos locais embarcados",
    ],
  },
];

export const TICKER: { t: string; brush?: boolean }[] = [
  { t: "App Android Oficial" },
  { t: "携帯", brush: true },
  { t: "Pacotes .CBZ & .mangai" },
  { t: "巻", brush: true },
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
];
