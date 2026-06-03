import { v4 as uuid } from "uuid";
import type { ProjectPage, ProjectState, StampPlacement } from "../../../preload/types";

export function pageLabel(page: ProjectPage) {
  if (page.name?.trim()) return page.name.trim();
  return page.sourceKind === "pdf" ? `${page.fileName} · עמוד ${page.pageIndex + 1}` : page.fileName;
}

export function reorderPages(project: ProjectState, activeId: string, overId: string): ProjectState {
  const from = project.pages.findIndex((page) => page.id === activeId);
  const to = project.pages.findIndex((page) => page.id === overId);
  if (from < 0 || to < 0 || from === to) return project;
  const pages = [...project.pages];
  const [moved] = pages.splice(from, 1);
  pages.splice(to, 0, moved);
  return { ...project, pages };
}

export function rotatePage(project: ProjectState, pageId: string): ProjectState {
  return {
    ...project,
    pages: project.pages.map((page) =>
      page.id === pageId
        ? { ...page, rotation: (((page.rotation + 90) % 360) as ProjectPage["rotation"]) }
        : page
    )
  };
}

export function deletePage(project: ProjectState, pageId: string): ProjectState {
  const pages = project.pages.filter((page) => page.id !== pageId);
  const documents = project.documents
    .map((doc) => ({ ...doc, pageIds: doc.pageIds.filter((id) => id !== pageId) }))
    .filter((doc) => doc.pageIds.length > 0);
  return {
    ...project,
    pages,
    documents,
    selectedPageId: project.selectedPageId === pageId ? pages[0]?.id : project.selectedPageId
  };
}

export function applyStamp(project: ProjectState, pageId: string, stamp: StampPlacement): ProjectState {
  const normalizedStamp = { ...stamp, id: stamp.id || uuid() };
  return {
    ...project,
    lastStamp: normalizedStamp,
    pages: project.pages.map((page) => {
      if (page.id !== pageId) return page;
      const stamps = [...pageStamps(page), normalizedStamp];
      return { ...page, stamps, stamp: stamps[0] };
    })
  };
}

export function updateStamp(project: ProjectState, pageId: string, stampId: string, stamp: StampPlacement): ProjectState {
  return {
    ...project,
    lastStamp: stamp,
    pages: project.pages.map((page) => {
      if (page.id !== pageId) return page;
      const stamps = pageStamps(page).map((item) => (item.id === stampId ? stamp : item));
      return { ...page, stamps, stamp: stamps[0] };
    })
  };
}

export function pageStamps(page: ProjectPage): StampPlacement[] {
  const stamps = page.stamps ?? (page.stamp ? [page.stamp] : []);
  return stamps.map((stamp) => ({ ...stamp, id: stamp.id || uuid() }));
}

export function removeStamp(project: ProjectState, pageId: string, stampId?: string): ProjectState {
  return {
    ...project,
    pages: project.pages.map((page) => {
      if (page.id !== pageId) return page;
      const stamps = stampId ? pageStamps(page).filter((stamp) => stamp.id !== stampId) : [];
      return { ...page, stamps, stamp: stamps[0] };
    })
  };
}
