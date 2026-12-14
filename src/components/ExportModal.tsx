import React, { useState } from 'react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from "@/components/ui/dialog";
import { FileText, FileCode2, Package } from "lucide-react";
import NanquimLoading from "@/components/NanquimLoading";
import { useMangaStore } from "@/store/useMangaStore";
import { exportMangaiPackage } from "@/services/archiveService";
import { dbService } from "@/services/dbService";

interface ExportModalProps {
  isOpen: boolean;
  onClose: () => void;
  onExport: (format: 'txt' | 'docx') => Promise<void>;
  onExportMangai?: () => Promise<void>;
}

const ExportModal: React.FC<ExportModalProps> = ({
  isOpen,
  onClose,
  onExport,
  onExportMangai,
}) => {
  const [isExporting, setIsExporting] = useState(false);
  const { currentProjectId, pages } = useMangaStore();

  const handleExport = async (format: 'txt' | 'docx') => {
    setIsExporting(true);
    try {
      await onExport(format);
      onClose();
    } catch (error) {
      console.error("Erro na exportação:", error);
    } finally {
      setIsExporting(false);
    }
  };

  const handleExportMangai = async () => {
    setIsExporting(true);
    try {
      if (onExportMangai) {
        await onExportMangai();
      } else if (currentProjectId) {
        const projects = await dbService.getProjects().catch(() => []);
        const projectName =
          projects.find((p) => p.id === currentProjectId)?.name ||
          pages[0]?.name ||
          "capitulo_mangai";
        await exportMangaiPackage(currentProjectId, projectName);
      }
      onClose();
    } catch (error) {
      console.error("Erro na exportação .mangai:", error);
    } finally {
      setIsExporting(false);
    }
  };

  return (
    <Dialog open={isOpen} onOpenChange={(open) => !isExporting && !open && onClose()}>
      <DialogContent className="border-2 border-app-border bg-app-card text-app-text-primary shadow-ink-lg w-[calc(100vw-1.5rem)] sm:max-w-lg max-h-[90dvh] overflow-y-auto p-4 sm:p-6 relative">
        {/* Cantoneiras Tonbo de Corte Editorial */}
        <div className="absolute top-2 left-2 font-pixel text-xs text-app-border select-none pointer-events-none">┌</div>
        <div className="absolute top-2 right-2 font-pixel text-xs text-app-border select-none pointer-events-none">┐</div>
        <div className="absolute bottom-2 left-2 font-pixel text-xs text-app-border select-none pointer-events-none">└</div>
        <div className="absolute bottom-2 right-2 font-pixel text-xs text-app-border select-none pointer-events-none">┘</div>

        {/* Retícula sutil */}
        <div className="halftone absolute inset-0 opacity-[0.03] pointer-events-none" />

        <div className="z-10 relative">
          <DialogHeader className="pt-2 text-left">
            <div className="flex items-center gap-3 pr-7">
              {/* Selo Hanko Editorial [出] */}
              <div className="inline-grid h-11 w-11 sm:h-12 sm:w-12 shrink-0 place-items-center border-2 border-app-text-primary bg-app-accent text-white shadow-ink-sm -rotate-2 select-none">
                <span className="font-brush text-2xl font-black leading-none">出</span>
              </div>

              <div className="min-w-0">
                <span className="font-pixel text-[9px] font-bold uppercase tracking-widest text-app-text-secondary/70">
                  DESPACHO EDITORIAL // EXPORT ARTIFACTS
                </span>
                <DialogTitle className="font-display text-xl sm:text-2xl uppercase tracking-wider text-app-text-primary leading-tight mt-0.5">
                  Exportar Capítulo
                </DialogTitle>
              </div>
            </div>

            <div className="mt-4 border border-dashed border-app-border bg-app-surface/60 p-3 shadow-inner">
              <DialogDescription className="font-mono text-xs text-app-text-secondary leading-relaxed">
                Selecione o formato de saída para diagramação externa ou pacote autocontido .mangai para transferir entre dispositivos.
              </DialogDescription>
            </div>
          </DialogHeader>

          {isExporting ? (
            <div className="my-8 flex flex-col items-center justify-center gap-3 border-2 border-dashed border-app-accent/40 bg-app-surface/80 p-8 shadow-inner">
              <NanquimLoading compact={false} text="Gerando Manuscrito..." />
            </div>
          ) : (
            <div className="my-5 space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {/* Botão TXT */}
                <button
                  type="button"
                  disabled={isExporting}
                  onClick={() => void handleExport('txt')}
                  className="group relative flex flex-col items-start gap-3 border-2 border-app-border bg-app-surface p-4 text-left transition-all hover:-translate-x-0.5 hover:-translate-y-0.5 hover:border-app-accent hover:bg-app-card hover:shadow-ink disabled:opacity-50"
                >
                  <div className="flex w-full items-center justify-between">
                    <div className="flex h-9 w-9 items-center justify-center border border-app-border bg-app-card text-app-text-primary group-hover:border-app-accent group-hover:text-app-accent transition-colors">
                      <FileText size={18} />
                    </div>
                    <span className="font-mono text-[10px] font-bold uppercase tracking-wider border border-app-border px-1.5 py-0.5 text-app-text-secondary/80">
                      .TXT
                    </span>
                  </div>
                  <div>
                    <span className="block font-display text-sm font-bold uppercase tracking-wider text-app-text-primary group-hover:text-app-accent transition-colors">
                      Texto Puro
                    </span>
                    <span className="mt-1 block font-mono text-[10px] text-app-text-secondary/70 leading-snug">
                      Roteiro limpo com marcações de balão e páginas
                    </span>
                  </div>
                </button>

                {/* Botão DOCX */}
                <button
                  type="button"
                  disabled={isExporting}
                  onClick={() => void handleExport('docx')}
                  className="group relative flex flex-col items-start gap-3 border-2 border-app-border bg-app-surface p-4 text-left transition-all hover:-translate-x-0.5 hover:-translate-y-0.5 hover:border-app-accent hover:bg-app-card hover:shadow-ink disabled:opacity-50"
                >
                  <div className="flex w-full items-center justify-between">
                    <div className="flex h-9 w-9 items-center justify-center border border-app-border bg-app-card text-app-text-primary group-hover:border-app-accent group-hover:text-app-accent transition-colors">
                      <FileCode2 size={18} />
                    </div>
                    <span className="font-mono text-[10px] font-bold uppercase tracking-wider border border-app-border px-1.5 py-0.5 text-app-text-secondary/80">
                      .DOCX
                    </span>
                  </div>
                  <div>
                    <span className="block font-display text-sm font-bold uppercase tracking-wider text-app-text-primary group-hover:text-app-accent transition-colors">
                      MS Word
                    </span>
                    <span className="mt-1 block font-mono text-[10px] text-app-text-secondary/70 leading-snug">
                      Tabelas de diálogo e notas para diagramadores
                    </span>
                  </div>
                </button>
              </div>

              {(onExportMangai || currentProjectId) && (
                <button
                  type="button"
                  disabled={isExporting}
                  onClick={() => void handleExportMangai()}
                  className="group relative flex w-full items-center justify-between gap-3 border-2 border-app-border bg-app-surface p-4 text-left transition-all hover:-translate-x-0.5 hover:-translate-y-0.5 hover:border-app-accent hover:bg-app-card hover:shadow-ink disabled:opacity-50"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="flex h-9 w-9 shrink-0 items-center justify-center border border-app-border bg-app-card text-app-accent group-hover:border-app-accent transition-colors">
                      <Package size={18} />
                    </div>
                    <div className="min-w-0">
                      <span className="block font-display text-sm font-bold uppercase tracking-wider text-app-text-primary group-hover:text-app-accent transition-colors">
                        Pacote Autocontido MangAI
                      </span>
                      <span className="mt-0.5 block font-mono text-[10px] text-app-text-secondary/70 leading-snug">
                        Inclui imagens originais, blocos traduzidos e glossário (PC ↔ Android)
                      </span>
                    </div>
                  </div>
                  <span className="shrink-0 font-mono text-[10px] font-bold uppercase tracking-wider border border-app-accent/60 bg-app-accent/10 px-2 py-0.5 text-app-accent">
                    .MANGAI
                  </span>
                </button>
              )}
            </div>
          )}

          <DialogFooter className="pt-2">
            <button
              type="button"
              onClick={onClose}
              disabled={isExporting}
              className="btn w-full border-2 border-app-border bg-app-surface py-2.5 font-bold text-xs uppercase tracking-wider text-app-text-secondary hover:border-app-accent hover:text-app-text-primary shadow-ink-sm transition-all disabled:opacity-50"
            >
              Cancelar
            </button>
          </DialogFooter>
        </div>
      </DialogContent>
    </Dialog>
  );
};

export default ExportModal;
