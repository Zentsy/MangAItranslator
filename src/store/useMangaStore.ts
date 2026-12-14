import { create } from "zustand";
import { persist } from "zustand/middleware";
import { DEFAULT_GEMINI_MODEL } from "@/config/geminiModels";
import { DEFAULT_OLLAMA_MODEL } from "@/config/ollamaModels";
import {
  DEFAULT_OPENAI_COMPATIBLE_MODEL,
  DEFAULT_OPENAI_COMPATIBLE_PROVIDER,
  type OpenRouterModelMode,
  type OpenAiCompatibleProviderId,
} from "@/config/openAiCompatibleProviders";
import { dbService, GlossaryTerm } from "@/services/dbService";
import { queueSecretSave } from "@/services/secretsService";
import type { BatchMode, BatchPageStatus } from "@/types/batch";
import {
  INITIAL_CHATGPT_SESSION,
  type ChatGptModelOption,
  type ChatGptProfileSummary,
  type ChatGptSessionState,
} from "@/types/chatgpt";

const SAVE_DEBOUNCE_MS = 450;
const pendingSaveTimers = new Map<string, ReturnType<typeof setTimeout>>();

const clearPendingSave = (pageId: string) => {
  const timeout = pendingSaveTimers.get(pageId);
  if (!timeout) {
    return;
  }

  clearTimeout(timeout);
  pendingSaveTimers.delete(pageId);
};

const clearAllPendingSaves = () => {
  pendingSaveTimers.forEach((timeout) => clearTimeout(timeout));
  pendingSaveTimers.clear();
};

export type BlockType = "rect" | "outside" | "thought" | "double" | "none";
export type TranslationEngine = "gemini" | "chatgpt" | "ollama" | "openaiCompatible";
export type AppTheme = "dark-organic" | "paper-light";

export type TargetMedium = "manga" | "manhwa" | "manhua" | "comic";
export type TranslationTone = "natural" | "informal" | "formal" | "raw";
export type HonorificsStyle = "preserve" | "localize";
export type ProfanityLevel = "uncensored" | "soft";
export type SourceLanguage = "ja" | "en" | "ko" | "zh" | "auto";
export type TargetLanguage = "pt-BR" | "en" | "es";

export interface TranslationProfile {
  targetMedium: TargetMedium;
  sourceLanguage: SourceLanguage;
  targetLanguage: TargetLanguage;
  tone: TranslationTone;
  honorifics: HonorificsStyle;
  profanity: ProfanityLevel;
  customDirectives: string;
}

export const DEFAULT_TRANSLATION_PROFILE: TranslationProfile = {
  targetMedium: "manga",
  sourceLanguage: "ja",
  targetLanguage: "pt-BR",
  tone: "natural",
  honorifics: "preserve",
  profanity: "uncensored",
  customDirectives: "",
};

export interface BatchPreferences {
  scopeKind: "untranslated" | "all" | "range" | "nextN";
  mode: BatchMode | null;
  nextNCount: number;
  rangeStart: number;
  rangeEnd: number;
  overwriteCompleted: boolean;
  useSecondPass: boolean | null;
  useThinking: boolean | null;
  sliceWebtoons: boolean;
}

export const DEFAULT_BATCH_PREFERENCES: BatchPreferences = {
  scopeKind: "untranslated",
  mode: null,
  nextNCount: 10,
  rangeStart: 1,
  rangeEnd: 0,
  overwriteCompleted: false,
  useSecondPass: null,
  useThinking: null,
  sliceWebtoons: true,
};

export interface BoundingBox {
  x: number;      // 0-100% da largura da página
  y: number;      // 0-100% da altura da página
  width: number;  // 0-100% da largura
  height: number; // 0-100% da altura
}

export interface TranslationBlock {
  id: string;
  text: string;
  type: BlockType;
  bbox?: BoundingBox;
}

export interface MangaPage {
  id: string;
  url: string;
  path: string;
  name: string;
  translation: string;
  blocks: TranslationBlock[];
  status: "pending" | "completed";
}

interface MangaStore {
  pages: MangaPage[];
  currentPageIndex: number;
  apiKey: string; // Gemini
  openRouterApiKey: string;
  groqApiKey: string;
  customApiKey: string;
  useConvention: boolean;
  currentProjectId: string | null;
  translationEngine: TranslationEngine;
  geminiModel: string;
  chatGptModel: string;
  ollamaModel: string;
  openAiCompatibleProvider: OpenAiCompatibleProviderId;
  openAiCompatibleModel: string;
  openRouterModelMode: OpenRouterModelMode;
  aiThinkingEnabled: boolean;
  aiInferBlockTypesEnabled: boolean;
  aiSecondPassEnabled: boolean;
  hasFinishedOnboarding: boolean;
  hasSeenChatGptWelcome: boolean;
  batchPaidTierOverride: boolean;
  batchPreferences: BatchPreferences;
  theme: AppTheme;
  glossary: GlossaryTerm[];
  processingQueue: string[];
  batchPageStatuses: Record<string, BatchPageStatus>;
  chatGptSession: ChatGptSessionState;
  chatGptProfiles: ChatGptProfileSummary[];
  chatGptModels: ChatGptModelOption[];
  translationProfile: TranslationProfile;

  setApiKey: (key: string) => void;
  setOpenRouterApiKey: (key: string) => void;
  setGroqApiKey: (key: string) => void;
  setCustomApiKey: (key: string) => void;
  setUseConvention: (value: boolean) => void;
  setProjectId: (id: string | null) => void;
  setPages: (pages: MangaPage[]) => void;
  setTranslationEngine: (engine: TranslationEngine) => void;
  setGeminiModel: (model: string) => void;
  setChatGptModel: (model: string) => void;
  setOllamaModel: (model: string) => void;
  setOpenAiCompatibleProvider: (provider: OpenAiCompatibleProviderId) => void;
  setOpenAiCompatibleApiKey: (key: string) => void;
  setOpenAiCompatibleModel: (model: string) => void;
  setOpenRouterModelMode: (mode: OpenRouterModelMode) => void;
  setAiThinkingEnabled: (enabled: boolean) => void;
  setAiInferBlockTypesEnabled: (enabled: boolean) => void;
  setAiSecondPassEnabled: (enabled: boolean) => void;
  setHasFinishedOnboarding: (value: boolean) => void;
  setHasSeenChatGptWelcome: (value: boolean) => void;
  setBatchPaidTierOverride: (value: boolean) => void;
  setBatchPreferences: (updates: Partial<BatchPreferences>) => void;
  setChatGptSession: (session: ChatGptSessionState) => void;
  setChatGptProfiles: (profiles: ChatGptProfileSummary[]) => void;
  setChatGptModels: (models: ChatGptModelOption[]) => void;
  setBatchPageStatuses: (statuses: Record<string, BatchPageStatus>) => void;
  setBatchPageStatus: (pageId: string, status: BatchPageStatus) => void;
  clearBatchPageStatuses: () => void;
  setTheme: (theme: AppTheme) => void;
  setGlossary: (terms: GlossaryTerm[]) => void;
  setTranslationProfile: (updates: Partial<TranslationProfile>) => void;
  resetTranslationProfile: () => void;
  addToProcessingQueue: (pageId: string) => void;
  removeFromProcessingQueue: (pageId: string) => void;
  addGlossaryTerm: (term: string, translation: string) => Promise<void>;
  removeGlossaryTerm: (id: string) => Promise<void>;
  resetOnboarding: () => void;
  nextPage: () => void;
  prevPage: () => void;

  updatePage: (id: string, updates: Partial<MangaPage>) => void;
  applyPageFromBatch: (
    id: string,
    blocks: TranslationBlock[],
    status: "pending" | "completed"
  ) => void;
  updateBlock: (pageId: string, blockId: string, updates: Partial<TranslationBlock>) => void;
  reorderBlocks: (pageId: string, fromIndex: number, toIndex: number) => void;
  mergeBlockWithNext: (pageId: string, blockId: string) => void;
  swapBlocks: (pageId: string, indexA: number, indexB: number) => void;
  normalizeForAndroid: () => void;
  addBlock: (pageId: string) => void;
  removeBlock: (pageId: string, blockId: string) => void;

  setPageIndex: (index: number) => void;
  clearStore: () => void;
  queuePageSave: (pageId: string) => void;
  savePageToDb: (pageId: string) => Promise<void>;
  cancelPendingSaves: () => void;
}

export const useMangaStore = create<MangaStore>()(
  persist(
    (set, get) => ({
      pages: [],
      currentPageIndex: 0,
      apiKey: "",
      openRouterApiKey: "",
      groqApiKey: "",
      customApiKey: "",
      useConvention: true,
      currentProjectId: null,
      translationEngine: "gemini",
      geminiModel: DEFAULT_GEMINI_MODEL,
      chatGptModel: "",
      ollamaModel: DEFAULT_OLLAMA_MODEL,
      openAiCompatibleProvider: DEFAULT_OPENAI_COMPATIBLE_PROVIDER,
      openAiCompatibleModel: DEFAULT_OPENAI_COMPATIBLE_MODEL,
      openRouterModelMode: "auto-free",
      aiThinkingEnabled: false,
      aiInferBlockTypesEnabled: false,
      aiSecondPassEnabled: false,
      hasFinishedOnboarding: false,
      hasSeenChatGptWelcome: false,
      batchPaidTierOverride: false,
      batchPreferences: DEFAULT_BATCH_PREFERENCES,
      theme: "dark-organic",
      glossary: [],
      processingQueue: [],
      batchPageStatuses: {},
      chatGptSession: INITIAL_CHATGPT_SESSION,
      chatGptProfiles: [],
      chatGptModels: [],
      translationProfile: DEFAULT_TRANSLATION_PROFILE,

      setApiKey: (apiKey) => {
        set({ apiKey });
        queueSecretSave("gemini", apiKey);
      },
      setOpenRouterApiKey: (openRouterApiKey) => {
        set({ openRouterApiKey });
        queueSecretSave("openrouter", openRouterApiKey);
      },
      setGroqApiKey: (groqApiKey) => {
        set({ groqApiKey });
        queueSecretSave("groq", groqApiKey);
      },
      setCustomApiKey: (customApiKey) => {
        set({ customApiKey });
        queueSecretSave("custom", customApiKey);
      },
      setUseConvention: (useConvention) => set({ useConvention }),
      setProjectId: (currentProjectId) => set({ currentProjectId }),
      setTranslationEngine: (translationEngine) => set({ translationEngine }),
      setGeminiModel: (geminiModel) => set({ geminiModel }),
      setChatGptModel: (chatGptModel) => set({ chatGptModel }),
      setOllamaModel: (ollamaModel) => set({ ollamaModel }),
      setOpenAiCompatibleProvider: (openAiCompatibleProvider) =>
        set({ openAiCompatibleProvider }),
      setOpenAiCompatibleApiKey: (key) => {
        // Wrapper para compatibilidade com componentes antigos
        const { openAiCompatibleProvider } = get();
        if (openAiCompatibleProvider === "openrouter") get().setOpenRouterApiKey(key);
        else if (openAiCompatibleProvider === "groq") get().setGroqApiKey(key);
        else get().setCustomApiKey(key);
      },
      setOpenAiCompatibleModel: (openAiCompatibleModel) =>
        set({ openAiCompatibleModel }),
      setOpenRouterModelMode: (openRouterModelMode) => set({ openRouterModelMode }),
      setAiThinkingEnabled: (aiThinkingEnabled) => set({ aiThinkingEnabled }),
      setAiInferBlockTypesEnabled: (aiInferBlockTypesEnabled) =>
        set({ aiInferBlockTypesEnabled }),
      setAiSecondPassEnabled: (aiSecondPassEnabled) => set({ aiSecondPassEnabled }),
      setHasFinishedOnboarding: (hasFinishedOnboarding) => set({ hasFinishedOnboarding }),
      setHasSeenChatGptWelcome: (hasSeenChatGptWelcome) => set({ hasSeenChatGptWelcome }),
      setBatchPaidTierOverride: (batchPaidTierOverride) => set({ batchPaidTierOverride }),
      setBatchPreferences: (updates) =>
        set((state) => ({
          batchPreferences: {
            ...DEFAULT_BATCH_PREFERENCES,
            ...state.batchPreferences,
            ...updates,
          },
        })),
      setChatGptSession: (chatGptSession) => set({ chatGptSession }),
      setChatGptProfiles: (chatGptProfiles) => set({ chatGptProfiles }),
      setChatGptModels: (chatGptModels) => set({ chatGptModels }),
      setBatchPageStatuses: (batchPageStatuses) => set({ batchPageStatuses }),
      setBatchPageStatus: (pageId, status) =>
        set((state) => ({
          batchPageStatuses: {
            ...state.batchPageStatuses,
            [pageId]: status,
          },
        })),
      clearBatchPageStatuses: () => set({ batchPageStatuses: {} }),
      setTheme: (theme) => set({ theme }),
      setGlossary: (glossary) => set({ glossary }),
      setTranslationProfile: (updates) =>
        set((state) => ({
          translationProfile: {
            ...state.translationProfile,
            ...updates,
          },
        })),
      resetTranslationProfile: () =>
        set({ translationProfile: DEFAULT_TRANSLATION_PROFILE }),
      addToProcessingQueue: (pageId) =>
        set((state) =>
          state.processingQueue.includes(pageId)
            ? state
            : { processingQueue: [...state.processingQueue, pageId] }
        ),
      removeFromProcessingQueue: (pageId) =>
        set((state) => ({
          processingQueue: state.processingQueue.filter((id) => id !== pageId),
        })),
      addGlossaryTerm: async (term, translation) => {
        const { currentProjectId } = get();
        if (!currentProjectId) return;
        const id = await dbService.upsertGlossaryTerm(currentProjectId, term, translation);
        set((state) => ({
          glossary: [...state.glossary, { id, project_id: currentProjectId, term, translation }],
        }));
      },
      removeGlossaryTerm: async (id) => {
        await dbService.deleteGlossaryTerm(id);
        set((state) => ({
          glossary: state.glossary.filter((t) => t.id !== id),
        }));
      },
      resetOnboarding: () => set({ hasFinishedOnboarding: false }),
      setPages: (pages) => {
        clearAllPendingSaves();
        set({ pages, currentPageIndex: 0, batchPageStatuses: {} });
      },

      updatePage: (id, updates) => {
        set((state) => ({
          pages: state.pages.map((page) => (page.id === id ? { ...page, ...updates } : page)),
        }));
        get().queuePageSave(id);
      },

      applyPageFromBatch: (id, blocks, status) => {
        clearPendingSave(id);
        set((state) => ({
          pages: state.pages.map((page) =>
            page.id === id ? { ...page, blocks, status } : page
          ),
        }));
      },

      updateBlock: (pageId, blockId, updates) => {
        set((state) => ({
          pages: state.pages.map((page) => {
            if (page.id !== pageId) {
              return page;
            }

            return {
              ...page,
              blocks: page.blocks.map((block) =>
                block.id === blockId ? { ...block, ...updates } : block
              ),
            };
          }),
        }));
        get().queuePageSave(pageId);
      },

      reorderBlocks: (pageId, fromIndex, toIndex) => {
        set((state) => ({
          pages: state.pages.map((page) => {
            if (page.id !== pageId) {
              return page;
            }

            const newBlocks = [...page.blocks];
            const [moved] = newBlocks.splice(fromIndex, 1);
            newBlocks.splice(toIndex, 0, moved);
            return { ...page, blocks: newBlocks };
          }),
        }));
        get().queuePageSave(pageId);
      },

      mergeBlockWithNext: (pageId, blockId) => {
        let didMerge = false;
        set((state) => ({
          pages: state.pages.map((page) => {
            if (page.id !== pageId) {
              return page;
            }

            const idx = page.blocks.findIndex((block) => block.id === blockId);
            if (idx === -1 || idx >= page.blocks.length - 1) {
              return page;
            }

            didMerge = true;
            const currentBlock = page.blocks[idx];
            const nextBlock = page.blocks[idx + 1];
            const mergedText = [currentBlock.text, nextBlock.text]
              .map((part) => part.trim())
              .filter(Boolean)
              .join(" ");

            const nextBlocks = [...page.blocks];
            nextBlocks.splice(idx, 2, {
              ...currentBlock,
              text: mergedText,
            });
            return { ...page, blocks: nextBlocks };
          }),
        }));
        if (didMerge) {
          get().queuePageSave(pageId);
        }
      },

      swapBlocks: (pageId, indexA, indexB) => {
        let didSwap = false;
        set((state) => ({
          pages: state.pages.map((page) => {
            if (page.id !== pageId) {
              return page;
            }

            if (
              indexA < 0 ||
              indexB < 0 ||
              indexA >= page.blocks.length ||
              indexB >= page.blocks.length ||
              indexA === indexB
            ) {
              return page;
            }

            didSwap = true;
            const nextBlocks = [...page.blocks];
            const temp = nextBlocks[indexA];
            nextBlocks[indexA] = nextBlocks[indexB];
            nextBlocks[indexB] = temp;
            return { ...page, blocks: nextBlocks };
          }),
        }));
        if (didSwap) {
          get().queuePageSave(pageId);
        }
      },

      normalizeForAndroid: () => {
        const state = get();
        const updates: Partial<MangaStore> = {};

        if (state.translationEngine === "ollama") {
          updates.translationEngine = "gemini";
        }

        if (state.openAiCompatibleProvider === "lmstudio") {
          updates.openAiCompatibleProvider = "openrouter";
          updates.openAiCompatibleModel = DEFAULT_OPENAI_COMPATIBLE_MODEL;
          updates.openRouterModelMode = "auto-free";
          if (state.translationEngine === "openaiCompatible") {
            updates.translationEngine = "openaiCompatible";
          }
        }

        if (Object.keys(updates).length > 0) {
          set(updates);
        }
      },

      addBlock: (pageId) => {
        set((state) => ({
          pages: state.pages.map((page) => {
            if (page.id !== pageId) {
              return page;
            }

            return {
              ...page,
              blocks: [
                ...page.blocks,
                { id: crypto.randomUUID(), text: "", type: "none" },
              ],
            };
          }),
        }));
        get().queuePageSave(pageId);
      },

      removeBlock: (pageId, blockId) => {
        set((state) => ({
          pages: state.pages.map((page) => {
            if (page.id !== pageId) {
              return page;
            }

            return {
              ...page,
              blocks: page.blocks.filter((block) => block.id !== blockId),
            };
          }),
        }));
        get().queuePageSave(pageId);
      },

      queuePageSave: (pageId) => {
        clearPendingSave(pageId);
        const timeout = setTimeout(() => {
          pendingSaveTimers.delete(pageId);
          void get().savePageToDb(pageId);
        }, SAVE_DEBOUNCE_MS);

        pendingSaveTimers.set(pageId, timeout);
      },

      savePageToDb: async (pageId) => {
        clearPendingSave(pageId);

        const { currentProjectId, pages } = get();
        if (!currentProjectId) {
          return;
        }

        const pageIndex = pages.findIndex((page) => page.id === pageId);
        if (pageIndex === -1) {
          return;
        }

        await dbService.savePage(currentProjectId, pages[pageIndex], pageIndex);
      },

      cancelPendingSaves: () => {
        clearAllPendingSaves();
      },

      nextPage: () =>
        set((state) => ({
          currentPageIndex: Math.min(state.currentPageIndex + 1, state.pages.length - 1),
        })),

      prevPage: () =>
        set((state) => ({
          currentPageIndex: Math.max(state.currentPageIndex - 1, 0),
        })),

      setPageIndex: (index) =>
        set((state) => ({
          currentPageIndex: Math.max(0, Math.min(index, state.pages.length - 1)),
        })),

      clearStore: () => {
        clearAllPendingSaves();
        queueSecretSave("gemini", "");
        queueSecretSave("openrouter", "");
        queueSecretSave("groq", "");
        queueSecretSave("custom", "");
        set({
          pages: [],
          currentPageIndex: 0,
          currentProjectId: null,
          apiKey: "",
          openRouterApiKey: "",
          groqApiKey: "",
          customApiKey: "",
          useConvention: true,
          translationEngine: "gemini",
          geminiModel: DEFAULT_GEMINI_MODEL,
          chatGptModel: "",
          ollamaModel: DEFAULT_OLLAMA_MODEL,
          openAiCompatibleProvider: DEFAULT_OPENAI_COMPATIBLE_PROVIDER,
          openAiCompatibleModel: DEFAULT_OPENAI_COMPATIBLE_MODEL,
          openRouterModelMode: "auto-free",
          aiThinkingEnabled: false,
          aiInferBlockTypesEnabled: false,
          aiSecondPassEnabled: false,
          hasFinishedOnboarding: false,
          hasSeenChatGptWelcome: false,
          batchPaidTierOverride: false,
          batchPreferences: DEFAULT_BATCH_PREFERENCES,
          theme: "dark-organic",
          glossary: [],
          processingQueue: [],
          batchPageStatuses: {},
          chatGptSession: INITIAL_CHATGPT_SESSION,
          chatGptProfiles: [],
          chatGptModels: [],
          translationProfile: DEFAULT_TRANSLATION_PROFILE,
        });
      },
    }),
    {
      name: "manga-storage",
      partialize: (state) => ({
        useConvention: state.useConvention,
        currentProjectId: state.currentProjectId,
        translationEngine: state.translationEngine,
        geminiModel: state.geminiModel,
        chatGptModel: state.chatGptModel,
        ollamaModel: state.ollamaModel,
        openAiCompatibleProvider: state.openAiCompatibleProvider,
        openAiCompatibleModel: state.openAiCompatibleModel,
        openRouterModelMode: state.openRouterModelMode,
        aiThinkingEnabled: state.aiThinkingEnabled,
        aiInferBlockTypesEnabled: state.aiInferBlockTypesEnabled,
        aiSecondPassEnabled: state.aiSecondPassEnabled,
        hasFinishedOnboarding: state.hasFinishedOnboarding,
        hasSeenChatGptWelcome: state.hasSeenChatGptWelcome,
        batchPaidTierOverride: state.batchPaidTierOverride,
        batchPreferences: state.batchPreferences,
        theme: state.theme,
        translationProfile: state.translationProfile,
      }),
    }
  )
);
