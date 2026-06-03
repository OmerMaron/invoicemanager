import { app, BrowserWindow, dialog, ipcMain, type OpenDialogOptions, type SaveDialogOptions } from "electron";
import isDev from "electron-is-dev";
import path from "node:path";
import { fileURLToPath } from "node:url";
import fs from "node:fs/promises";
import { constants as fsConstants } from "node:fs";
import { PDFDocument, degrees } from "pdf-lib";
import sharp from "sharp";
import { v4 as uuid } from "uuid";
import type { ExportOptions, PagePreview, ProjectPage, ProjectState, ProjectSummary, SourceKind, StampPlacement, StampTemplate, StampTextPlaceholder } from "../preload/types.js";
import type { AssetRecord, StoredProject } from "./model.js";
import { normalizeStamp, publicProject } from "./model.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

let mainWindow: BrowserWindow | undefined;
let project: StoredProject | undefined;

type StoredStampVault = {
  stamps: StampTemplate[];
  assets: AssetRecord[];
};

let stampVault: StoredStampVault | undefined;

const imageExtensions = new Set([".jpg", ".jpeg", ".png", ".tif", ".tiff", ".bmp"]);

function projectsRoot() {
  return path.join(app.getPath("userData"), "projects");
}

function vaultRoot() {
  return path.join(app.getPath("userData"), "stamp-vault");
}

function vaultAssetsDir() {
  return path.join(vaultRoot(), "assets");
}

function vaultFile() {
  return path.join(vaultRoot(), "vault.json");
}

function projectFile(projectDir: string) {
  return path.join(projectDir, "project.json");
}

async function exists(filePath: string) {
  try {
    await fs.access(filePath, fsConstants.F_OK);
    return true;
  } catch {
    return false;
  }
}

async function ensureProject(): Promise<StoredProject> {
  if (project) return project;
  const root = projectsRoot();
  await fs.mkdir(root, { recursive: true });
  const lastPath = path.join(root, "last-project.txt");

  if (await exists(lastPath)) {
    const savedDir = (await fs.readFile(lastPath, "utf8")).trim();
    const savedProjectFile = projectFile(savedDir);
    if (savedDir && (await exists(savedProjectFile))) {
      project = normalizeLoadedProject(JSON.parse(await fs.readFile(savedProjectFile, "utf8")) as StoredProject);
      await migrateProjectStampsToVault(project);
      return project;
    }
  }

  return createBlankProject();
}

function normalizeLoadedProject(loaded: StoredProject): StoredProject {
  loaded.stamps ??= [];
  loaded.pages = loaded.pages.map((page) => {
    const stamps = (page.stamps ?? (page.stamp ? [page.stamp] : []))
      .map((stamp) => normalizeStamp(stamp))
      .filter(Boolean) as StampPlacement[];
    return { ...page, stamps, stamp: stamps[0] };
  });
  return loaded;
}

async function createBlankProject(name = "פרויקט חשבוניות") {
  const root = projectsRoot();
  await fs.mkdir(root, { recursive: true });
  const id = uuid();
  const projectDir = path.join(root, id);
  const assetsDir = path.join(projectDir, "assets");
  await fs.mkdir(assetsDir, { recursive: true });
  project = {
    id,
    name,
    projectDir,
    assetsDir,
    documents: [],
    pages: [],
    stamps: [],
    assets: [],
    updatedAt: new Date().toISOString()
  };
  await saveProject();
  await fs.writeFile(path.join(root, "last-project.txt"), projectDir, "utf8");
  return project;
}

async function loadProjectById(projectId: string) {
  const projectDir = path.join(projectsRoot(), projectId);
  const filePath = projectFile(projectDir);
  if (!(await exists(filePath))) return undefined;
  project = normalizeLoadedProject(JSON.parse(await fs.readFile(filePath, "utf8")) as StoredProject);
  await migrateProjectStampsToVault(project);
  await fs.writeFile(path.join(projectsRoot(), "last-project.txt"), project.projectDir, "utf8");
  return project;
}

async function listProjectSummaries(): Promise<ProjectSummary[]> {
  const root = projectsRoot();
  await fs.mkdir(root, { recursive: true });
  const entries = await fs.readdir(root, { withFileTypes: true });
  const summaries: ProjectSummary[] = [];
  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    const filePath = projectFile(path.join(root, entry.name));
    if (!(await exists(filePath))) continue;
    try {
      const saved = normalizeLoadedProject(JSON.parse(await fs.readFile(filePath, "utf8")) as StoredProject);
      summaries.push({
        id: saved.id,
        name: saved.name,
        updatedAt: saved.updatedAt,
        pageCount: saved.pages.length
      });
    } catch {
      // Ignore broken project metadata; imported source files remain untouched.
    }
  }
  return summaries.sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt));
}

function activeProject() {
  if (!project) throw new Error("לא נבחר פרויקט פתוח.");
  return project;
}

async function saveProject() {
  const active = activeProject();
  active.stamps ??= [];
  active.updatedAt = new Date().toISOString();
  await fs.mkdir(active.projectDir, { recursive: true });
  await fs.mkdir(active.assetsDir, { recursive: true });
  await fs.writeFile(projectFile(active.projectDir), JSON.stringify(active, null, 2), "utf8");
}

async function ensureStampVault(): Promise<StoredStampVault> {
  if (stampVault) return stampVault;
  await fs.mkdir(vaultAssetsDir(), { recursive: true });
  if (await exists(vaultFile())) {
    try {
      const saved = JSON.parse(await fs.readFile(vaultFile(), "utf8")) as StoredStampVault;
      stampVault = {
        stamps: saved.stamps ?? [],
        assets: saved.assets ?? []
      };
      return stampVault;
    } catch {
      // A broken vault file should not prevent opening invoice projects.
    }
  }
  stampVault = { stamps: [], assets: [] };
  await saveStampVault();
  return stampVault;
}

async function saveStampVault() {
  const vault = await ensureStampVault();
  await fs.mkdir(vaultRoot(), { recursive: true });
  await fs.mkdir(vaultAssetsDir(), { recursive: true });
  await fs.writeFile(vaultFile(), JSON.stringify(vault, null, 2), "utf8");
}

async function copyAssetToVault(originalPath: string, preferredId?: string): Promise<AssetRecord> {
  const vault = await ensureStampVault();
  const assetId = preferredId ?? uuid();
  const ext = path.extname(originalPath).toLowerCase() || ".png";
  const targetPath = path.join(vaultAssetsDir(), `${assetId}${ext}`);
  await fs.copyFile(originalPath, targetPath);
  const asset: AssetRecord = {
    id: assetId,
    originalName: path.basename(originalPath),
    path: targetPath,
    mimeType: mimeFor(originalPath),
    kind: "image"
  };
  const index = vault.assets.findIndex((item) => item.id === asset.id);
  if (index >= 0) vault.assets[index] = asset;
  else vault.assets.push(asset);
  return asset;
}

async function migrateProjectStampsToVault(loaded: StoredProject) {
  if (!loaded.stamps?.length) return;
  const vault = await ensureStampVault();
  let changed = false;
  for (const stamp of loaded.stamps) {
    const existingStamp = vault.stamps.find((item) => item.id === stamp.id || item.assetId === stamp.assetId);
    const projectAsset = loaded.assets.find((asset) => asset.id === stamp.assetId);
    if (!vault.assets.some((asset) => asset.id === stamp.assetId) && projectAsset && (await exists(projectAsset.path))) {
      const vaultAsset = await copyAssetToVault(projectAsset.path, projectAsset.id);
      vaultAsset.originalName = projectAsset.originalName;
      vaultAsset.mimeType = projectAsset.mimeType;
      changed = true;
    }
    if (!existingStamp) {
      vault.stamps.push({ ...stamp, id: stamp.id || uuid(), placeholders: stamp.placeholders ?? [] });
      changed = true;
    }
  }
  if (changed) await saveStampVault();
}

function getProjectAsset(assetId: string): AssetRecord {
  const asset = activeProject().assets.find((item) => item.id === assetId);
  if (!asset) throw new Error("הקובץ המבוקש לא נמצא בפרויקט.");
  return asset;
}

async function getAnyAsset(assetId: string): Promise<AssetRecord> {
  const projectAsset = project?.assets.find((item) => item.id === assetId);
  if (projectAsset) return projectAsset;
  const vault = await ensureStampVault();
  const vaultAsset = vault.assets.find((item) => item.id === assetId);
  if (!vaultAsset) throw new Error("הקובץ המבוקש לא נמצא.");
  return vaultAsset;
}

function containRect(
  box: { x: number; y: number; width: number; height: number },
  image: { width: number; height: number }
) {
  const scale = Math.min(box.width / image.width, box.height / image.height);
  const width = image.width * scale;
  const height = image.height * scale;
  return {
    x: box.x + (box.width - width) / 2,
    y: box.y + (box.height - height) / 2,
    width,
    height
  };
}

function sourceKindFor(filePath: string): SourceKind | undefined {
  const ext = path.extname(filePath).toLowerCase();
  if (ext === ".pdf") return "pdf";
  if (imageExtensions.has(ext)) return "image";
  return undefined;
}

function mimeFor(filePath: string) {
  const ext = path.extname(filePath).toLowerCase();
  if (ext === ".pdf") return "application/pdf";
  if (ext === ".jpg" || ext === ".jpeg") return "image/jpeg";
  if (ext === ".png") return "image/png";
  if (ext === ".bmp") return "image/bmp";
  if (ext === ".tif" || ext === ".tiff") return "image/tiff";
  return "application/octet-stream";
}

async function copyAsset(originalPath: string, kind: SourceKind): Promise<AssetRecord> {
  const active = activeProject();
  const assetId = uuid();
  const ext = path.extname(originalPath).toLowerCase();
  const safeName = `${assetId}${ext}`;
  const targetPath = path.join(active.assetsDir, safeName);
  await fs.copyFile(originalPath, targetPath);
  const asset: AssetRecord = {
    id: assetId,
    originalName: path.basename(originalPath),
    path: targetPath,
    mimeType: mimeFor(originalPath),
    kind
  };
  active.assets.push(asset);
  return asset;
}

async function importPdf(filePath: string) {
  const active = activeProject();
  const asset = await copyAsset(filePath, "pdf");
  const bytes = await fs.readFile(asset.path);
  const doc = await PDFDocument.load(bytes, { ignoreEncryption: true });
  const documentId = uuid();
  const pageIds: string[] = [];

  doc.getPages().forEach((pdfPage, pageIndex) => {
    const size = pdfPage.getSize();
    const pageId = uuid();
    pageIds.push(pageId);
    active.pages.push({
      id: pageId,
      documentId,
      sourceKind: "pdf",
      assetId: asset.id,
      fileName: asset.originalName,
      pageIndex,
      rotation: 0,
      width: size.width,
      height: size.height
    });
  });

  active.documents.push({
    id: documentId,
    name: asset.originalName,
    sourceKind: "pdf",
    pageIds,
    expanded: false
  });
}

async function importImage(filePath: string) {
  const active = activeProject();
  const asset = await copyAsset(filePath, "image");
  const meta = await sharp(asset.path, { pages: 1 }).metadata();
  const width = meta.width ?? 595;
  const height = meta.height ?? 842;
  const documentId = uuid();
  const pageId = uuid();

  active.pages.push({
    id: pageId,
    documentId,
    sourceKind: "image",
    assetId: asset.id,
    fileName: asset.originalName,
    pageIndex: 0,
    rotation: 0,
    width,
    height
  });

  active.documents.push({
    id: documentId,
    name: asset.originalName,
    sourceKind: "image",
    pageIds: [pageId],
    expanded: true
  });
}

async function imageToPngDataUrl(filePath: string) {
  const png = await sharp(filePath, { pages: 1 }).rotate().png().toBuffer();
  return `data:image/png;base64,${png.toString("base64")}`;
}

async function assetDataUrl(asset: AssetRecord) {
  if (asset.kind === "image" && !["image/png", "image/jpeg"].includes(asset.mimeType)) {
    return imageToPngDataUrl(asset.path);
  }
  const bytes = await fs.readFile(asset.path);
  return `data:${asset.mimeType};base64,${bytes.toString("base64")}`;
}

async function embedImage(pdf: PDFDocument, asset: AssetRecord) {
  const ext = path.extname(asset.path).toLowerCase();
  const shouldUsePng = asset.mimeType === "image/png" || ![".jpg", ".jpeg"].includes(ext);
  if (shouldUsePng) {
    const png = asset.mimeType === "image/png" ? await fs.readFile(asset.path) : await sharp(asset.path, { pages: 1 }).rotate().png().toBuffer();
    return pdf.embedPng(png);
  }
  return pdf.embedJpg(await fs.readFile(asset.path));
}

async function stampTemplateFor(assetId: string): Promise<StampTemplate | undefined> {
  const vault = await ensureStampVault();
  return vault.stamps.find((stamp) => stamp.assetId === assetId) ?? activeProject().stamps?.find((stamp) => stamp.assetId === assetId);
}

function pageStamps(page: ProjectPage) {
  return (page.stamps ?? (page.stamp ? [page.stamp] : [])).map((stamp) => normalizeStamp(stamp)).filter(Boolean) as NonNullable<ReturnType<typeof normalizeStamp>>[];
}

function escapeXml(value: string) {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

async function stampPngWithText(asset: AssetRecord, template?: StampTemplate) {
  const base = sharp(asset.path, { pages: 1 }).rotate().png();
  const meta = await base.metadata();
  const width = meta.width ?? 600;
  const height = meta.height ?? 300;
  const placeholders = template?.placeholders.filter((placeholder) => placeholder.text.trim()) ?? [];
  if (placeholders.length === 0) {
    return base.toBuffer();
  }

  const textNodes = placeholders
    .map((placeholder) => {
      const x = (placeholder.x + placeholder.width / 2) * width;
      const y = (placeholder.y + placeholder.height / 2) * height;
      const fontSize = Math.max(8, (placeholder.fontSize / 100) * height);
      return `<text x="${x}" y="${y}" text-anchor="middle" dominant-baseline="middle" direction="rtl" unicode-bidi="plaintext" font-family="Arial, sans-serif" font-weight="600" font-size="${fontSize}" fill="${escapeXml(placeholder.color)}">${escapeXml(placeholder.text)}</text>`;
    })
    .join("");

  const svg = Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">${textNodes}</svg>`
  );
  return base.composite([{ input: svg, left: 0, top: 0 }]).png().toBuffer();
}

function resolvePlaceholderText(
  placeholder: StampTextPlaceholder,
  page: ProjectPage,
  pageNumber: number,
  totalPages: number
) {
  const now = new Date();
  const mode = placeholder.mode ?? "static";
  if (mode === "perStamp") return page.stamp?.textValues?.[placeholder.id] ?? placeholder.text;
  if (mode === "date") return new Intl.DateTimeFormat("he-IL").format(now);
  if (mode === "time") return new Intl.DateTimeFormat("he-IL", { hour: "2-digit", minute: "2-digit" }).format(now);
  if (mode === "dateTime") {
    return new Intl.DateTimeFormat("he-IL", {
      dateStyle: "short",
      timeStyle: "short"
    }).format(now);
  }
  if (mode === "fileName") return page.fileName;
  if (mode === "pageNumber") return `${pageNumber + 1}/${totalPages}`;
  return placeholder.text;
}

async function stampPngForPage(
  asset: AssetRecord,
  template: StampTemplate | undefined,
  page: ProjectPage,
  pageNumber: number,
  totalPages: number
) {
  if (!template) return stampPngWithText(asset);
  return stampPngWithText(asset, {
    ...template,
    placeholders: template.placeholders.map((placeholder) => ({
      ...placeholder,
      text: resolvePlaceholderText(placeholder, page, pageNumber, totalPages)
    }))
  });
}

async function exportMergedPdf(options?: Partial<ExportOptions>) {
  const active = activeProject();
  const outputPath = options?.filePath ?? (await chooseOutputPath());
  if (!outputPath) return undefined;

  const output = await PDFDocument.create();
  const loadedPdfCache = new Map<string, PDFDocument>();

  for (const [pageNumber, page] of active.pages.entries()) {
    let outputPage;
    if (page.sourceKind === "pdf") {
      const asset = getProjectAsset(page.assetId);
      let source = loadedPdfCache.get(asset.id);
      if (!source) {
        source = await PDFDocument.load(await fs.readFile(asset.path), { ignoreEncryption: true });
        loadedPdfCache.set(asset.id, source);
      }
      const [copiedPage] = await output.copyPages(source, [page.pageIndex]);
      outputPage = output.addPage(copiedPage);
    } else {
      const asset = getProjectAsset(page.assetId);
      const embedded = await embedImage(output, asset);
      outputPage = output.addPage([page.width, page.height]);
      outputPage.drawImage(embedded, {
        x: 0,
        y: 0,
        width: page.width,
        height: page.height
      });
    }

    if (page.rotation) {
      outputPage.setRotation(degrees(page.rotation));
    }

    for (const stamp of pageStamps(page)) {
      const stampAsset = await getAnyAsset(stamp.imageAssetId);
      const template = await stampTemplateFor(stamp.imageAssetId);
      const pageForStamp = { ...page, stamp };
      const image = await output.embedPng(await stampPngForPage(stampAsset, template, pageForStamp, pageNumber, active.pages.length));
      const pageSize = outputPage.getSize();
      const stampWidth = stamp.width * pageSize.width;
      const stampHeight = stamp.height * pageSize.height;
      const drawRect = containRect({
        x: stamp.x * pageSize.width,
        y: pageSize.height - stamp.y * pageSize.height - stampHeight,
        width: stampWidth,
        height: stampHeight
      }, image);
      outputPage.drawImage(image, drawRect);
    }
  }

  await fs.writeFile(outputPath, await output.save({ useObjectStreams: true }));
  return { filePath: outputPath };
}

async function chooseOutputPath() {
  const dialogOptions: SaveDialogOptions = {
    title: "שמירת PDF סופי",
    defaultPath: "חשבוניות-מאוחד.pdf",
    filters: [{ name: "PDF", extensions: ["pdf"] }]
  };
  const result = mainWindow
    ? await dialog.showSaveDialog(mainWindow, dialogOptions)
    : await dialog.showSaveDialog(dialogOptions);
  return result.canceled ? undefined : result.filePath;
}

async function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1360,
    height: 900,
    minWidth: 980,
    minHeight: 680,
    title: "סידור חשבוניות",
    webPreferences: {
      preload: path.join(__dirname, "../preload/index.js"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false
    }
  });

  if (isDev) {
    await mainWindow.loadURL("http://127.0.0.1:5173");
  } else {
    await mainWindow.loadFile(path.join(__dirname, "../../renderer/index.html"));
  }
}

app.whenReady().then(createWindow);

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") app.quit();
});

app.on("activate", () => {
  if (BrowserWindow.getAllWindows().length === 0) void createWindow();
});

ipcMain.handle("project:get", async () => {
  return project ? publicProject(project) : undefined;
});

ipcMain.handle("projects:list", async () => listProjectSummaries());

ipcMain.handle("projects:create", async (_event, name?: string) => {
  const created = await createBlankProject(name?.trim() || "פרויקט חשבוניות");
  return publicProject(created);
});

ipcMain.handle("projects:open", async (_event, projectId: string) => {
  const opened = await loadProjectById(projectId);
  return opened ? publicProject(opened) : undefined;
});

ipcMain.handle("projects:delete", async (_event, projectId: string) => {
  const targetDir = path.join(projectsRoot(), projectId);
  if (project?.id === projectId) project = undefined;
  if (await exists(targetDir)) {
    await fs.rm(targetDir, { recursive: true, force: true });
  }
  const lastPath = path.join(projectsRoot(), "last-project.txt");
  if (await exists(lastPath)) {
    const lastDir = (await fs.readFile(lastPath, "utf8")).trim();
    if (lastDir === targetDir) await fs.writeFile(lastPath, "", "utf8");
  }
  return listProjectSummaries();
});

ipcMain.handle("files:import", async () => {
  await ensureProject();
  const active = activeProject();
  const dialogOptions: OpenDialogOptions = {
    title: "בחירת קבצי PDF או תמונות",
    properties: ["openFile", "multiSelections"],
    filters: [
      { name: "PDF ותמונות", extensions: ["pdf", "jpg", "jpeg", "png", "tif", "tiff", "bmp"] },
      { name: "PDF", extensions: ["pdf"] },
      { name: "תמונות", extensions: ["jpg", "jpeg", "png", "tif", "tiff", "bmp"] }
    ]
  };
  const result = mainWindow
    ? await dialog.showOpenDialog(mainWindow, dialogOptions)
    : await dialog.showOpenDialog(dialogOptions);
  if (result.canceled || result.filePaths.length === 0) return undefined;

  for (const filePath of result.filePaths) {
    const kind = sourceKindFor(filePath);
    if (kind === "pdf") await importPdf(filePath);
    if (kind === "image") await importImage(filePath);
  }
  active.selectedPageId ??= active.pages[0]?.id;
  await saveProject();
  return { project: publicProject(activeProject()), importedCount: result.filePaths.length };
});

ipcMain.handle("stamp:import", async () => {
  const imported = await importVaultStamp();
  return imported
    ? { assetId: imported.stamp.assetId, fileName: imported.stamp.fileName, dataUrl: imported.dataUrl }
    : undefined;
});

async function importVaultStamp() {
  const vault = await ensureStampVault();
  const dialogOptions: OpenDialogOptions = {
    title: "בחירת תמונת חותמת או חתימה",
    properties: ["openFile"],
    filters: [{ name: "תמונות", extensions: ["jpg", "jpeg", "png", "tif", "tiff", "bmp"] }]
  };
  const result = mainWindow
    ? await dialog.showOpenDialog(mainWindow, dialogOptions)
    : await dialog.showOpenDialog(dialogOptions);
  if (result.canceled || !result.filePaths[0]) return undefined;
  const asset = await copyAssetToVault(result.filePaths[0]);
  const stamp: StampTemplate = {
    id: uuid(),
    assetId: asset.id,
    fileName: asset.originalName,
    placeholders: []
  };
  vault.stamps.push(stamp);
  await saveStampVault();
  return { stamp, dataUrl: await assetDataUrl(asset) };
}

ipcMain.handle("vault:get", async () => {
  const vault = await ensureStampVault();
  if (project) await migrateProjectStampsToVault(project);
  return vault.stamps;
});

ipcMain.handle("vault:import-stamp", async () => importVaultStamp());

ipcMain.handle("vault:update-stamp", async (_event, stamp: StampTemplate) => {
  const vault = await ensureStampVault();
  const index = vault.stamps.findIndex((item) => item.id === stamp.id);
  const normalized = { ...stamp, placeholders: stamp.placeholders ?? [] };
  if (index >= 0) vault.stamps[index] = normalized;
  else vault.stamps.push(normalized);
  await saveStampVault();
  return vault.stamps;
});

ipcMain.handle("vault:delete-stamp", async (_event, stampId: string) => {
  const vault = await ensureStampVault();
  const deleted = vault.stamps.find((stamp) => stamp.id === stampId);
  vault.stamps = vault.stamps.filter((stamp) => stamp.id !== stampId);
  if (deleted && !vault.stamps.some((stamp) => stamp.assetId === deleted.assetId)) {
    const asset = vault.assets.find((item) => item.id === deleted.assetId);
    vault.assets = vault.assets.filter((item) => item.id !== deleted.assetId);
    if (asset && (await exists(asset.path))) await fs.rm(asset.path, { force: true });
  }
  await saveStampVault();
  return vault.stamps;
});

ipcMain.handle("page:preview", async (_event, pageId: string): Promise<PagePreview> => {
  await ensureProject();
  const page = activeProject().pages.find((item) => item.id === pageId);
  if (!page) throw new Error("העמוד המבוקש לא נמצא.");
  const asset = getProjectAsset(page.assetId);
  return {
    kind: page.sourceKind,
    mimeType: asset.mimeType,
    dataUrl: await assetDataUrl(asset),
    pageIndex: page.pageIndex
  };
});

ipcMain.handle("asset:data-url", async (_event, assetId: string) => {
  return assetDataUrl(await getAnyAsset(assetId));
});

ipcMain.handle("project:update", async (_event, publicState: ProjectState) => {
  await ensureProject();
  const active = activeProject();
  project = {
    ...active,
    ...publicState,
    assets: active.assets,
    stamps: publicState.stamps ?? [],
    pages: publicState.pages.map((page) => {
      const stamps = (page.stamps ?? (page.stamp ? [page.stamp] : [])).map((stamp) => normalizeStamp(stamp)).filter(Boolean) as StampPlacement[];
      return {
        ...page,
        stamps,
        stamp: stamps[0]
      };
    })
  };
  await saveProject();
  return publicProject(activeProject());
});

ipcMain.handle("pdf:export", async (_event, options?: Partial<ExportOptions>) => {
  await ensureProject();
  return exportMergedPdf(options);
});
