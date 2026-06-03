import { useEffect, useMemo, useState } from "react";
import { closestCenter, DndContext, type DragEndEvent } from "@dnd-kit/core";
import { SortableContext, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { Copy, FileDown, FilePlus2, FolderOpen, Images, Plus, RotateCw, Save, Stamp, Trash2, Undo2 } from "lucide-react";
import { v4 as uuid } from "uuid";
import type { ProjectState, ProjectSummary, StampPlacement, StampTemplate, StampTextPlaceholder } from "../../preload/types";
import PageCanvas from "./components/PageCanvas";
import PageList from "./components/PageList";
import StampVault from "./components/StampVault";
import { api } from "./lib/api";
import { applyStamp, deletePage, pageLabel, pageStamps, removeStamp, reorderPages, rotatePage, updateStamp } from "./lib/projectOps";

type CopyAllMode = "merge" | "empty" | "override";

export default function App() {
  const [project, setProject] = useState<ProjectState>();
  const [projects, setProjects] = useState<ProjectSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [newProjectName, setNewProjectName] = useState("פרויקט חשבוניות");
  const [vaultStamps, setVaultStamps] = useState<StampTemplate[]>([]);
  const [stampUrls, setStampUrls] = useState<Record<string, string>>({});
  const [selectedStampId, setSelectedStampId] = useState<string>();
  const [stampVaultOpen, setStampVaultOpen] = useState(false);
  const [stampCopyOpen, setStampCopyOpen] = useState(false);
  const [copyAllConfirmOpen, setCopyAllConfirmOpen] = useState(false);
  const [status, setStatus] = useState(window.invoiceApi ? "מוכן" : "מוכן בדפדפן - ניתן לבחור קבצים ולייצא PDF");
  const selectedPage = useMemo(
    () => project?.pages.find((page) => page.id === project.selectedPageId) ?? project?.pages[0],
    [project]
  );
  const selectedStamp = useMemo(
    () => vaultStamps.find((stamp) => stamp.id === selectedStampId) ?? vaultStamps[0],
    [vaultStamps, selectedStampId]
  );
  const selectedPageStamps = selectedPage ? pageStamps(selectedPage) : [];
  const selectedPageStamp = selectedStamp
    ? selectedPageStamps.find((stamp) => stamp.imageAssetId === selectedStamp.assetId)
    : selectedPageStamps[0];

  useEffect(() => {
    Promise.all([refreshProjects(), refreshStampVault()]).finally(() => setLoading(false));
  }, []);

  async function refreshProjects() {
    setProjects(await api.listProjects());
  }

  async function refreshStampVault() {
    const stamps = await api.getStampVault();
    setVaultStamps(stamps);
    setSelectedStampId((current) => current ?? stamps[0]?.id);
    stamps.forEach((stamp) => loadStampUrl(stamp.assetId));
    return stamps;
  }

  function loadProjectAssets(loaded: ProjectState) {
    const normalized = { ...loaded, stamps: loaded.stamps ?? [] };
    setProject(normalized);
    void refreshStampVault();
  }

  async function createProject() {
    const created = await api.createProject(newProjectName.trim() || "פרויקט חשבוניות");
    loadProjectAssets(created);
    await refreshProjects();
  }

  async function openProject(projectId: string) {
    const opened = await api.openProject(projectId);
    if (!opened) return;
    loadProjectAssets(opened);
    await refreshProjects();
  }

  async function deleteProject(projectId: string) {
    setProjects(await api.deleteProject(projectId));
  }

  async function returnToProjects() {
    setProject(undefined);
    await refreshProjects();
  }

  function loadStampUrl(assetId: string) {
    api.getAssetDataUrl(assetId)
      .then((dataUrl) => setStampUrls((current) => ({ ...current, [assetId]: dataUrl })))
      .catch(console.error);
  }

  async function persist(next: ProjectState, message = "נשמר אוטומטית") {
    setProject(next);
    const saved = await api.updateProject(next);
    const normalized = { ...saved, stamps: saved.stamps ?? [] };
    setProject(normalized);
    setStatus(message);
    void refreshProjects();
  }

  async function importFiles() {
    setStatus("מייבא קבצים...");
    const result = await api.importFiles();
    if (result) {
      setProject(result.project);
      setStatus(`יובאו ${result.importedCount} קבצים`);
    } else {
      setStatus("הייבוא בוטל");
    }
  }

  async function uploadStamp() {
    const result = await api.importVaultStamp();
    if (!result) return;
    setStampUrls((current) => ({ ...current, [result.stamp.assetId]: result.dataUrl }));
    setVaultStamps((current) => [...current, result.stamp]);
    setSelectedStampId(result.stamp.id);
    setStatus("החותמת נשמרה בכספת");
  }

  async function applySelectedStamp() {
    if (!project || !selectedPage || !selectedStamp) return;
    await placeStampOnPage(selectedStamp.assetId);
  }

  async function placeStampOnPage(assetId: string, position?: { x: number; y: number }) {
    if (!project || !selectedPage) return;
    const template = vaultStamps.find((stamp) => stamp.assetId === assetId);
    if (!template) return;
    const last = project.lastStamp;
    const width = last?.width ?? 0.22;
    const height = last?.height ?? 0.12;
    const stamp: StampPlacement = {
      id: uuid(),
      imageAssetId: assetId,
      x: position?.x ?? last?.x ?? 0.62,
      y: position?.y ?? last?.y ?? 0.66,
      width,
      height,
      textValues: Object.fromEntries(
        template.placeholders
          .filter((placeholder) => (placeholder.mode ?? "static") === "perStamp")
          .map((placeholder) => [placeholder.id, placeholder.text || placeholder.label])
      )
    };
    await persist(applyStamp(project, selectedPage.id, stamp), "החותמת נוספה");
  }

  async function onStampChange(stampId: string, stamp: StampPlacement) {
    if (!project || !selectedPage) return;
    await persist(updateStamp(project, selectedPage.id, stampId, stamp));
  }

  async function copyFromPrevious() {
    if (!project || !selectedPage) return;
    const index = project.pages.findIndex((page) => page.id === selectedPage.id);
    const previous = project.pages[index - 1];
    if (!previous) {
      setStatus("אין עמוד קודם");
      setStampCopyOpen(false);
      return;
    }
    const previousStamps = pageStamps(previous);
    if (previousStamps.length === 0) {
      setStatus("אין חותמת בעמוד הקודם");
      return;
    }
    previousStamps.forEach((stamp) => {
      if (!stampUrls[stamp.imageAssetId]) loadStampUrl(stamp.imageAssetId);
    });
    const next = previousStamps.reduce(
      (current, stamp) => applyStamp(current, selectedPage.id, { ...stamp, id: uuid() }),
      project
    );
    await persist(next, "הועתקו חותמות מהעמוד הקודם");
    setStampCopyOpen(false);
  }

  async function copyToNextPage() {
    if (!project || !selectedPage || selectedPageStamps.length === 0) return;
    const index = project.pages.findIndex((page) => page.id === selectedPage.id);
    const nextPage = project.pages[index + 1];
    if (!nextPage) {
      setStatus("אין עמוד הבא");
      setStampCopyOpen(false);
      return;
    }
    const next = selectedPageStamps.reduce(
      (current, stamp) => applyStamp(current, nextPage.id, { ...stamp, id: uuid() }),
      project
    );
    await persist(next, "החותמות נוספו לעמוד הבא");
    setStampCopyOpen(false);
  }

  async function addPlaceholder() {
    if (!selectedStamp) return;
    const updated = {
      ...selectedStamp,
      placeholders: [
        ...selectedStamp.placeholders,
        {
          id: uuid(),
          label: "שדה",
          text: "",
          mode: "static" as const,
          x: 0.18,
          y: 0.38,
          width: 0.64,
          height: 0.24,
          fontSize: 11,
          color: "#17202a"
        }
      ]
    };
    setVaultStamps(await api.updateVaultStamp(updated));
    setStatus("נוסף שדה טקסט לחותמת");
  }

  async function updatePlaceholder(stampId: string, placeholderId: string, patch: Partial<StampTextPlaceholder>) {
    const stamp = vaultStamps.find((item) => item.id === stampId);
    if (!stamp) return;
    const normalizedPatch =
      patch.mode === "perStamp"
        ? { ...patch, text: patch.text ?? "טקסט לעריכה" }
        : patch;
    const updated = {
      ...stamp,
      placeholders: stamp.placeholders.map((placeholder) =>
        placeholder.id === placeholderId ? { ...placeholder, ...normalizedPatch } : placeholder
      )
    };
    setVaultStamps(await api.updateVaultStamp(updated));
  }

  async function updateStampTitle(stampId: string, fileName: string) {
    const stamp = vaultStamps.find((item) => item.id === stampId);
    if (!stamp) return;
    setVaultStamps(await api.updateVaultStamp({ ...stamp, fileName }));
  }

  async function deletePlaceholder(stampId: string, placeholderId: string) {
    const stamp = vaultStamps.find((item) => item.id === stampId);
    if (!stamp) return;
    setVaultStamps(await api.updateVaultStamp({
      ...stamp,
      placeholders: stamp.placeholders.filter((placeholder) => placeholder.id !== placeholderId)
    }));
    if (project) {
      const next: ProjectState = {
        ...project,
        pages: project.pages.map((page) =>
          pageStamps(page).some((stamp) => stamp.textValues)
            ? {
                ...page,
                stamps: pageStamps(page).map((stamp) => ({
                  ...stamp,
                  textValues: Object.fromEntries(Object.entries(stamp.textValues ?? {}).filter(([id]) => id !== placeholderId))
                }))
              }
            : page
        )
      };
      await persist(next, "שדה הטקסט נמחק");
    }
  }

  async function deleteStamp(stampId: string) {
    const stamp = vaultStamps.find((item) => item.id === stampId);
    const updatedVault = await api.deleteVaultStamp(stampId);
    setVaultStamps(updatedVault);
    setSelectedStampId(updatedVault[0]?.id);
    if (!project) {
      setStatus("החותמת נמחקה");
      return;
    }
    const next: ProjectState = {
      ...project,
      pages: stamp
        ? project.pages.map((page) =>
            {
              const stamps = pageStamps(page).filter((item) => item.imageAssetId !== stamp.assetId);
              return { ...page, stamps, stamp: stamps[0] };
            }
          )
        : project.pages,
      lastStamp: project.lastStamp?.imageAssetId === stamp?.assetId ? undefined : project.lastStamp
    };
    await persist(next, "החותמת נמחקה");
  }

  async function updateSelectedPageStampText(stampId: string, placeholderId: string, text: string) {
    if (!project || !selectedPage) return;
    const next: ProjectState = {
      ...project,
      pages: project.pages.map((page) =>
        page.id === selectedPage.id
          ? {
              ...page,
              stamps: pageStamps(page).map((stamp) =>
                stamp.id === stampId
                  ? { ...stamp, textValues: { ...(stamp.textValues ?? {}), [placeholderId]: text } }
                  : stamp
              )
            }
          : page
      )
    };
    await persist(next);
  }

  async function applyToAll(mode: CopyAllMode) {
    if (!project || selectedPageStamps.length === 0) return;
    const pages = project.pages.map((page) => {
      const copied = selectedPageStamps.map((stamp) => ({ ...stamp, id: uuid() }));
      const current = pageStamps(page);
      if (mode === "empty" && current.length > 0) return page;
      if (mode === "merge" && page.id === selectedPage?.id) return page;
      const stamps = mode === "merge" ? [...current, ...copied] : copied;
      return { ...page, stamps, stamp: stamps[0] };
    });
    await persist({ ...project, pages, lastStamp: selectedPageStamps[0] }, "החותמות הוחלו על כל העמודים");
    setCopyAllConfirmOpen(false);
    setStampCopyOpen(false);
  }

  async function updateSelectedPageName(name: string) {
    if (!project || !selectedPage) return;
    await persist({
      ...project,
      pages: project.pages.map((page) => (page.id === selectedPage.id ? { ...page, name } : page))
    }, "שם העמוד עודכן");
  }

  async function exportPdf() {
    setStatus("מייצא PDF...");
    const result = await api.exportPdf();
    setStatus(result ? `הקובץ נשמר: ${result.filePath}` : "הייצוא בוטל");
  }

  function onDragEnd(event: DragEndEvent) {
    if (!project || !event.over || event.active.id === event.over.id) return;
    void persist(reorderPages(project, String(event.active.id), String(event.over.id)), "סדר העמודים עודכן");
  }

  if (!project) {
    return (
      <main className="start-screen">
        <section className="start-panel">
          <div className="start-copy">
            <h1>סידור חשבוניות</h1>
            <p>בחרו פרויקט קיים או התחילו פרויקט חדש</p>
          </div>
          <div className="new-project-box">
            <input
              value={newProjectName}
              aria-label="שם פרויקט חדש"
              onChange={(event) => setNewProjectName(event.target.value)}
              placeholder="שם פרויקט"
            />
            <button className="primary" onClick={createProject}>
              <Plus size={18} />
              פרויקט חדש
            </button>
          </div>
          <div className="project-list-start">
            <div className="panel-title">
              <span>פרויקטים</span>
              <small>{loading ? "טוען..." : projects.length}</small>
            </div>
            {projects.length === 0 && !loading ? (
              <div className="vault-empty">אין עדיין פרויקטים שמורים</div>
            ) : (
              projects.map((item) => (
                <div className="project-card" key={item.id}>
                  <button onClick={() => void openProject(item.id)}>
                    <FolderOpen size={18} />
                    <span>{item.name}</span>
                  </button>
                  <small>{item.pageCount} עמודים · {new Date(item.updatedAt).toLocaleString("he-IL")}</small>
                  <button className="icon-button danger" title="מחיקת פרויקט" onClick={() => void deleteProject(item.id)}>
                    <Trash2 size={16} />
                  </button>
                </div>
              ))
            )}
          </div>
        </section>
      </main>
    );
  }

  return (
    <main className="app-shell">
      <header className="topbar">
        <div className="project-title-row">
          <h1>סידור חשבוניות</h1>
          <input
            className="project-name-input"
            value={project.name}
            aria-label="שם פרויקט"
            onChange={(event) => void persist({ ...project, name: event.target.value }, "שם הפרויקט עודכן")}
          />
          <button onClick={() => void returnToProjects()}>
            <FolderOpen size={18} />
            פרויקטים
          </button>
        </div>
        <div className="toolbar">
          <button onClick={importFiles}>
            <FilePlus2 size={18} />
            הוספת קבצים
          </button>
          <button onClick={() => selectedPage && void persist(rotatePage(project, selectedPage.id), "תצוגת העמוד סובבה")} disabled={!selectedPage}>
            <RotateCw size={18} />
            סובב עמוד
          </button>
          <div className="stamp-menu-wrap">
            <button onClick={() => setStampVaultOpen((open) => !open)}>
              <Stamp size={18} />
              חותמת
            </button>
            {stampVaultOpen ? (
              <div className="stamp-popover">
                <StampVault
                  stamps={vaultStamps}
                  stampUrls={stampUrls}
                  selectedStampId={selectedStamp?.id}
                  onUpload={uploadStamp}
                  onSelect={setSelectedStampId}
                  onApply={() => {
                    void applySelectedStamp();
                    setStampVaultOpen(false);
                  }}
                  onAddPlaceholder={addPlaceholder}
                  onUpdateStampTitle={(stampId, fileName) => void updateStampTitle(stampId, fileName)}
                  onUpdatePlaceholder={(stampId, placeholderId, patch) => void updatePlaceholder(stampId, placeholderId, patch)}
                  onDeletePlaceholder={(stampId, placeholderId) => void deletePlaceholder(stampId, placeholderId)}
                  onDeleteStamp={(stampId) => void deleteStamp(stampId)}
                  pageStamp={selectedPageStamp}
                  onUpdatePageStampText={(placeholderId, text) =>
                    selectedPageStamp && void updateSelectedPageStampText(selectedPageStamp.id, placeholderId, text)
                  }
                />
              </div>
            ) : null}
          </div>
          <div className="stamp-menu-wrap">
            <button onClick={() => setStampCopyOpen((open) => !open)} disabled={!selectedPage}>
              <Copy size={18} />
              העתקת חותמות
            </button>
            {stampCopyOpen ? (
              <div className="copy-popover">
                <button onClick={() => void copyFromPrevious()} disabled={!selectedPage}>
                  <Copy size={17} />
                  העתק מהעמוד הקודם
                </button>
                <button onClick={() => void copyToNextPage()} disabled={selectedPageStamps.length === 0}>
                  <Copy size={17} />
                  הוסף לעמוד הבא
                </button>
                <button onClick={() => setCopyAllConfirmOpen(true)} disabled={selectedPageStamps.length === 0}>
                  <Images size={17} />
                  החל על כל העמודים
                </button>
              </div>
            ) : null}
          </div>
          <button onClick={exportPdf} disabled={project.pages.length === 0} className="primary">
            <FileDown size={18} />
            ייצוא PDF
          </button>
        </div>
      </header>

      <section className="workspace">
        <aside className="sidebar">
          <div className="panel-title">
            <span>עמודים</span>
            <small>{project.pages.length}</small>
          </div>
          <DndContext collisionDetection={closestCenter} onDragEnd={onDragEnd}>
            <SortableContext items={project.pages.map((page) => page.id)} strategy={verticalListSortingStrategy}>
              <PageList
                pages={project.pages}
                selectedPageId={selectedPage?.id}
                onSelect={(pageId) => void persist({ ...project, selectedPageId: pageId }, "נבחר עמוד")}
                onDelete={(pageId) => void persist(deletePage(project, pageId), "העמוד נמחק")}
              />
            </SortableContext>
          </DndContext>
        </aside>

        <section className="main-preview">
          <div className="preview-header">
            <div>
              {selectedPage ? (
                <input
                  className="page-name-input"
                  value={selectedPage.name ?? pageLabel(selectedPage)}
                  aria-label="שם עמוד"
                  onChange={(event) => void updateSelectedPageName(event.target.value)}
                />
              ) : (
                <strong>אין עמוד נבחר</strong>
              )}
              <span>
                {selectedPage
                  ? `עמוד ${project.pages.findIndex((page) => page.id === selectedPage.id) + 1} · סיבוב ${selectedPage.rotation}°`
                  : ""}
              </span>
            </div>
            <button
              className="ghost"
              disabled={selectedPageStamps.length === 0}
              onClick={() => selectedPage && void persist(removeStamp(project, selectedPage.id), "החותמות הוסרו")}
            >
              <Undo2 size={17} />
              הסרת חותמת
            </button>
          </div>
          <PageCanvas
            page={selectedPage}
            pageNumber={selectedPage ? project.pages.findIndex((page) => page.id === selectedPage.id) : 0}
            totalPages={project.pages.length}
            stampUrls={stampUrls}
            stampTemplates={vaultStamps}
            onStampChange={onStampChange}
            onStampRemove={(stampId) => selectedPage && void persist(removeStamp(project, selectedPage.id, stampId), "החותמת הוסרה")}
            onPlaceStamp={(assetId, position) => void placeStampOnPage(assetId, position)}
            onStampTextChange={(stampId, placeholderId, text) => void updateSelectedPageStampText(stampId, placeholderId, text)}
          />
        </section>
      </section>

      <footer className="statusbar">
        <Save size={16} />
        {status}
      </footer>
      {copyAllConfirmOpen ? (
        <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label="אישור החלת חותמות על כל העמודים">
          <div className="confirm-modal">
            <strong>להחיל את החותמות על כל העמודים?</strong>
            <p>הפעולה יכולה לשנות מיקומי חותמות קיימים. בחרו איך להמשיך.</p>
            <div className="confirm-actions">
              <button onClick={() => void applyToAll("merge")}>
                להוסיף יחד עם הקיימות
              </button>
              <button onClick={() => void applyToAll("empty")}>
                רק בעמודים בלי חותמות
              </button>
              <button className="danger-button" onClick={() => void applyToAll("override")}>
                להחליף מיקומים קיימים
              </button>
              <button className="ghost" onClick={() => setCopyAllConfirmOpen(false)}>
                ביטול
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </main>
  );
}
