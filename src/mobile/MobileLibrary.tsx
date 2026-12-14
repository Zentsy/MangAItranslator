import React, { useEffect, useMemo, useState } from "react";
import {
  Clock,
  Images,
  Package,
  Play,
  Search,
  Trash2,
  X,
} from "lucide-react";
import { dbService, resolveAssetUrl, type DBProject } from "@/services/dbService";
import { exportMangaiPackage } from "@/services/archiveService";
import { isTauriRuntime } from "@/services/platformService";
import { useMangaStore } from "@/store/useMangaStore";
import ConfirmModal from "@/components/ConfirmModal";
import NanquimLoading from "@/components/NanquimLoading";
import StatusModal, { type StatusType } from "@/components/StatusModal";

interface MobileLibraryProps {
  onOpenProject: (projectId: string) => Promise<void>;
  onProjectsChanged?: () => void;
}

type FilterStatus = "all" | "in_progress" | "completed";

const formatProjectDate = (value: string) => {
  const parsed = new Date(value.includes("T") ? value : value.replace(" ", "T"));
  if (Number.isNaN(parsed.getTime())) {
    return "Recente";
  }

  return new Intl.DateTimeFormat("pt-BR", {
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  }).format(parsed);
};

const MobileLibrary: React.FC<MobileLibraryProps> = ({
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
    void loadProjects();
  }, []);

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

  return (
    <div className="flex flex-1 flex-col overflow-hidden">
      {/* Header & Search */}
      <header className="shrink-0 space-y-3 border-b border-app-border bg-app-surface/70 px-4 py-3.5">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h1 className="text-lg font-bold tracking-tight text-app-text-primary">
              Biblioteca
            </h1>
            <p className="text-xs text-app-text-secondary">
              {filteredProjects.length}{" "}
              {filteredProjects.length === 1 ? "capítulo" : "capítulos"} no acervo
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 rounded-xl border border-app-border bg-app-bg px-3 py-2 focus-within:border-app-accent">
          <Search size={15} className="shrink-0 text-app-text-secondary" />
          <input
            type="text"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            placeholder="Buscar capítulo ou obra..."
            className="w-full bg-transparent text-sm text-app-text-primary outline-none placeholder:text-app-text-secondary/50"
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

        <div className="flex gap-1.5 overflow-x-auto no-scrollbar">
          {(
            [
              { id: "all" as FilterStatus, label: `Todas (${projects.length})` },
              {
                id: "in_progress" as FilterStatus,
                label: `Em Andamento (${inProgressCount})`,
              },
              {
                id: "completed" as FilterStatus,
                label: `Concluídas (${completedCount})`,
              },
            ]
          ).map((chip) => {
            const active = filterStatus === chip.id;
            return (
              <button
                key={chip.id}
                type="button"
                onClick={() => setFilterStatus(chip.id)}
                className={`shrink-0 rounded-full border px-3 py-1 text-xs font-semibold transition-colors ${
                  active
                    ? "border-app-accent bg-app-accent text-white"
                    : "border-app-border bg-app-bg text-app-text-secondary"
                }`}
              >
                {chip.label}
              </button>
            );
          })}
        </div>
      </header>

      {/* Project List */}
      <div className="flex-1 overflow-y-auto px-4 py-4 space-y-3">
        {loading ? (
          <div className="flex h-56 items-center justify-center">
            <NanquimLoading compact={false} text="Carregando acervo..." />
          </div>
        ) : filteredProjects.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-app-border bg-app-surface/60 p-6 text-center">
            <p className="text-sm font-semibold text-app-text-primary">
              Nenhum capítulo encontrado
            </p>
            <p className="mt-1 text-xs text-app-text-secondary">
              {searchTerm
                ? "Tente outro termo de busca ou limpe o filtro."
                : "Importe imagens, .cbz ou .mangai na tela inicial."}
            </p>
          </div>
        ) : (
          filteredProjects.map((project) => {
            const isCompleted = project.status === "completed";
            const progressVal = Math.round(project.progress || 0);
            const thumbUrl = resolveAssetUrl(project.thumbnail_path);
            const isExporting = exportingProjectId === project.id;

            return (
              <article
                key={project.id}
                className="rounded-2xl border border-app-border bg-app-surface p-3.5 space-y-3"
              >
                <div className="flex items-start gap-3">
                  <div className="h-16 w-12 shrink-0 overflow-hidden rounded-lg border border-app-border bg-app-bg">
                    {thumbUrl ? (
                      <img
                        src={thumbUrl}
                        alt={project.name}
                        className="h-full w-full object-cover"
                      />
                    ) : (
                      <div className="flex h-full w-full items-center justify-center text-app-text-secondary/50">
                        <Images size={16} />
                      </div>
                    )}
                  </div>

                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <span
                        className={`rounded-md px-1.5 py-0.5 text-[10px] font-bold uppercase ${
                          isCompleted
                            ? "bg-app-success/15 text-app-success"
                            : "bg-app-accent/15 text-app-accent"
                        }`}
                      >
                        {isCompleted ? "Concluído" : "Em andamento"}
                      </span>
                      <span className="inline-flex items-center gap-1 text-[11px] text-app-text-secondary">
                        <Clock size={11} />
                        {formatProjectDate(project.updated_at)}
                      </span>
                    </div>

                    <h2 className="truncate text-sm font-bold text-app-text-primary">
                      {project.name}
                    </h2>

                    <div className="flex items-center gap-2 pt-0.5">
                      <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-app-bg">
                        <div
                          className={`h-full rounded-full ${
                            isCompleted ? "bg-app-success" : "bg-app-accent"
                          }`}
                          style={{ width: `${progressVal}%` }}
                        />
                      </div>
                      <span className="text-[11px] font-semibold text-app-text-secondary">
                        {progressVal}%
                      </span>
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-2 border-t border-app-border/70 pt-2.5">
                  <button
                    type="button"
                    onClick={() => void onOpenProject(project.id)}
                    className="flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-app-accent px-3 py-2 text-xs font-bold text-white"
                  >
                    <Play size={13} className="fill-current" />
                    <span>Abrir</span>
                  </button>

                  <button
                    type="button"
                    disabled={isExporting}
                    onClick={() => void handleExportMangai(project)}
                    className="flex items-center justify-center gap-1.5 rounded-xl border border-app-border bg-app-bg px-3 py-2 text-xs font-semibold text-app-text-primary disabled:opacity-50"
                  >
                    <Package size={13} className="text-app-accent" />
                    <span>{isExporting ? "..." : ".mangai"}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setProjectToDelete(project)}
                    aria-label={`Excluir ${project.name}`}
                    className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-rose-500/35 bg-rose-500/10 text-rose-400"
                  >
                    <Trash2 size={14} />
                  </button>
                </div>
              </article>
            );
          })
        )}
      </div>

      <ConfirmModal
        isOpen={Boolean(projectToDelete)}
        onClose={() => setProjectToDelete(null)}
        onConfirm={() => {
          void confirmDelete();
        }}
        title="Excluir Manuscrito?"
        description={
          projectToDelete
            ? `Esta ação removerá "${projectToDelete.name}" permanentemente do armazenamento local deste dispositivo.`
            : ""
        }
        confirmText="Confirmar Exclusão"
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
