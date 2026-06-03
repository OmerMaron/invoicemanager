import { CSS } from "@dnd-kit/utilities";
import { useSortable } from "@dnd-kit/sortable";
import { GripVertical, Trash2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { PagePreview, ProjectPage } from "../../../preload/types";
import { api } from "../lib/api";
import { renderPdfPage } from "../lib/pdfPreview";
import { pageLabel } from "../lib/projectOps";

type Props = {
  pages: ProjectPage[];
  selectedPageId?: string;
  onSelect: (pageId: string) => void;
  onDelete: (pageId: string) => void;
};

function PageThumbnail({ page }: { page: ProjectPage }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [preview, setPreview] = useState<PagePreview>();

  useEffect(() => {
    let active = true;
    api.getPagePreview(page.id)
      .then((result) => {
        if (active) setPreview(result);
      })
      .catch(console.error);
    return () => {
      active = false;
    };
  }, [page.id]);

  useEffect(() => {
    if (!preview || preview.kind !== "pdf" || !canvasRef.current) return;
    renderPdfPage(preview.dataUrl, preview.pageIndex, canvasRef.current, 54, page.rotation).catch(console.error);
  }, [preview, page.rotation]);

  if (preview?.kind === "image") {
    return <img className={`thumb-image rotation-${page.rotation}`} src={preview.dataUrl} alt="" />;
  }

  if (preview?.kind === "pdf") {
    return <canvas ref={canvasRef} className="thumb-canvas" />;
  }

  return <span>{page.pageIndex + 1}</span>;
}

function SortablePage({ page, selectedPageId, onSelect, onDelete }: Props & { page: ProjectPage }) {
  const sortable = useSortable({ id: page.id });
  const style = {
    transform: CSS.Transform.toString(sortable.transform),
    transition: sortable.transition
  };

  return (
    <div
      ref={sortable.setNodeRef}
      style={style}
      className={`page-item ${selectedPageId === page.id ? "selected" : ""}`}
      onClick={() => onSelect(page.id)}
    >
      <button className="icon-button drag" title="גרירה לסידור" {...sortable.attributes} {...sortable.listeners}>
        <GripVertical size={18} />
      </button>
      <div className="page-mini">
        <PageThumbnail page={page} />
        {page.rotation ? <em>{page.rotation}°</em> : null}
      </div>
      <div className="page-meta">
        <strong>{pageLabel(page)}</strong>
        <small>{(page.stamps?.length ?? (page.stamp ? 1 : 0)) > 0 ? `${page.stamps?.length ?? 1} חותמות` : "ללא חותמת"}</small>
      </div>
      <button className="icon-button danger" title="מחיקת עמוד" onClick={(event) => { event.stopPropagation(); onDelete(page.id); }}>
        <Trash2 size={17} />
      </button>
    </div>
  );
}

export default function PageList(props: Props) {
  return (
    <div className="page-list">
      {props.pages.map((page) => (
        <SortablePage key={page.id} page={page} {...props} />
      ))}
    </div>
  );
}
