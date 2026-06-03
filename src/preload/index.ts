import { contextBridge, ipcRenderer } from "electron";
import type { AppApi, ExportOptions, ProjectState } from "./types.js";

const api: AppApi = {
  getProject: () => ipcRenderer.invoke("project:get"),
  listProjects: () => ipcRenderer.invoke("projects:list"),
  createProject: (name?: string) => ipcRenderer.invoke("projects:create", name),
  openProject: (projectId: string) => ipcRenderer.invoke("projects:open", projectId),
  deleteProject: (projectId: string) => ipcRenderer.invoke("projects:delete", projectId),
  getStampVault: () => ipcRenderer.invoke("vault:get"),
  importVaultStamp: () => ipcRenderer.invoke("vault:import-stamp"),
  updateVaultStamp: (stamp) => ipcRenderer.invoke("vault:update-stamp", stamp),
  deleteVaultStamp: (stampId: string) => ipcRenderer.invoke("vault:delete-stamp", stampId),
  importFiles: () => ipcRenderer.invoke("files:import"),
  importStampImage: () => ipcRenderer.invoke("stamp:import"),
  getPagePreview: (pageId: string) => ipcRenderer.invoke("page:preview", pageId),
  getAssetDataUrl: (assetId: string) => ipcRenderer.invoke("asset:data-url", assetId),
  updateProject: (project: ProjectState) => ipcRenderer.invoke("project:update", project),
  exportPdf: (options?: Partial<ExportOptions>) => ipcRenderer.invoke("pdf:export", options)
};

contextBridge.exposeInMainWorld("invoiceApi", api);
