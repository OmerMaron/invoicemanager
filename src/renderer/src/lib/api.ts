import { degrees, PDFDocument } from "pdf-lib";
import { v4 as uuid } from "uuid";
import type {
  AppApi,
  ImportResult,
  PagePreview,
  ProjectPage,
  ProjectSummary,
  ProjectState,
  SourceKind,
  StampTemplate,
  StampPlacement,
  StampTextPlaceholder
} from "../../../preload/types";

const browserProject: ProjectState = {
  id: "browser-preview",
  name: "פרויקט חשבוניות",
  projectDir: "",
  assetsDir: "",
  documents: [],
  pages: [],
  stamps: [],
  updatedAt: new Date().toISOString()
};

type BrowserAsset = {
  id: string;
  file?: File;
  dataUrl: string;
  kind: SourceKind;
  mimeType: string;
  originalName?: string;
};

const browserAssets = new Map<string, BrowserAsset>();
const imageTypes = new Set(["image/jpeg", "image/png", "image/bmp", "image/tiff"]);
const browserProjectsKey = "invoice-workflow-projects";
const browserActiveProjectKey = "invoice-workflow-active-project";
const browserStampVaultKey = "invoice-workflow-stamp-vault";

type BrowserVaultAsset = {
  id: string;
  dataUrl: string;
  mimeType: string;
  originalName: string;
};

type BrowserStampVault = {
  stamps: StampTemplate[];
  assets: BrowserVaultAsset[];
};

function emptyBrowserProject(name = "פרויקט חשבוניות"): ProjectState {
  return {
    id: uuid(),
    name,
    projectDir: "",
    assetsDir: "",
    documents: [],
    pages: [],
    stamps: [],
    updatedAt: new Date().toISOString()
  };
}

function readBrowserProjects(): ProjectState[] {
  try {
    return JSON.parse(localStorage.getItem(browserProjectsKey) ?? "[]") as ProjectState[];
  } catch {
    return [];
  }
}

function readBrowserStampVault(): BrowserStampVault {
  try {
    const saved = JSON.parse(localStorage.getItem(browserStampVaultKey) ?? "{\"stamps\":[],\"assets\":[]}") as BrowserStampVault;
    saved.assets.forEach((asset) => {
      if (!browserAssets.has(asset.id)) {
        browserAssets.set(asset.id, {
          id: asset.id,
          dataUrl: asset.dataUrl,
          kind: "image",
          mimeType: asset.mimeType,
          originalName: asset.originalName
        });
      }
    });
    return { stamps: saved.stamps ?? [], assets: saved.assets ?? [] };
  } catch {
    return { stamps: [], assets: [] };
  }
}

function writeBrowserStampVault(vault: BrowserStampVault) {
  localStorage.setItem(browserStampVaultKey, JSON.stringify(vault));
}

function migrateBrowserProjectStamps(project: ProjectState) {
  if (!project.stamps?.length) return;
  const vault = readBrowserStampVault();
  let changed = false;
  project.stamps.forEach((stamp) => {
    if (!vault.stamps.some((item) => item.id === stamp.id || item.assetId === stamp.assetId)) {
      vault.stamps.push({ ...stamp, placeholders: stamp.placeholders ?? [] });
      changed = true;
    }
  });
  if (changed) writeBrowserStampVault(vault);
}

function writeBrowserProjects(projects: ProjectState[]) {
  localStorage.setItem(browserProjectsKey, JSON.stringify(projects));
}

function saveBrowserProject(project: ProjectState) {
  const updated = { ...project, updatedAt: new Date().toISOString() };
  const projects = readBrowserProjects();
  const index = projects.findIndex((item) => item.id === updated.id);
  if (index >= 0) projects[index] = updated;
  else projects.push(updated);
  writeBrowserProjects(projects);
  localStorage.setItem(browserActiveProjectKey, updated.id);
  Object.assign(browserProject, structuredClone(updated));
  return structuredClone(browserProject);
}

function projectSummary(project: ProjectState): ProjectSummary {
  return {
    id: project.id,
    name: project.name,
    updatedAt: project.updatedAt,
    pageCount: project.pages.length
  };
}

function listBrowserProjectSummaries() {
  return readBrowserProjects()
    .map(projectSummary)
    .sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt));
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

function readFileAsDataUrl(file: File) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(reader.error);
    reader.onload = () => resolve(String(reader.result));
    reader.readAsDataURL(file);
  });
}

function readFileAsArrayBuffer(file: File) {
  return new Promise<ArrayBuffer>((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(reader.error);
    reader.onload = () => resolve(reader.result as ArrayBuffer);
    reader.readAsArrayBuffer(file);
  });
}

function pickFiles(accept: string, multiple: boolean) {
  return new Promise<File[]>((resolve) => {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = accept;
    input.multiple = multiple;
    input.style.display = "none";
    document.body.appendChild(input);
    input.addEventListener("change", () => {
      const files = Array.from(input.files ?? []);
      input.remove();
      resolve(files);
    });
    input.click();
  });
}

function getImageSize(dataUrl: string) {
  return new Promise<{ width: number; height: number }>((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve({ width: image.naturalWidth || 595, height: image.naturalHeight || 842 });
    image.onerror = () => reject(new Error("לא ניתן לקרוא את קובץ התמונה בדפדפן."));
    image.src = dataUrl;
  });
}

async function browserImageToPngBytes(asset: BrowserAsset) {
  if (asset.mimeType === "image/png") {
    if (asset.file) return new Uint8Array(await readFileAsArrayBuffer(asset.file));
    return new Uint8Array(await (await fetch(asset.dataUrl)).arrayBuffer());
  }

  const image = new Image();
  image.src = asset.dataUrl;
  await image.decode();
  const canvas = document.createElement("canvas");
  canvas.width = image.naturalWidth || 595;
  canvas.height = image.naturalHeight || 842;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("לא ניתן להכין תמונה לייצוא.");
  context.drawImage(image, 0, 0);
  const blob = await new Promise<Blob>((resolve, reject) =>
    canvas.toBlob((result) => (result ? resolve(result) : reject(new Error("לא ניתן להמיר תמונה ל-PDF."))), "image/png")
  );
  return new Uint8Array(await blob.arrayBuffer());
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
  if (mode === "dateTime") return new Intl.DateTimeFormat("he-IL", { dateStyle: "short", timeStyle: "short" }).format(now);
  if (mode === "fileName") return page.fileName;
  if (mode === "pageNumber") return `${pageNumber + 1}/${totalPages}`;
  return placeholder.text;
}

function pageStamps(page: ProjectPage): StampPlacement[] {
  return (page.stamps ?? (page.stamp ? [page.stamp] : [])).map((stamp) => ({
    ...stamp,
    id: stamp.id || crypto.randomUUID(),
    textValues: stamp.textValues ?? {}
  }));
}

async function browserStampToPngBytes(
  asset: BrowserAsset,
  template: StampTemplate | undefined,
  page: ProjectPage,
  pageNumber: number,
  totalPages: number
) {
  if (!template || template.placeholders.length === 0) {
    return browserImageToPngBytes(asset);
  }

  const image = new Image();
  image.src = asset.dataUrl;
  await image.decode();
  const canvas = document.createElement("canvas");
  canvas.width = image.naturalWidth || 595;
  canvas.height = image.naturalHeight || 300;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("לא ניתן להכין חותמת לייצוא.");
  context.clearRect(0, 0, canvas.width, canvas.height);
  context.drawImage(image, 0, 0, canvas.width, canvas.height);
  context.textBaseline = "top";
  context.direction = "rtl";
  context.textAlign = "center";

  for (const placeholder of template.placeholders) {
    const text = resolvePlaceholderText(placeholder, page, pageNumber, totalPages).trim();
    if (!text) continue;
    const x = placeholder.x * canvas.width;
    const y = placeholder.y * canvas.height;
    const width = placeholder.width * canvas.width;
    const height = placeholder.height * canvas.height;
    context.fillStyle = placeholder.color;
    context.font = `600 ${Math.max(8, (placeholder.fontSize / 100) * canvas.height)}px Arial, sans-serif`;
    context.fillText(text, x + width / 2, y + height / 2 - Math.max(8, placeholder.fontSize), width);
  }

  const blob = await new Promise<Blob>((resolve, reject) =>
    canvas.toBlob((result) => (result ? resolve(result) : reject(new Error("לא ניתן לייצא חותמת."))), "image/png")
  );
  return new Uint8Array(await blob.arrayBuffer());
}

async function importBrowserFile(file: File) {
  const kind: SourceKind | undefined = file.type === "application/pdf" || file.name.toLowerCase().endsWith(".pdf")
    ? "pdf"
    : imageTypes.has(file.type) || /\.(jpe?g|png|bmp|tiff?)$/i.test(file.name)
      ? "image"
      : undefined;
  if (!kind) return;

  const assetId = uuid();
  const dataUrl = await readFileAsDataUrl(file);
  const asset: BrowserAsset = {
    id: assetId,
    file,
    dataUrl,
    kind,
    mimeType: file.type || (kind === "pdf" ? "application/pdf" : "image/png")
  };
  browserAssets.set(assetId, asset);

  const documentId = uuid();
  const pageIds: string[] = [];
  if (kind === "pdf") {
    const pdf = await PDFDocument.load(await readFileAsArrayBuffer(file), { ignoreEncryption: true });
    pdf.getPages().forEach((pdfPage, pageIndex) => {
      const { width, height } = pdfPage.getSize();
      const pageId = uuid();
      pageIds.push(pageId);
      browserProject.pages.push({
        id: pageId,
        documentId,
        sourceKind: "pdf",
        assetId,
        fileName: file.name,
        pageIndex,
        rotation: 0,
        width,
        height
      });
    });
  } else {
    const { width, height } = await getImageSize(dataUrl);
    const pageId = uuid();
    pageIds.push(pageId);
    browserProject.pages.push({
      id: pageId,
      documentId,
      sourceKind: "image",
      assetId,
      fileName: file.name,
      pageIndex: 0,
      rotation: 0,
      width,
      height
    });
  }

  browserProject.documents.push({
    id: documentId,
    name: file.name,
    sourceKind: kind,
    pageIds,
    expanded: kind === "image"
  });
}

async function exportBrowserPdf(project: ProjectState) {
  const output = await PDFDocument.create();
  const pdfCache = new Map<string, PDFDocument>();

  for (const [pageNumber, page] of project.pages.entries()) {
    const asset = browserAssets.get(page.assetId);
    if (!asset) continue;

    const outputPage = page.sourceKind === "pdf"
      ? await (async () => {
          let source = pdfCache.get(asset.id);
          if (!source) {
            if (!asset.file) throw new Error("קובץ ה-PDF לא זמין בדפדפן אחרי רענון.");
            source = await PDFDocument.load(await readFileAsArrayBuffer(asset.file), { ignoreEncryption: true });
            pdfCache.set(asset.id, source);
          }
          const [copied] = await output.copyPages(source, [page.pageIndex]);
          return output.addPage(copied);
        })()
      : await (async () => {
          const embedded = asset.mimeType === "image/jpeg"
            ? await output.embedJpg(asset.file ? await readFileAsArrayBuffer(asset.file) : await (await fetch(asset.dataUrl)).arrayBuffer())
            : await output.embedPng(await browserImageToPngBytes(asset));
          const created = output.addPage([page.width, page.height]);
          created.drawImage(embedded, { x: 0, y: 0, width: page.width, height: page.height });
          return created;
        })();

    if (page.rotation) {
      outputPage.setRotation(degrees(page.rotation));
    }

    for (const stamp of pageStamps(page)) {
      const stampAsset = browserAssets.get(stamp.imageAssetId);
      if (stampAsset) {
        const stampTemplate =
          readBrowserStampVault().stamps.find((template) => template.assetId === stamp.imageAssetId) ??
          project.stamps.find((template) => template.assetId === stamp.imageAssetId);
        const pageForStamp = { ...page, stamp };
        const stampImage = await output.embedPng(
          await browserStampToPngBytes(stampAsset, stampTemplate, pageForStamp, pageNumber, project.pages.length)
        );
        const { width, height } = outputPage.getSize();
        const stampWidth = stamp.width * width;
        const stampHeight = stamp.height * height;
        const drawRect = containRect({
          x: stamp.x * width,
          y: height - stamp.y * height - stampHeight,
          width: stampWidth,
          height: stampHeight
        }, stampImage);
        outputPage.drawImage(stampImage, drawRect);
      }
    }
  }

  const bytes = await output.save({ useObjectStreams: true });
  const blob = new Blob([bytes.buffer as ArrayBuffer], { type: "application/pdf" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = "חשבוניות-מאוחד.pdf";
  anchor.click();
  URL.revokeObjectURL(url);
  return { filePath: anchor.download };
}

const browserApi: AppApi = {
  getProject: async () => {
    const activeId = localStorage.getItem(browserActiveProjectKey);
    const active = readBrowserProjects().find((project) => project.id === activeId);
    if (!active) return undefined;
    migrateBrowserProjectStamps(active);
    Object.assign(browserProject, structuredClone(active));
    return structuredClone(browserProject);
  },
  listProjects: async () => listBrowserProjectSummaries(),
  createProject: async (name?: string) => saveBrowserProject(emptyBrowserProject(name?.trim() || "פרויקט חשבוניות")),
  openProject: async (projectId: string) => {
    const found = readBrowserProjects().find((project) => project.id === projectId);
    if (!found) return undefined;
    migrateBrowserProjectStamps(found);
    localStorage.setItem(browserActiveProjectKey, found.id);
    Object.assign(browserProject, structuredClone(found));
    return structuredClone(browserProject);
  },
  getStampVault: async () => readBrowserStampVault().stamps,
  importVaultStamp: async () => {
    const [file] = await pickFiles(".jpg,.jpeg,.png,.bmp,.tif,.tiff", false);
    if (!file) return undefined;
    const assetId = uuid();
    const dataUrl = await readFileAsDataUrl(file);
    const asset: BrowserAsset = {
      id: assetId,
      file,
      dataUrl,
      kind: "image",
      mimeType: file.type || "image/png",
      originalName: file.name
    };
    browserAssets.set(assetId, asset);
    const vault = readBrowserStampVault();
    vault.assets.push({ id: assetId, dataUrl, mimeType: asset.mimeType, originalName: file.name });
    const stamp: StampTemplate = {
      id: uuid(),
      assetId,
      fileName: file.name,
      placeholders: []
    };
    vault.stamps.push(stamp);
    writeBrowserStampVault(vault);
    return { stamp, dataUrl };
  },
  updateVaultStamp: async (stamp: StampTemplate) => {
    const vault = readBrowserStampVault();
    const index = vault.stamps.findIndex((item) => item.id === stamp.id);
    if (index >= 0) vault.stamps[index] = { ...stamp, placeholders: stamp.placeholders ?? [] };
    else vault.stamps.push({ ...stamp, placeholders: stamp.placeholders ?? [] });
    writeBrowserStampVault(vault);
    return vault.stamps;
  },
  deleteVaultStamp: async (stampId: string) => {
    const vault = readBrowserStampVault();
    const deleted = vault.stamps.find((stamp) => stamp.id === stampId);
    vault.stamps = vault.stamps.filter((stamp) => stamp.id !== stampId);
    if (deleted && !vault.stamps.some((stamp) => stamp.assetId === deleted.assetId)) {
      vault.assets = vault.assets.filter((asset) => asset.id !== deleted.assetId);
      browserAssets.delete(deleted.assetId);
    }
    writeBrowserStampVault(vault);
    return vault.stamps;
  },
  deleteProject: async (projectId: string) => {
    writeBrowserProjects(readBrowserProjects().filter((project) => project.id !== projectId));
    if (localStorage.getItem(browserActiveProjectKey) === projectId) {
      localStorage.removeItem(browserActiveProjectKey);
    }
    return listBrowserProjectSummaries();
  },
  importFiles: async (): Promise<ImportResult | undefined> => {
    const files = await pickFiles(".pdf,.jpg,.jpeg,.png,.bmp,.tif,.tiff", true);
    if (files.length === 0) return undefined;
    for (const file of files) {
      await importBrowserFile(file);
    }
    browserProject.selectedPageId ??= browserProject.pages[0]?.id;
    const saved = saveBrowserProject(browserProject);
    return { project: saved, importedCount: files.length };
  },
  importStampImage: async () => {
    const imported = await browserApi.importVaultStamp();
    return imported
      ? { assetId: imported.stamp.assetId, dataUrl: imported.dataUrl, fileName: imported.stamp.fileName }
      : undefined;
  },
  getPagePreview: async (pageId: string): Promise<PagePreview> => {
    const page = browserProject.pages.find((item) => item.id === pageId);
    if (!page) throw new Error("העמוד לא נמצא.");
    const asset = browserAssets.get(page.assetId);
    if (!asset) throw new Error("הקובץ לא נמצא.");
    return {
      kind: page.sourceKind,
      mimeType: asset.mimeType,
      dataUrl: asset.dataUrl,
      pageIndex: page.pageIndex
    };
  },
  getAssetDataUrl: async (assetId: string) => browserAssets.get(assetId)?.dataUrl ?? readBrowserStampVault().assets.find((asset) => asset.id === assetId)?.dataUrl ?? "",
  updateProject: async (project) => {
    return saveBrowserProject(project);
  },
  exportPdf: async () => exportBrowserPdf(browserProject)
};

export const api: AppApi =
  window.invoiceApi ?? browserApi;
