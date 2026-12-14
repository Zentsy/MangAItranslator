import { convertFileSrc, invoke } from "@tauri-apps/api/core";
import Database from "@tauri-apps/plugin-sql";
import { MangaPage } from "@/store/useMangaStore";

const DB_PATH = "sqlite:mangai.db";
const ASSET_PROTOCOL_PATTERN = /^(asset:|https?:\/\/asset\.localhost)/i;

const normalizeStoredPath = (path: string) => path.replace(/\\/g, "/");

export const resolveAssetUrl = (path?: string | null) => {
  if (!path) {
    return null;
  }

  if (ASSET_PROTOCOL_PATTERN.test(path)) {
    return path;
  }

  return convertFileSrc(normalizeStoredPath(path));
};

export interface DBProject {
  id: string;
  name: string;
  chapter: string;
  status: "in_progress" | "completed";
  created_at: string;
  updated_at: string;
  progress?: number;
  thumbnail_path?: string | null;
}

export interface GlossaryTerm {
  id: string;
  project_id: string;
  term: string;
  translation: string;
}

interface ProjectRow extends DBProject {
  completed_pages: number;
  total_pages: number;
}

interface PageRow {
  id: string;
  project_id: string;
  path: string;
  name: string;
  status: MangaPage["status"];
  order_index: number;
}

interface BlockRow {
  id: string;
  page_id: string;
  text: string;
  type: MangaPage["blocks"][number]["type"];
  order_index: number;
  bbox_x?: number | null;
  bbox_y?: number | null;
  bbox_w?: number | null;
  bbox_h?: number | null;
}

export const dbService = {
  async getDb() {
    return await Database.load(DB_PATH);
  },

  async createProject(name: string, chapter: string): Promise<string> {
    const db = await this.getDb();
    const id = crypto.randomUUID();
    await db.execute(
      "INSERT INTO projects (id, name, chapter, status) VALUES ($1, $2, $3, $4)",
      [id, name, chapter, "in_progress"]
    );
    return id;
  },

  async getProjects(): Promise<DBProject[]> {
    const db = await this.getDb();
    const projects = await db.select<ProjectRow[]>(`
      SELECT p.*,
      (SELECT path FROM pages WHERE project_id = p.id ORDER BY order_index ASC LIMIT 1) as thumbnail_path,
      (SELECT COUNT(*) FROM pages WHERE project_id = p.id AND status = 'completed') as completed_pages,
      (SELECT COUNT(*) FROM pages WHERE project_id = p.id) as total_pages
      FROM projects p
      ORDER BY updated_at DESC
    `);

    return projects.map((project) => ({
      ...project,
      progress: project.total_pages > 0 ? (project.completed_pages / project.total_pages) * 100 : 0,
    }));
  },

  async getProjectPages(projectId: string): Promise<MangaPage[]> {
    const db = await this.getDb();
    const pages = await db.select<PageRow[]>(
      "SELECT * FROM pages WHERE project_id = $1 ORDER BY order_index ASC",
      [projectId]
    );

    if (pages.length === 0) {
      return [];
    }

    const allBlocks = await db.select<BlockRow[]>(
      `SELECT b.*
       FROM blocks b
       INNER JOIN pages p ON p.id = b.page_id
       WHERE p.project_id = $1
       ORDER BY p.order_index ASC, b.order_index ASC`,
      [projectId]
    );

    const blocksByPageId = new Map<string, BlockRow[]>();
    for (const block of allBlocks) {
      const existing = blocksByPageId.get(block.page_id);
      if (existing) {
        existing.push(block);
      } else {
        blocksByPageId.set(block.page_id, [block]);
      }
    }

    return pages.map((page) => {
      const blocks = blocksByPageId.get(page.id) ?? [];

      return {
        id: page.id,
        url: resolveAssetUrl(page.path) || "",
        path: page.path,
        name: page.name,
        translation: "",
        status: page.status,
        blocks: blocks.map((block) => ({
          id: block.id,
          text: block.text,
          type: block.type,
          bbox:
            block.bbox_x != null &&
            block.bbox_y != null &&
            block.bbox_w != null &&
            block.bbox_h != null
              ? {
                  x: block.bbox_x,
                  y: block.bbox_y,
                  width: block.bbox_w,
                  height: block.bbox_h,
                }
              : undefined,
        })),
      };
    });
  },

  async savePage(projectId: string, page: MangaPage, orderIndex: number) {
    await invoke("save_page_atomic", {
      projectId,
      orderIndex,
      page: {
        id: page.id,
        path: page.path,
        name: page.name,
        status: page.status,
        blocks: (page.blocks ?? []).map((b) => ({
          id: b.id,
          text: b.text,
          type: b.type,
          bbox_x: b.bbox?.x ?? null,
          bbox_y: b.bbox?.y ?? null,
          bbox_w: b.bbox?.width ?? null,
          bbox_h: b.bbox?.height ?? null,
        })),
      },
    });
  },

  async deleteProject(id: string) {
    await invoke("delete_project_data", { projectId: id });
  },

  async wipeAllData() {
    await invoke("wipe_all_data");
  },

  async updateProjectStatus(id: string, status: "in_progress" | "completed") {
    const db = await this.getDb();
    await db.execute(
      "UPDATE projects SET status = $1, updated_at = CURRENT_TIMESTAMP WHERE id = $2",
      [status, id]
    );
  },

  async updateProjectName(id: string, name: string) {
    const db = await this.getDb();
    await db.execute(
      "UPDATE projects SET name = $1, chapter = $1, updated_at = CURRENT_TIMESTAMP WHERE id = $2",
      [name, id]
    );
  },

  async getProjectGlossary(projectId: string): Promise<GlossaryTerm[]> {
    const db = await this.getDb();
    return await db.select<GlossaryTerm[]>(
      "SELECT * FROM glossary WHERE project_id = $1 ORDER BY term ASC",
      [projectId]
    );
  },

  async upsertGlossaryTerm(projectId: string, term: string, translation: string, id?: string): Promise<string> {
    const db = await this.getDb();
    const termId = id || crypto.randomUUID();
    await db.execute(
      "INSERT OR REPLACE INTO glossary (id, project_id, term, translation) VALUES ($1, $2, $3, $4)",
      [termId, projectId, term, translation]
    );
    return termId;
  },

  async deleteGlossaryTerm(id: string) {
    const db = await this.getDb();
    await db.execute("DELETE FROM glossary WHERE id = $1", [id]);
  },
};
