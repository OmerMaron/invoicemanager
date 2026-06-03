import type { ProjectDocument, ProjectPage, ProjectState, StampPlacement } from "../preload/types.js";
import { v4 as uuid } from "uuid";

export type AssetRecord = {
  id: string;
  originalName: string;
  path: string;
  mimeType: string;
  kind: "pdf" | "image";
};

export type StoredProject = ProjectState & {
  assets: AssetRecord[];
};

export type MutableProject = StoredProject & {
  pages: ProjectPage[];
  documents: ProjectDocument[];
};

export function publicProject(project: StoredProject): ProjectState {
  const { assets: _assets, ...publicState } = project;
  return publicState;
}

export function normalizeStamp(stamp?: StampPlacement): StampPlacement | undefined {
  if (!stamp) return undefined;
  return {
    id: stamp.id || uuid(),
    imageAssetId: stamp.imageAssetId,
    x: Math.max(0, Math.min(1, stamp.x)),
    y: Math.max(0, Math.min(1, stamp.y)),
    width: Math.max(0.02, Math.min(1, stamp.width)),
    height: Math.max(0.02, Math.min(1, stamp.height)),
    textValues: stamp.textValues ?? {}
  };
}
