export type SourceKind = "pdf" | "image";

export type StampPlacement = {
  id: string;
  imageAssetId: string;
  x: number;
  y: number;
  width: number;
  height: number;
  textValues?: Record<string, string>;
};

export type StampTextMode = "static" | "perStamp" | "date" | "time" | "dateTime" | "fileName" | "pageNumber";

export type StampTextPlaceholder = {
  id: string;
  label: string;
  text: string;
  mode: StampTextMode;
  x: number;
  y: number;
  width: number;
  height: number;
  fontSize: number;
  color: string;
};

export type StampTemplate = {
  id: string;
  assetId: string;
  fileName: string;
  placeholders: StampTextPlaceholder[];
};

export type ProjectPage = {
  id: string;
  documentId: string;
  sourceKind: SourceKind;
  assetId: string;
  fileName: string;
  name?: string;
  pageIndex: number;
  rotation: 0 | 90 | 180 | 270;
  width: number;
  height: number;
  stamps?: StampPlacement[];
  stamp?: StampPlacement;
};

export type ProjectDocument = {
  id: string;
  name: string;
  sourceKind: SourceKind;
  pageIds: string[];
  expanded: boolean;
};

export type ProjectState = {
  id: string;
  name: string;
  projectDir: string;
  assetsDir: string;
  documents: ProjectDocument[];
  pages: ProjectPage[];
  stamps: StampTemplate[];
  selectedPageId?: string;
  lastStamp?: Omit<StampPlacement, "imageAssetId"> & { imageAssetId?: string };
  updatedAt: string;
};

export type ProjectSummary = {
  id: string;
  name: string;
  updatedAt: string;
  pageCount: number;
};

export type PagePreview = {
  kind: SourceKind;
  mimeType: string;
  dataUrl: string;
  pageIndex: number;
};

export type ImportResult = {
  project: ProjectState;
  importedCount: number;
};

export type ExportOptions = {
  filePath: string;
};

export type ExportResult = {
  filePath: string;
};

export type StampImportResult = {
  stamp: StampTemplate;
  dataUrl: string;
};

export type AppApi = {
  getProject: () => Promise<ProjectState | undefined>;
  listProjects: () => Promise<ProjectSummary[]>;
  createProject: (name?: string) => Promise<ProjectState>;
  openProject: (projectId: string) => Promise<ProjectState | undefined>;
  deleteProject: (projectId: string) => Promise<ProjectSummary[]>;
  getStampVault: () => Promise<StampTemplate[]>;
  importVaultStamp: () => Promise<StampImportResult | undefined>;
  updateVaultStamp: (stamp: StampTemplate) => Promise<StampTemplate[]>;
  deleteVaultStamp: (stampId: string) => Promise<StampTemplate[]>;
  importFiles: () => Promise<ImportResult | undefined>;
  importStampImage: () => Promise<{ assetId: string; dataUrl: string; fileName: string } | undefined>;
  getPagePreview: (pageId: string) => Promise<PagePreview>;
  getAssetDataUrl: (assetId: string) => Promise<string>;
  updateProject: (project: ProjectState) => Promise<ProjectState>;
  exportPdf: (options?: Partial<ExportOptions>) => Promise<ExportResult | undefined>;
};

declare global {
  interface Window {
    invoiceApi: AppApi;
  }
}
