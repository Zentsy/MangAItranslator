import React, { useEffect, useMemo, useState } from "react";
import { motion } from "framer-motion";
import { Images, Package, Search, Trash2, X } from "lucide-react";
import { dbService, resolveAssetUrl, type DBProject } from "@/services/dbService";
import { exportMangaiPackage } from "@/services/archiveService";
import { isTauriRuntime } from "@/services/platformService";
import { useMangaStore } from "@/store/useMangaStore";
import ConfirmModal from "@/components/ConfirmModal";
import NanquimLoading from "@/components/NanquimLoading";
import StatusModal, { type StatusType } from "@/components/StatusModal";

interface MobileLibraryProps {
  isActive?: boolean;
  onOpenProject: (projectId: string) => Promise<void>;
  onProjectsChanged?: () => void;
}

type FilterStatus = "all" | "in_progress" | "completed";

const MobileLibrary: React.FC<MobileLibraryProps> = ({
  isActive = true,
  onOpenProject,
  onProjectsChanged,
}) => {
  const [projects, setProjects] = useState<DBProject[]>([]);
  const [searchTerm, setSearchTerm] = useState("");
  const [filterStatus, setFilterStatus] = useState<FilterStatus>("all");
  const [loading, setLoading] = useState(true);
  const [exportingProjectId, setExportingProjectId] = useState<string | null>(null);
  const [projectToDelete, setProjectToDelete] = useState<DBProject | null>(null);
  const [statusModal, setStatusModal] = useState<{
    isOpen: boolean;
    title: string;
    description: string;
    type: StatusType;
  }>({
    isOpen: false,
    title: "",
    description: "",
    type: "info",
  });

  const { currentProjectId, cancelPendingSaves, clearStore } = useMangaStore();

  const loadProjects = async () => {
    if (!isTauriRuntime()) {
      setProjects([]);
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const data = await dbService.getProjects();
      setProjects(data);
    } catch (error) {
      console.error("Erro ao carregar projetos:", error);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (isActive) {
      void loadProjects();
    }
  }, [isActive]);

  const inProgressCount = useMemo(
    () => projects.filter((p) => p.status !== "completed").length,
    [projects]
  );
  const completedCount = useMemo(
    () => projects.filter((p) => p.status === "completed").length,
    [projects]
  );

  const filteredProjects = useMemo(() => {
    const query = searchTerm.trim().toLowerCase();
    return projects.filter((project) => {
      if (query && !project.name.toLowerCase().includes(query)) {
        return false;
      }
      if (filterStatus === "completed") return project.status === "completed";
      if (filterStatus === "in_progress") return project.status !== "completed";
      return true;
    });
  }, [projects, searchTerm, filterStatus]);

  const handleExportMangai = async (project: DBProject) => {
    setExportingProjectId(project.id);
    try {
      const exported = await exportMangaiPackage(project.id, project.name);
      if (exported) {
        setStatusModal({
          isOpen: true,
          title: "Pacote .mangai exportado",
          description: `"${project.name}" foi salvo com imagens, blocos traduzidos e glossário.`,
          type: "success",
        });
      }
    } catch (error) {
      setStatusModal({
        isOpen: true,
        title: "Falha ao exportar .mangai",
        description:
          error instanceof Error
            ? error.message
            : "Não foi possível gerar o pacote .mangai.",
        type: "error",
      });
    } finally {
      setExportingProjectId(null);
    }
  };

  const confirmDelete = async () => {
    if (!projectToDelete) return;
    const id = projectToDelete.id;

    if (id === currentProjectId) {
      cancelPendingSaves();
    }

    await dbService.deleteProject(id);

    if (id === currentProjectId) {
      clearStore();
    }

    setProjectToDelete(null);
    await loadProjects();
    onProjectsChanged?.();
  };

  const filterTabs: Array<{ id: FilterStatus; label: string; count: number }> = [
    { id: "all", label: "Todas", count: projects.length },
    { id: "in_progress", label: "Ativos", count: inProgressCount },
    { id: "completed", label: "Prontos", count: completedCount },
  ];

  return (
    <div className="flex flex-1 flex-col overflow-hidden">
      {/* Compact Header & Search */}
      <header className="shrink-0 space-y-3 px-4 pt-3.5 pb-2.5">
        <div className="flex items-center justify-between">
          <h1 className="text-xl font-bold tracking-tight text-app-text-primary">
            Acervo
          </h1>
          <span className="rounded-full border border-app-border/75 bg-app-surface px-2.5 py-0.5 font-mono text-[11px] font-semibold text-app-text-secondary">
            {filteredProjects.length}
          </span>
        </div>

        <div className="flex items-center gap-2 rounded-full border border-app-border/80 bg-app-surface px-3.5 py-2 focus-within:border-app-accent">
          <Search size={15} className="shrink-0 text-app-text-secondary" />
          <input
            type="text"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            placeholder="Buscar capítulo..."
            className="w-full bg-transparent text-sm text-app-text-primary outline-none placeholder:text-app-text-secondary/55"
          />
          {searchTerm && (
            <button
              type="button"
              onClick={() => setSearchTerm("")}
              aria-label="Limpar busca"
              className="text-app-text-secondary"
            >
              <X size={14} />
            </button>
          )}
        </div>

        {/* Animated Segmented Filter */}
        <div className="grid grid-cols-3 gap-1 rounded-full border border-app-border/75 bg-app-surface p-1">
          {filterTabs.map((tab) => {
            const active = filterStatus === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setFilterStatus(tab.id)}
                className={`relative rounded-full py-1.5 text-xs font-semibold transition-colors ${
                  active ? "text-white" : "text-app-text-secondary"
                }`}
              >
                {active && (
                  <motion.span
                    layoutId="library-filter-pill"
                    transition={{ type: "spring", stiffness: 460, damping: 34 }}
                    className="absolute inset-0 rounded-full bg-app-accent shadow-sm"
                  />
                )}
                <span className="relative z-10">
                  {tab.label} ({tab.count})
                </span>
              </button>
            );
          })}
        </div>
      </header>

      {/* Cover-Driven 2-Column Grid */}
      <div className="flex-1 overflow-y-auto px-4 pt-2 pb-28">
        {loading ? (
          <div className="flex h-56 items-center justify-center">
            <NanquimLoading compact={false} text="Carregando acervo..." />
          </div>
        ) : filteredProjects.length === 0 ? (
          <motion.div
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            className="mt-4 flex flex-col items-center justify-center rounded-3xl border border-dashed border-app-border/80 bg-app-surface/55 px-6 py-10 text-center"
          >
            <div className="mb-3 flex h-11 w-11 items-center justify-center rounded-2xl bg-app-accent/12 text-app-accent">
              <Images size={20} />
            </div>
            <p className="text-sm font-bold text-app-text-primary">
              Nenhum capítulo
            </p>
            <p className="mt-1 text-xs text-app-text-secondary">
              {searchTerm
                ? "Tente outro termo ou limpe a busca."
                : "Importe um capítulo pela tela inicial."}
            </p>
          </motion.div>
        ) : (
          <div className="grid grid-cols-2 gap-3">
            {filteredProjects.map((project, idx) => {
              const isCompleted = project.status === "completed";
              const progressVal = Math.round(project.progress || 0);
              const thumbUrl = resolveAssetUrl(project.thumbnail_path);
              const isExporting = exportingProjectId === project.id;

              return (
                <motion.article
                  key={project.id}
                  initial={{ opacity: 0, y: 12 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.22, delay: Math.min(idx * 0.04, 0.24) }}
                  className="group relative overflow-hidden rounded-2xl border border-app-border/75 bg-app-surface shadow-sm"
                >
                  {/* Tap Cover to Open */}
                  <motion.button
                    type="button"
                    whileTap={{ scale: 0.97 }}
                    onClick={() => void onOpenProject(project.id)}
                    className="relative block aspect-[3/4] w-full overflow-hidden bg-app-bg text-left"
                  >
                    {thumbUrl ? (
                      <img
                        src={thumbUrl}
                        alt={project.name}
                        className="h-full w-full object-cover"
                      />
                    ) : (
                      <div className="flex h-full w-full items-center justify-center text-app-text-secondary/40">
                        <Images size={24} />
                      </div>
                    )}

                    {/* Status Progress Pill */}
                    <span
                      className={`absolute left-2 top-2 rounded-full px-2 py-0.5 font-mono text-[10px] font-bold text-white shadow-sm backdrop-blur-md ${
                        isCompleted ? "bg-app-success/90" : "bg-app-accent/90"
                      }`}
                    >
                      {progressVal}%
                    </span>

                    {/* Bottom Title Overlay + Slim Progress */}
                    <div className="pointer-events-none absolute inset-x-0 bottom-0 h-20 bg-gradient-to-t from-black/90 via-black/55 to-transparent" />
                    <div className="absolute inset-x-2.5 bottom-2.5 space-y-1.5">
                      <h2 className="line-clamp-2 text-xs font-bold leading-snug text-[#F5EFE6]">
                        {project.name}
                      </h2>
                      <div className="h-1 w-full overflow-hidden rounded-full bg-white/20">
                        <div
                          className={`h-full rounded-full ${
                            isCompleted ? "bg-app-success" : "bg-app-accent"
                          }`}
                          style={{ width: `${progressVal}%` }}
                        />
                      </div>
                    </div>
                  </motion.button>

                  {/* Overlaid Compact Icon Actions */}
                  <div className="absolute right-2 top-2 flex items-center gap-1">
                    <motion.button
                      type="button"
                      whileTap={{ scale: 0.88 }}
                      disabled={isExporting}
                      onClick={() => void handleExportMangai(project)}
                      aria-label={`Exportar ${project.name} como .mangai`}
                      className="flex h-7 w-7 items-center justify-center rounded-full bg-black/60 text-[#F5EFE6] backdrop-blur-md disabled:opacity-50"
                    >
                      <Package size={13} />
                    </motion.button>
                    <motion.button
                      type="button"
                      whileTap={{ scale: 0.88 }}
                      onClick={() => setProjectToDelete(project)}
                      aria-label={`Excluir ${project.name}`}
                      className="flex h-7 w-7 items-center justify-center rounded-full bg-black/60 text-rose-300 backdrop-blur-md"
                    >
                      <Trash2 size={13} />
                    </motion.button>
                  </div>
                </motion.article>
              );
            })}
          </div>
        )}
      </div>

      <ConfirmModal
        isOpen={Boolean(projectToDelete)}
        onClose={() => setProjectToDelete(null)}
        onConfirm={() => {
          void confirmDelete();
        }}
        title="Excluir capítulo?"
        description={
          projectToDelete
            ? `"${projectToDelete.name}" será removido permanentemente deste dispositivo.`
            : ""
        }
        confirmText="Excluir"
        variant="destructive"
      />

      <StatusModal
        isOpen={statusModal.isOpen}
        onClose={() => setStatusModal({ ...statusModal, isOpen: false })}
        title={statusModal.title}
        description={statusModal.description}
        type={statusModal.type}
      />
    </div>
  );
};

export default MobileLibrary;
