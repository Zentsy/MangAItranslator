import React, { useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import {
  ArrowDownUp,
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
  badgeClass: string;
}> = [
  {
    id: "none",
    label: "Fala",
    badgeClass: "border-app-accent/40 bg-app-accent/15 text-app-accent",
  },
  {
    id: "rect",
    label: "Retângulo",
    badgeClass: "border-emerald-500/50 bg-emerald-500/15 text-emerald-400",
  },
  {
    id: "outside",
    label: "Fora",
    badgeClass: "border-sky-500/50 bg-sky-500/15 text-sky-400",
  },
  {
    id: "thought",
    label: "Pensam.",
    badgeClass: "border-violet-500/50 bg-violet-500/15 text-violet-400",
  },
  {
    id: "double",
    label: "Duplo",
    badgeClass: "border-rose-500/50 bg-rose-500/15 text-rose-400",
  },
];

const SNAP_HEIGHT_VALUE: Record<SheetSnap, string> = {
  collapsed: "calc(72px + env(safe-area-inset-bottom, 0px))",
  half: "48dvh",
  expanded: "78dvh",
};

const MobileBlocksSheet: React.FC<MobileBlocksSheetProps> = ({
  pageId,
  blocks,
  isBatchActive,
  onOpenUltra,
}) => {
  const [snap, setSnap] = useState<SheetSnap>("collapsed");
  const [openTypePickerId, setOpenTypePickerId] = useState<string | null>(null);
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
      setSnap((prev) => (prev === "collapsed" ? "half" : "expanded"));
    } else if (deltaY > 28) {
      setSnap((prev) => (prev === "expanded" ? "half" : "collapsed"));
    }
  };

  return (
    <motion.section
      aria-label="Blocos de tradução"
      initial={false}
      animate={{ height: SNAP_HEIGHT_VALUE[snap] }}
      transition={{ type: "spring", stiffness: 360, damping: 34, mass: 0.9 }}
      className="relative z-20 flex shrink-0 flex-col overflow-hidden rounded-t-3xl border-t border-app-border/80 bg-app-surface shadow-[0_-12px_32px_rgba(0,0,0,0.42)] pb-[env(safe-area-inset-bottom,0px)]"
    >
      {/* Drag Handle & Compact Header */}
      <div
        onPointerDown={handlePointerDown}
        onPointerUp={handlePointerUp}
        className="flex shrink-0 touch-none flex-col px-4 pt-2.5 pb-2.5 select-none"
      >
        <button
          type="button"
          onClick={cycleSnap}
          aria-label="Alternar tamanho do painel de blocos"
          className="mx-auto mb-2 flex h-2.5 w-16 items-center justify-center"
        >
          <span className="h-1 w-10 rounded-full bg-app-text-secondary/35" />
        </button>

        <div className="flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={cycleSnap}
            className="flex min-w-0 items-center gap-1.5 text-left"
          >
            <span className="text-sm font-bold tracking-tight text-app-text-primary">
              Blocos
            </span>
            <span className="font-mono text-xs font-semibold text-app-accent">
              · {blocks.length}
            </span>
            <ChevronUp
              size={15}
              className={`ml-0.5 text-app-text-secondary transition-transform duration-200 ${
                snap === "expanded" ? "rotate-180" : ""
              }`}
            />
          </button>

          <div className="flex shrink-0 items-center gap-1.5">
            <motion.button
              type="button"
              whileTap={{ scale: 0.92 }}
              onClick={() => {
                addBlock(pageId);
                if (snap === "collapsed") {
                  setSnap("half");
                }
              }}
              className="inline-flex h-8 items-center gap-1 rounded-full border border-app-border/80 bg-app-bg px-3 text-xs font-semibold text-app-text-primary"
            >
              <Plus size={13} />
              <span>Novo</span>
            </motion.button>

            <motion.button
              type="button"
              whileTap={{ scale: 0.92 }}
              onClick={onOpenUltra}
              disabled={isBatchActive}
              className="inline-flex h-8 items-center gap-1 rounded-full border border-app-accent/45 bg-app-accent/15 px-3 text-xs font-bold text-app-accent disabled:opacity-45"
            >
              <Zap size={12} />
              <span>ULTRA</span>
            </motion.button>
          </div>
        </div>
      </div>

      {/* Scrollable Airy Block Cards */}
      {snap !== "collapsed" && (
        <div className="min-h-0 flex-1 space-y-2.5 overflow-y-auto border-t border-app-border/60 px-4 py-3 pb-6">
          {blocks.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-app-border/80 bg-app-bg/50 px-4 py-7 text-center">
              <p className="text-xs font-semibold text-app-text-secondary">
                Nenhum bloco nesta página
              </p>
              <p className="mt-1 text-[11px] text-app-text-secondary/75">
                Toque em AI Draft ou + Novo.
              </p>
            </div>
          ) : (
            <AnimatePresence initial={false}>
              {blocks.map((block, index) => {
                const isLast = index === blocks.length - 1;
                const currentType =
                  BLOCK_TYPE_OPTIONS.find((opt) => opt.id === block.type) ||
                  BLOCK_TYPE_OPTIONS[0];
                const isTypeOpen = openTypePickerId === block.id;

                return (
                  <motion.div
                    key={block.id}
                    layout
                    initial={{ opacity: 0, y: 8 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, scale: 0.96 }}
                    transition={{ duration: 0.16 }}
                    className="space-y-2 rounded-2xl border border-app-border/75 bg-app-bg/75 p-3"
                  >
                    {/* Header: Number + Clickable Type Chip */}
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span className="inline-flex h-6 min-w-6 items-center justify-center rounded-full bg-app-accent/15 px-1.5 font-mono text-[11px] font-bold text-app-accent">
                          {index + 1}
                        </span>

                        <motion.button
                          type="button"
                          whileTap={{ scale: 0.93 }}
                          onClick={() =>
                            setOpenTypePickerId((prev) =>
                              prev === block.id ? null : block.id
                            )
                          }
                          className={`rounded-full border px-2.5 py-0.5 text-[10px] font-bold transition-colors ${currentType.badgeClass}`}
                        >
                          {currentType.label}
                        </motion.button>
                      </div>

                      <div className="flex items-center gap-1">
                        <motion.button
                          type="button"
                          whileTap={{ scale: 0.88 }}
                          disabled={isLast}
                          onClick={() => mergeBlockWithNext(pageId, block.id)}
                          aria-label="Mesclar com próximo bloco"
                          title="Mesclar com próximo"
                          className="flex h-7 w-7 items-center justify-center rounded-full border border-app-border/70 bg-app-surface text-app-text-secondary disabled:opacity-30"
                        >
                          <Merge size={13} />
                        </motion.button>

                        <motion.button
                          type="button"
                          whileTap={{ scale: 0.88 }}
                          disabled={isLast}
                          onClick={() => swapBlocks(pageId, index, index + 1)}
                          aria-label="Inverter com próximo bloco"
                          title="Inverter ordem"
                          className="flex h-7 w-7 items-center justify-center rounded-full border border-app-border/70 bg-app-surface text-app-text-secondary disabled:opacity-30"
                        >
                          <ArrowDownUp size={13} />
                        </motion.button>

                        <motion.button
                          type="button"
                          whileTap={{ scale: 0.88 }}
                          onClick={() => removeBlock(pageId, block.id)}
                          aria-label={`Remover bloco ${index + 1}`}
                          title="Remover bloco"
                          className="flex h-7 w-7 items-center justify-center rounded-full border border-rose-500/30 bg-rose-500/10 text-rose-400"
                        >
                          <Trash2 size={13} />
                        </motion.button>
                      </div>
                    </div>

                    {/* Expandable Semantic Type Selector */}
                    <AnimatePresence initial={false}>
                      {isTypeOpen && (
                        <motion.div
                          initial={{ opacity: 0, height: 0 }}
                          animate={{ opacity: 1, height: "auto" }}
                          exit={{ opacity: 0, height: 0 }}
                          transition={{ duration: 0.14 }}
                          className="overflow-hidden"
                        >
                          <div className="flex flex-wrap gap-1.5 pt-0.5 pb-1">
                            {BLOCK_TYPE_OPTIONS.map((opt) => {
                              const active = block.type === opt.id;
                              return (
                                <button
                                  key={opt.id}
                                  type="button"
                                  onClick={() => {
                                    updateBlock(pageId, block.id, { type: opt.id });
                                    setOpenTypePickerId(null);
                                  }}
                                  className={`rounded-full border px-2.5 py-0.5 text-[10px] font-bold transition-colors ${
                                    active
                                      ? opt.badgeClass
                                      : "border-app-border/70 bg-app-surface text-app-text-secondary"
                                  }`}
                                >
                                  {opt.label}
                                </button>
                              );
                            })}
                          </div>
                        </motion.div>
                      )}
                    </AnimatePresence>

                    {/* Clean Editable Textarea */}
                    <textarea
                      rows={2}
                      value={block.text}
                      onChange={(event) =>
                        updateBlock(pageId, block.id, { text: event.target.value })
                      }
                      placeholder="Texto do balão..."
                      className="w-full resize-none rounded-xl border border-transparent bg-app-surface/80 px-3 py-2 text-sm leading-relaxed text-app-text-primary outline-none placeholder:text-app-text-secondary/50 focus:border-app-accent/60"
                    />
                  </motion.div>
                );
              })}
            </AnimatePresence>
          )}
        </div>
      )}
    </motion.section>
  );
};

export default MobileBlocksSheet;
