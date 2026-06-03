import { Edit3, Plus, Stamp, Trash2, Type } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { StampPlacement, StampTemplate, StampTextMode, StampTextPlaceholder } from "../../../preload/types";

type Props = {
  stamps: StampTemplate[];
  stampUrls: Record<string, string>;
  selectedStampId?: string;
  onUpload: () => void;
  onSelect: (stampId: string) => void;
  onApply: () => void;
  onAddPlaceholder: () => void;
  onUpdateStampTitle: (stampId: string, fileName: string) => void;
  onUpdatePlaceholder: (stampId: string, placeholderId: string, patch: Partial<StampTextPlaceholder>) => void;
  onDeletePlaceholder: (stampId: string, placeholderId: string) => void;
  onDeleteStamp: (stampId: string) => void;
  pageStamp?: StampPlacement;
  onUpdatePageStampText: (placeholderId: string, text: string) => void;
};

const modeLabels: Record<StampTextMode, string> = {
  static: "קבוע",
  perStamp: "ניתן לעריכה בכל חותמת",
  date: "תאריך נוכחי",
  time: "שעה נוכחית",
  dateTime: "תאריך ושעה",
  fileName: "שם קובץ",
  pageNumber: "מספר עמוד"
};

type EditDrag = {
  placeholderId: string;
  mode: "move" | "resize";
};

function previewText(placeholder: StampTextPlaceholder) {
  const now = new Date();
  const mode = placeholder.mode ?? "static";
  if (mode === "date") return new Intl.DateTimeFormat("he-IL").format(now);
  if (mode === "time") return new Intl.DateTimeFormat("he-IL", { hour: "2-digit", minute: "2-digit" }).format(now);
  if (mode === "dateTime") return new Intl.DateTimeFormat("he-IL", { dateStyle: "short", timeStyle: "short" }).format(now);
  if (mode === "fileName") return "invoice.pdf";
  if (mode === "pageNumber") return "1/3";
  return placeholder.text || placeholder.label;
}

export default function StampVault({
  stamps,
  stampUrls,
  selectedStampId,
  onUpload,
  onSelect,
  onApply,
  onAddPlaceholder,
  onUpdateStampTitle,
  onUpdatePlaceholder,
  onDeletePlaceholder,
  onDeleteStamp,
  pageStamp,
  onUpdatePageStampText
}: Props) {
  const selectedStamp = stamps.find((stamp) => stamp.id === selectedStampId) ?? stamps[0];
  const selectedStampIsPlaced = Boolean(selectedStamp && pageStamp?.imageAssetId === selectedStamp.assetId);
  const previewRef = useRef<HTMLDivElement>(null);
  const [editOpen, setEditOpen] = useState(false);
  const [editDrag, setEditDrag] = useState<EditDrag>();

  function updateNumber(stampId: string, placeholderId: string, key: "x" | "y" | "width" | "height", value: string) {
    const parsed = Number(value);
    if (Number.isNaN(parsed)) return;
    onUpdatePlaceholder(stampId, placeholderId, { [key]: Math.max(0, Math.min(1, parsed / 100)) });
  }

  useEffect(() => {
    function onMove(event: PointerEvent) {
      if (!editDrag || !selectedStamp || !previewRef.current) return;
      const placeholder = selectedStamp.placeholders.find((item) => item.id === editDrag.placeholderId);
      if (!placeholder) return;
      const rect = previewRef.current.getBoundingClientRect();
      const x = Math.max(0, Math.min(1, (event.clientX - rect.left) / rect.width));
      const y = Math.max(0, Math.min(1, (event.clientY - rect.top) / rect.height));
      if (editDrag.mode === "resize") {
        onUpdatePlaceholder(selectedStamp.id, placeholder.id, {
          width: Math.max(0.05, Math.min(1 - placeholder.x, x - placeholder.x)),
          height: Math.max(0.05, Math.min(1 - placeholder.y, y - placeholder.y))
        });
        return;
      }
      onUpdatePlaceholder(selectedStamp.id, placeholder.id, {
        x: Math.max(0, Math.min(1 - placeholder.width, x - placeholder.width / 2)),
        y: Math.max(0, Math.min(1 - placeholder.height, y - placeholder.height / 2))
      });
    }
    function onUp() {
      setEditDrag(undefined);
    }
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    return () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
    };
  }, [editDrag, selectedStamp, onUpdatePlaceholder]);

  return (
    <section className="stamp-vault">
      <div className="panel-title compact">
        <span>כספת חותמות</span>
        <button className="icon-text-button" onClick={onUpload}>
          <Plus size={16} />
          העלאה
        </button>
      </div>

      {stamps.length === 0 ? (
        <div className="vault-empty">העלו חותמת או חתימה כדי להשתמש בה שוב</div>
      ) : (
        <>
          <div className="stamp-strip">
            {stamps.map((stamp) => (
              <button
                key={stamp.id}
                className={`stamp-tile ${selectedStamp?.id === stamp.id ? "selected" : ""}`}
                onClick={() => onSelect(stamp.id)}
                draggable
                onDragStart={(event) => {
                  event.dataTransfer.setData("application/x-stamp-asset-id", stamp.assetId);
                  event.dataTransfer.effectAllowed = "copy";
                }}
                title={stamp.fileName}
              >
                {stampUrls[stamp.assetId] ? <img src={stampUrls[stamp.assetId]} alt="" /> : <Stamp size={22} />}
              </button>
            ))}
          </div>

          <div className="vault-actions">
            <button onClick={onApply} disabled={!selectedStamp}>
              <Stamp size={16} />
              הוסף לעמוד
            </button>
            <button onClick={() => setEditOpen((open) => !open)} disabled={!selectedStamp}>
              <Edit3 size={16} />
              עריכה
            </button>
          </div>

          {selectedStamp ? (
            <div className="placeholder-list">
              <div className="selected-stamp-header">
                {editOpen ? (
                  <input
                    value={selectedStamp.fileName}
                    aria-label="שם חותמת"
                    onChange={(event) => onUpdateStampTitle(selectedStamp.id, event.target.value)}
                  />
                ) : (
                  <strong title={selectedStamp.fileName}>{selectedStamp.fileName}</strong>
                )}
                {editOpen ? (
                  <button className="icon-button danger" title="מחיקת חותמת" onClick={() => onDeleteStamp(selectedStamp.id)}>
                    <Trash2 size={16} />
                  </button>
                ) : null}
              </div>
              <div
                className={`stamp-template-preview ${editOpen ? "editing" : ""}`}
                ref={previewRef}
                draggable={!editOpen}
                onDragStart={(event) => {
                  if (!selectedStamp) return;
                  event.dataTransfer.setData("application/x-stamp-asset-id", selectedStamp.assetId);
                  event.dataTransfer.effectAllowed = "copy";
                }}
              >
                {stampUrls[selectedStamp.assetId] ? <img src={stampUrls[selectedStamp.assetId]} alt="" /> : null}
                {selectedStamp.placeholders.map((placeholder) => (
                  <span
                    key={placeholder.id}
                    className={editOpen ? "editable-text-box" : ""}
                    onPointerDown={(event) => {
                      if (!editOpen) return;
                      event.preventDefault();
                      setEditDrag({ placeholderId: placeholder.id, mode: "move" });
                    }}
                    style={{
                      left: `${placeholder.x * 100}%`,
                      top: `${placeholder.y * 100}%`,
                      width: `${placeholder.width * 100}%`,
                      height: `${placeholder.height * 100}%`,
                      fontSize: `${Math.max(8, (placeholder.fontSize / 100) * 74)}px`,
                      color: placeholder.color
                    }}
                  >
                    {previewText(placeholder)}
                    {editOpen ? (
                      <i
                        aria-hidden="true"
                        onPointerDown={(event) => {
                          event.stopPropagation();
                          event.preventDefault();
                          setEditDrag({ placeholderId: placeholder.id, mode: "resize" });
                        }}
                      />
                    ) : null}
                  </span>
                ))}
              </div>

              {editOpen ? (
                <>
                  <button className="add-text-field-button" onClick={onAddPlaceholder}>
                    <Type size={16} />
                    הוסף שדה טקסט
                  </button>
                  {selectedStamp.placeholders.length === 0 ? <small>אין שדות טקסט בחותמת הזו</small> : null}
                  {selectedStamp.placeholders.map((placeholder) => (
                  <div key={placeholder.id} className="placeholder-editor">
                    <div className="placeholder-editor-title">
                      <input
                        value={placeholder.label}
                        aria-label="שם שדה"
                        onChange={(event) =>
                          onUpdatePlaceholder(selectedStamp.id, placeholder.id, { label: event.target.value })
                        }
                      />
                      <button
                        className="icon-button danger"
                        title="מחיקת שדה טקסט"
                        onClick={() => onDeletePlaceholder(selectedStamp.id, placeholder.id)}
                      >
                        <Trash2 size={15} />
                      </button>
                    </div>

                    <select
                      value={placeholder.mode ?? "static"}
                      aria-label="סוג טקסט"
                      onChange={(event) =>
                        onUpdatePlaceholder(selectedStamp.id, placeholder.id, {
                          mode: event.target.value as StampTextMode
                        })
                      }
                    >
                      {Object.entries(modeLabels).map(([value, label]) => (
                        <option key={value} value={value}>
                          {label}
                        </option>
                      ))}
                    </select>

                    {(placeholder.mode ?? "static") === "static" ? (
                      <input
                        value={placeholder.text}
                        aria-label="טקסט קבוע"
                        placeholder="טקסט קבוע"
                        onChange={(event) =>
                          onUpdatePlaceholder(selectedStamp.id, placeholder.id, { text: event.target.value })
                        }
                      />
                    ) : null}

                    {(placeholder.mode ?? "static") === "perStamp" ? (
                      <>
                        <input
                          value={placeholder.text}
                          aria-label="ברירת מחדל"
                          placeholder="ברירת מחדל"
                          onChange={(event) =>
                            onUpdatePlaceholder(selectedStamp.id, placeholder.id, { text: event.target.value })
                          }
                        />
                        {selectedStampIsPlaced ? (
                          <input
                            value={pageStamp?.textValues?.[placeholder.id] ?? placeholder.text}
                            aria-label="טקסט לחותמת בעמוד הנוכחי"
                            placeholder="טקסט לעמוד הנוכחי"
                            onChange={(event) => onUpdatePageStampText(placeholder.id, event.target.value)}
                          />
                        ) : null}
                      </>
                    ) : null}

                    <div className="placement-grid">
                      <label>
                        X
                        <input
                          type="number"
                          min="0"
                          max="100"
                          value={Math.round(placeholder.x * 100)}
                          onChange={(event) => updateNumber(selectedStamp.id, placeholder.id, "x", event.target.value)}
                        />
                      </label>
                      <label>
                        Y
                        <input
                          type="number"
                          min="0"
                          max="100"
                          value={Math.round(placeholder.y * 100)}
                          onChange={(event) => updateNumber(selectedStamp.id, placeholder.id, "y", event.target.value)}
                        />
                      </label>
                      <label>
                        W
                        <input
                          type="number"
                          min="1"
                          max="100"
                          value={Math.round(placeholder.width * 100)}
                          onChange={(event) => updateNumber(selectedStamp.id, placeholder.id, "width", event.target.value)}
                        />
                      </label>
                      <label>
                        H
                        <input
                          type="number"
                          min="1"
                          max="100"
                          value={Math.round(placeholder.height * 100)}
                          onChange={(event) => updateNumber(selectedStamp.id, placeholder.id, "height", event.target.value)}
                        />
                      </label>
                      <label>
                        גודל
                        <input
                          type="number"
                          min="6"
                          max="48"
                          value={placeholder.fontSize}
                          onChange={(event) =>
                            onUpdatePlaceholder(selectedStamp.id, placeholder.id, {
                              fontSize: Math.max(6, Math.min(48, Number(event.target.value) || placeholder.fontSize))
                            })
                          }
                        />
                      </label>
                    </div>
                  </div>
                  ))}
                </>
              ) : null}
            </div>
          ) : null}
        </>
      )}
    </section>
  );
}
