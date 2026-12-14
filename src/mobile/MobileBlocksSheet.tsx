import React, { useRef, useState } from "react";
import {
  ArrowDownUp,
  ChevronDown,
  ChevronUp,
  Merge,
  Plus,
  Trash2,
  Zap,
} from "lucide-react";
import {
  useMangaStore,
  type BlockType,
  type TranslationBlock,
} from "@/store/useMangaStore";

export type SheetSnap = "collapsed" | "half" | "expanded";

interface MobileBlocksSheetProps {
  pageId: string;
  blocks: TranslationBlock[];
  isBatchActive: boolean;
  onOpenUltra: () => void;
}

const BLOCK_TYPE_OPTIONS: Array<{
  id: BlockType;
  label: string;
  short: string;
  activeClass: string;
}> = [
  {
    id: "none",
    label: "Padrão",
    short: "Fala",
    activeClass: "border-app-accent bg-app-accent/20 text-app-accent",
  },
  {
    id: "rect",
    label: "Retângulo",
    short: "[RET]",
    activeClass: "border-emerald-500/70 bg-emerald-500/15 text-emerald-400",
  },
  {
    id: "outside",
    label: "Fora",
    short: "{FORA}",
    activeClass: "border-sky-500/70 bg-sky-500/15 text-sky-400",
  },
  {
    id: "thought",
    label: "Pensam.",
    short: "(PEN)",
    activeClass: "border-violet-500/70 bg-violet-500/15 text-violet-400",
  },
  {
    id: "double",
    label: "Duplo",
    short: "//DBL",
    activeClass: "border-rose-500/70 bg-rose-500/15 text-rose-400",
  },
];

const SNAP_HEIGHT_CLASS: Record<SheetSnap, string> = {
  collapsed: "h-[66px]",
  half: "h-[46dvh]",
  expanded: "h-[76dvh]",
};

const MobileBlocksSheet: React.FC<MobileBlocksSheetProps> = ({
  pageId,
  blocks,
  isBatchActive,
  onOpenUltra,
}) => {
  const [snap, setSnap] = useState<SheetSnap>("collapsed");
  const dragStartYRef = useRef<number | null>(null);

  const {
    updateBlock,
    mergeBlockWithNext,
    swapBlocks,
    addBlock,
    removeBlock,
  } = useMangaStore();

  const cycleSnap = () => {
    setSnap((prev) =>
      prev === "collapsed" ? "half" : prev === "half" ? "expanded" : "collapsed"
    );
  };

  const handlePointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
    dragStartYRef.current = event.clientY;
  };

  const handlePointerUp = (event: React.PointerEvent<HTMLDivElement>) => {
    if (dragStartYRef.current === null) {
      return;
    }

    const deltaY = event.clientY - dragStartYRef.current;
    dragStartYRef.current = null;

    if (Math.abs(deltaY) < 18) {
      return;
    }

    if (deltaY < -28) {
      // Arrastou para cima
      setSnap((prev) => (prev === "collapsed" ? "half" : "expanded"));
    } else if (deltaY > 28) {
      // Arrastou para baixo
      setSnap((prev) => (prev === "expanded" ? "half" : "collapsed"));
    }
  };

  return (
    <section
      aria-label="Blocos de tradução"
      className={`relative z-20 flex shrink-0 flex-col rounded-t-2xl border-t border-app-border bg-app-surface shadow-[0_-8px_24px_rgba(0,0,0,0.35)] transition-[height] duration-200 ease-out ${SNAP_HEIGHT_CLASS[snap]}`}
    >
      {/* Drag Handle & Sheet Header */}
      <div
        onPointerDown={handlePointerDown}
        onPointerUp={handlePointerUp}
        className="flex shrink-0 touch-none flex-col px-3 pt-2 pb-2 select-none"
      >
        <button
          type="button"
          onClick={cycleSnap}
          aria-label="Alternar tamanho do painel de blocos"
          className="mx-auto mb-1.5 flex h-3 w-16 items-center justify-center"
        >
          <span className="h-1 w-10 rounded-full bg-app-text-secondary/40" />
        </button>

        <div className="flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={cycleSnap}
            className="flex min-w-0 items-center gap-2 text-left"
          >
            <span className="text-xs font-bold uppercase tracking-wide text-app-text-primary">
              Blocos ({blocks.length})
            </span>
            <span className="rounded-md border border-app-border bg-app-bg px-1.5 py-0.5 text-[10px] font-medium text-app-text-secondary">
              {snap === "collapsed"
                ? "Tocar para editar"
                : snap === "half"
                  ? "Meia tela"
                  : "Expandido"}
            </span>
            {snap === "expanded" ? (
              <ChevronDown size={15} className="text-app-text-secondary" />
            ) : (
              <ChevronUp size={15} className="text-app-text-secondary" />
            )}
          </button>

          <div className="flex shrink-0 items-center gap-1.5">
            <button
              type="button"
              onClick={onOpenUltra}
              disabled={isBatchActive}
              className="inline-flex items-center gap-1 rounded-lg border border-app-accent/50 bg-app-accent/15 px-2.5 py-1 text-[11px] font-bold text-app-accent disabled:opacity-45"
            >
              <Zap size={12} />
              <span>ULTRA</span>
            </button>

            <button
              type="button"
              onClick={() => {
                addBlock(pageId);
                if (snap === "collapsed") {
                  setSnap("half");
                }
              }}
              className="inline-flex items-center gap-1 rounded-lg border border-app-border bg-app-bg px-2.5 py-1 text-[11px] font-semibold text-app-text-primary active:border-app-accent"
            >
              <Plus size={12} />
              <span>Bloco</span>
            </button>
          </div>
        </div>
      </div>

      {/* Scrollable Blocks Body */}
      {snap !== "collapsed" && (
        <div className="min-h-0 flex-1 space-y-2.5 overflow-y-auto border-t border-app-border/70 px-3 py-2.5 pb-4">
          {blocks.length === 0 ? (
            <div className="rounded-xl border border-dashed border-app-border bg-app-bg/50 px-4 py-6 text-center">
              <p className="text-xs font-medium text-app-text-secondary">
                Nenhum bloco nesta página ainda.
              </p>
              <p className="mt-1 text-[11px] text-app-text-secondary/75">
                Use AI DRAFT no topo para traduzir ou toque em + Bloco.
              </p>
            </div>
          ) : (
            blocks.map((block, index) => {
              const isLast = index === blocks.length - 1;
              return (
                <div
                  key={block.id}
                  className="rounded-xl border border-app-border bg-app-bg/75 p-2.5 space-y-2"
                >
                  {/* Block Top Meta + Touch Actions */}
                  <div className="flex flex-wrap items-center justify-between gap-1.5">
                    <span className="rounded-md bg-app-surface px-2 py-0.5 font-mono text-[11px] font-bold text-app-accent">
                      #{String(index + 1).padStart(2, "0")}
                    </span>

                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        disabled={isLast}
                        onClick={() => mergeBlockWithNext(pageId, block.id)}
                        title="Mesclar com o próximo bloco"
                        className="inline-flex items-center gap-1 rounded-lg border border-app-border bg-app-surface px-2 py-1 text-[11px] font-medium text-app-text-primary disabled:opacity-35 active:border-app-accent"
                      >
                        <Merge size={12} />
                        <span>Mesclar</span>
                      </button>

                      <button
                        type="button"
                        disabled={isLast}
                        onClick={() => swapBlocks(pageId, index, index + 1)}
                        title="Inverter ordem com o próximo bloco"
                        className="inline-flex items-center gap-1 rounded-lg border border-app-border bg-app-surface px-2 py-1 text-[11px] font-medium text-app-text-primary disabled:opacity-35 active:border-app-accent"
                      >
                        <ArrowDownUp size={12} />
                        <span>Inverter</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => removeBlock(pageId, block.id)}
                        aria-label={`Remover bloco ${index + 1}`}
                        className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-rose-500/35 bg-rose-500/10 text-rose-400 active:bg-rose-500 active:text-white"
                      >
                        <Trash2 size={13} />
                      </button>
                    </div>
                  </div>

                  {/* Textarea */}
                  <textarea
                    rows={2}
                    value={block.text}
                    onChange={(event) =>
                      updateBlock(pageId, block.id, { text: event.target.value })
                    }
                    placeholder="Texto traduzido do balão..."
                    className="w-full resize-y rounded-lg border border-app-border bg-app-surface px-2.5 py-2 text-sm leading-snug text-app-text-primary outline-none placeholder:text-app-text-secondary/50 focus:border-app-accent"
                  />

                  {/* Semantic Type Chips */}
                  <div className="flex flex-wrap gap-1">
                    {BLOCK_TYPE_OPTIONS.map((opt) => {
                      const active = block.type === opt.id;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() =>
                            updateBlock(pageId, block.id, { type: opt.id })
                          }
                          className={`rounded-md border px-2 py-0.5 text-[10px] font-semibold transition-colors ${
                            active
                              ? opt.activeClass
                              : "border-app-border bg-app-surface text-app-text-secondary"
                          }`}
                        >
                          {opt.label}
                        </button>
                      );
                    })}
                  </div>
                </div>
              );
            })
          )}
        </div>
      )}
    </section>
  );
};

export default MobileBlocksSheet;
