import { useEffect, useMemo, useRef, useState } from "react";
import { X } from "lucide-react";
import type { PagePreview, ProjectPage, StampPlacement, StampTemplate, StampTextPlaceholder } from "../../../preload/types";
import { api } from "../lib/api";
import { renderPdfPage } from "../lib/pdfPreview";
import { pageStamps } from "../lib/projectOps";

type Props = {
  page?: ProjectPage;
  pageNumber?: number;
  totalPages?: number;
  stampUrls: Record<string, string>;
  stampTemplates: StampTemplate[];
  onStampChange: (stampId: string, stamp: StampPlacement) => void;
  onStampRemove: (stampId: string) => void;
  onPlaceStamp: (assetId: string, position?: { x: number; y: number }) => void;
  onStampTextChange: (stampId: string, placeholderId: string, text: string) => void;
};

type ResizeHandle = "nw" | "ne" | "sw" | "se";
type DragMode = { stampId: string; mode: "move" } | { stampId: string; mode: "resize"; handle: ResizeHandle };

function resolvePlaceholderText(
  placeholder: StampTextPlaceholder,
  page: ProjectPage,
  stamp: StampPlacement,
  pageNumber: number,
  totalPages: number
) {
  const now = new Date();
  const mode = placeholder.mode ?? "static";
  if (mode === "perStamp") return stamp.textValues?.[placeholder.id] ?? placeholder.text;
  if (mode === "date") return new Intl.DateTimeFormat("he-IL").format(now);
  if (mode === "time") return new Intl.DateTimeFormat("he-IL", { hour: "2-digit", minute: "2-digit" }).format(now);
  if (mode === "dateTime") return new Intl.DateTimeFormat("he-IL", { dateStyle: "short", timeStyle: "short" }).format(now);
  if (mode === "fileName") return page.fileName;
  if (mode === "pageNumber") return `${pageNumber + 1}/${totalPages}`;
  return placeholder.text;
}

export default function PageCanvas({
  page,
  pageNumber = 0,
  totalPages = 1,
  stampUrls,
  stampTemplates,
  onStampChange,
  onStampRemove,
  onPlaceStamp,
  onStampTextChange
}: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const imageRef = useRef<HTMLImageElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const [preview, setPreview] = useState<PagePreview>();
  const [imageLoaded, setImageLoaded] = useState(false);
  const [dragMode, setDragMode] = useState<DragMode>();
  const [stampAspects, setStampAspects] = useState<Record<string, number>>({});

  useEffect(() => {
    setPreview(undefined);
    setImageLoaded(false);
    if (!page) return;
    api.getPagePreview(page.id).then(setPreview).catch(console.error);
  }, [page?.id]);

  useEffect(() => {
    const canvas = canvasRef.current;
    const stage = stageRef.current;
    if (!canvas || !stage || !preview || preview.kind !== "pdf") return;
    renderPdfPage(preview.dataUrl, preview.pageIndex, canvas, Math.min(900, stage.clientWidth - 32), page?.rotation ?? 0).catch(console.error);
  }, [preview, page?.rotation]);

  const stageStyle = useMemo(() => {
    if (!page) return undefined;
    const rotated = page.rotation === 90 || page.rotation === 270;
    return { aspectRatio: rotated ? `${page.height} / ${page.width}` : `${page.width} / ${page.height}` };
  }, [page]);

  function updateStamp(clientX: number, clientY: number, mode: DragMode) {
    if (!stageRef.current || !page) return;
    const stamp = pageStamps(page).find((item) => item.id === mode.stampId);
    if (!stamp) return;
    const rect = stageRef.current.getBoundingClientRect();
    const x = (clientX - rect.left) / rect.width;
    const y = (clientY - rect.top) / rect.height;
    if (mode.mode === "resize") {
      const stageAspect = rect.width / rect.height;
      const imageAspect = stampAspects[stamp.id] ?? ((stamp.width * stageAspect) / Math.max(0.001, stamp.height));
      const east = mode.handle.endsWith("e");
      const south = mode.handle.startsWith("s");
      const anchorX = east ? stamp.x : stamp.x + stamp.width;
      const anchorY = south ? stamp.y : stamp.y + stamp.height;
      const pointerX = Math.max(0, Math.min(1, x));
      const pointerY = Math.max(0, Math.min(1, y));
      const widthFromX = Math.abs(pointerX - anchorX);
      const heightFromY = Math.abs(pointerY - anchorY);
      const widthFromY = heightFromY * imageAspect / stageAspect;
      const maxWidth = east ? 1 - anchorX : anchorX;
      const maxHeight = south ? 1 - anchorY : anchorY;
      let nextWidth = Math.max(0.04, Math.min(maxWidth, Math.max(widthFromX, widthFromY)));
      let nextHeight = nextWidth * stageAspect / imageAspect;
      if (nextHeight > maxHeight) {
        nextHeight = Math.max(0.04, maxHeight);
        nextWidth = nextHeight * imageAspect / stageAspect;
      }
      onStampChange(stamp.id, {
        ...stamp,
        x: east ? anchorX : anchorX - nextWidth,
        y: south ? anchorY : anchorY - nextHeight,
        width: nextWidth,
        height: nextHeight
      });
      return;
    }
    onStampChange(stamp.id, {
      ...stamp,
      x: Math.max(0, Math.min(1 - stamp.width, x - stamp.width / 2)),
      y: Math.max(0, Math.min(1 - stamp.height, y - stamp.height / 2))
    });
  }

  useEffect(() => {
    function onMove(event: PointerEvent) {
      if (!dragMode) return;
      updateStamp(event.clientX, event.clientY, dragMode);
    }
    function onUp() {
      setDragMode(undefined);
    }
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    return () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
    };
  }, [dragMode, page?.stamps, page?.stamp, stampAspects]);

  if (!page) {
    return <div className="empty-state">בחרו קובצי PDF או תמונות כדי להתחיל</div>;
  }

  return (
    <div className="preview-wrap">
      <div
        className="page-stage"
        ref={stageRef}
        style={stageStyle}
        onDragOver={(event) => {
          if (event.dataTransfer.types.includes("application/x-stamp-asset-id")) {
            event.preventDefault();
            event.dataTransfer.dropEffect = "copy";
          }
        }}
        onDrop={(event) => {
          const assetId = event.dataTransfer.getData("application/x-stamp-asset-id");
          if (!assetId || !stageRef.current) return;
          event.preventDefault();
          const rect = stageRef.current.getBoundingClientRect();
          const x = Math.max(0, Math.min(0.95, (event.clientX - rect.left) / rect.width - 0.11));
          const y = Math.max(0, Math.min(0.95, (event.clientY - rect.top) / rect.height - 0.06));
          onPlaceStamp(assetId, { x, y });
        }}
      >
        {preview?.kind === "pdf" ? <canvas ref={canvasRef} className="page-render" /> : null}
        {preview?.kind === "image" ? (
          <img
            ref={imageRef}
            className={`page-render image-rotation rotation-${page.rotation}`}
            src={preview.dataUrl}
            alt=""
            onLoad={() => setImageLoaded(true)}
          />
        ) : null}
        {!preview || (preview.kind === "image" && !imageLoaded) ? <div className="loading">טוען תצוגה...</div> : null}
        {pageStamps(page).map((stamp) => {
          const stampDataUrl = stampUrls[stamp.imageAssetId];
          const stampTemplate = stampTemplates.find((template) => template.assetId === stamp.imageAssetId);
          if (!stampDataUrl) return null;
          return (
          <div
            key={stamp.id}
            className="stamp-box"
            onPointerDown={(event) => {
              const target = event.target as HTMLElement;
              if (target.closest("button, input, textarea, .stamp-resize, .stamp-placeholder-preview")) return;
              event.preventDefault();
              setDragMode({ stampId: stamp.id, mode: "move" });
            }}
            style={{
              left: `${stamp.x * 100}%`,
              top: `${stamp.y * 100}%`,
              width: `${stamp.width * 100}%`,
              height: `${stamp.height * 100}%`
            }}
          >
            <img
              src={stampDataUrl}
              alt="חותמת"
              draggable={false}
              onLoad={(event) => {
                const image = event.currentTarget;
                if (image.naturalWidth && image.naturalHeight) {
                  setStampAspects((current) => ({ ...current, [stamp.id]: image.naturalWidth / image.naturalHeight }));
                }
              }}
            />
            {stampTemplate?.placeholders.map((placeholder) => (
              <label
                key={placeholder.id}
                className="stamp-placeholder-preview"
                style={{
                  left: `${placeholder.x * 100}%`,
                  top: `${placeholder.y * 100}%`,
                  width: `${placeholder.width * 100}%`,
                  height: `${placeholder.height * 100}%`,
                  fontSize: `${Math.max(8, (placeholder.fontSize / 100) * stamp.height * (stageRef.current?.clientHeight ?? 700))}px`,
                  color: placeholder.color
                }}
              >
                {(placeholder.mode ?? "static") === "perStamp" ? (
                  <input
                    value={resolvePlaceholderText(placeholder, page, stamp, pageNumber, totalPages)}
                    aria-label={placeholder.label}
                    onChange={(event) => onStampTextChange(stamp.id, placeholder.id, event.target.value)}
                    onPointerDown={(event) => event.stopPropagation()}
                  />
                ) : (
                  resolvePlaceholderText(placeholder, page, stamp, pageNumber, totalPages) || placeholder.label
                )}
              </label>
            ))}
            <button className="stamp-remove" title="הסרת חותמת" onClick={() => onStampRemove(stamp.id)}>
              <X size={16} />
            </button>
            {(["nw", "ne", "sw", "se"] as ResizeHandle[]).map((handle) => (
              <button
                key={handle}
                className={`stamp-resize stamp-resize-${handle}`}
                title="שינוי גודל"
                onPointerDown={(event) => {
                  event.stopPropagation();
                  setDragMode({ stampId: stamp.id, mode: "resize", handle });
                }}
              />
            ))}
          </div>
          );
        })}
      </div>
    </div>
  );
}
