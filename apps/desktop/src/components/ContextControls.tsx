import { useState } from "react";
import type { AnnotationStyle, ToolId } from "../domain/annotations";
import type { CaptureToolbarToolId } from "../domain/settings";
import { FillStyleControl } from "./FillStyleControl";
import { tooltipGlass } from "./glass";
import { LineStyleControl } from "./LineStyleControl";
import { SketchLevelControl } from "./SketchLevelControl";
import type { ToolbarToolDefinition } from "./toolbarCatalog";

const LINE_STYLE_TOOLS: readonly ToolId[] = ["rectangle", "smart", "ellipse", "line", "arrow", "curved-arrow"];

type ContextControlsProps = {
  activeTool: ToolId;
  style: AnnotationStyle;
  tools: readonly ToolbarToolDefinition[];
  palette: readonly string[];
  showStyleControls: boolean;
  /** "stack" wraps the controls to the parent's width, for the right-click menu. */
  layout?: "row" | "stack";
  onStyleChange: (style: AnnotationStyle) => void;
  onToolSelect: (tool: CaptureToolbarToolId) => void;
};

/** The toolbar card's second row: variants lead and styling controls follow. */
export function ContextControls({
  activeTool,
  style,
  tools,
  palette,
  showStyleControls,
  layout = "row",
  onStyleChange,
  onToolSelect,
}: ContextControlsProps): React.JSX.Element {
  const activeIndex = tools.findIndex((tool) => tool.annotationTool === activeTool);
  const [hoveredIndex, setHoveredIndex] = useState<number | null>(null);
  const indicatorIndex = hoveredIndex ?? activeIndex;

  return (
    <div className={layout === "row" ? "grid animate-[toolbar-row-in_150ms_ease-out]" : ""}>
    <div
      aria-label="Tool properties"
      className={layout === "row" ? "flex min-h-0 min-w-max items-center gap-3 px-3 py-2" : "flex flex-wrap items-center gap-x-3 gap-y-2.5 [&_label]:text-stone-200"}
      role="group"
    >
      {tools.length > 0 ? (
        <div className="relative flex gap-1" onPointerLeave={() => setHoveredIndex(null)}>
          {indicatorIndex >= 0 ? (
            <span
              aria-hidden="true"
              className={`pointer-events-none absolute left-0 top-0 size-8 rounded-lg transition-transform duration-150 ease-out ${activeIndex === indicatorIndex ? "bg-lime-300" : "bg-white/9"}`}
              style={{ transform: `translateX(${String(indicatorIndex * 36)}px)` }}
            />
          ) : null}
          {tools.map((tool, index) => {
            const Icon = tool.icon;
            const active = tool.annotationTool === activeTool;
            return (
              <button
                aria-label={tool.label}
                aria-pressed={active}
                className="group relative z-10 grid size-8 place-items-center rounded-lg text-white outline-none transition-colors focus-visible:ring-2 focus-visible:ring-lime-300"
                key={tool.id}
                type="button"
                onClick={() => onToolSelect(tool.id)}
                onFocus={() => setHoveredIndex(index)}
                onPointerEnter={() => setHoveredIndex(index)}
              >
                <Icon aria-hidden="true" size={16} strokeWidth={active ? 2.4 : 1.9} />
                <span className={`pointer-events-none absolute bottom-full left-1/2 z-50 mb-2 hidden -translate-x-1/2 whitespace-nowrap rounded-md px-2 py-1 text-[10px] font-medium text-stone-100 group-hover:block group-focus-visible:block ${tooltipGlass}`}>
                  {tool.label}
                </span>
              </button>
            );
          })}
        </div>
      ) : null}

      {tools.length > 0 && showStyleControls ? <div aria-hidden="true" className="h-6 w-px bg-white/10" /> : null}
      {showStyleControls && activeTool === "spotlight" ? (
        <label className="flex items-center gap-2 text-[10px] font-semibold uppercase tracking-[0.14em] text-stone-400">
          Dim
          <input
            aria-label="Spotlight dim"
            aria-valuetext={`${String(style.spotlightDim)}%`}
            className="h-1 w-28 cursor-pointer accent-lime-300"
            max="90"
            min="10"
            step="5"
            type="range"
            value={style.spotlightDim}
            onChange={(event) => onStyleChange({ ...style, spotlightDim: Number(event.currentTarget.value) })}
          />
          <span aria-hidden="true" className="w-7 text-right tabular-nums tracking-normal text-stone-300">{style.spotlightDim}%</span>
        </label>
      ) : null}
      {showStyleControls && activeTool !== "spotlight" ? (
        <>
          <div className="flex gap-2" role="radiogroup" aria-label="Annotation color">
            {palette.map((color) => (
              <button
                aria-label={`Use ${color}`}
                aria-checked={style.color === color}
                className="size-5 rounded-full border border-white/15 outline-none ring-offset-[3px] ring-offset-[#1b1d19] transition-transform hover:scale-110 focus-visible:ring-2 focus-visible:ring-white aria-checked:ring-2 aria-checked:ring-white"
                key={color}
                role="radio"
                style={{ backgroundColor: color }}
                type="button"
                onClick={() => onStyleChange({ ...style, color })}
              />
            ))}
          </div>

          {/* Stacked, the slider fills the rest of the color row and needs no visible label. */}
          <label className={`flex items-center gap-2 text-[10px] font-semibold uppercase tracking-[0.14em] text-stone-400 ${layout === "row" ? "" : "min-w-16 flex-1"}`}>
            {layout === "row" ? "Size" : null}
            <input
              aria-label="Tool size"
              className={`h-1 cursor-pointer accent-lime-300 ${layout === "row" ? "w-20" : "w-full min-w-0"}`}
              max="24"
              min="1"
              type="range"
              value={style.strokeWidth}
              onChange={(event) => onStyleChange({ ...style, strokeWidth: Number(event.currentTarget.value) })}
            />
          </label>

          {LINE_STYLE_TOOLS.includes(activeTool) ? (
            <LineStyleControl
              value={style.strokeStyle}
              onChange={(strokeStyle) => onStyleChange({ ...style, strokeStyle })}
            />
          ) : null}

          {LINE_STYLE_TOOLS.includes(activeTool) && style.strokeStyle === "sketchy" ? (
            <SketchLevelControl
              value={style.sketchLevel}
              onChange={(sketchLevel) => onStyleChange({ ...style, sketchLevel })}
            />
          ) : null}

          {activeTool === "rectangle" || activeTool === "ellipse" || activeTool === "smart" ? (
            <FillStyleControl
              value={style.fillStyle}
              onChange={(fillStyle) => onStyleChange({ ...style, fillStyle })}
            />
          ) : null}

          {activeTool === "rectangle" || activeTool === "smart" ? (
            <label className="flex items-center gap-2 text-[10px] font-semibold uppercase tracking-[0.14em] text-stone-400">
              Corners
              <input
                aria-label="Corner radius"
                className="h-1 w-20 cursor-pointer accent-lime-300"
                max="48"
                min="0"
                type="range"
                value={style.cornerRadius}
                onChange={(event) => onStyleChange({ ...style, cornerRadius: Number(event.currentTarget.value) })}
              />
            </label>
          ) : null}

          {activeTool === "text" ? (
            <select
              aria-label="Text font"
              className="h-8 rounded-md border border-white/10 bg-[#242622] px-2 text-[11px] text-stone-200 outline-none focus-visible:ring-2 focus-visible:ring-lime-300"
              value={style.fontFamily}
              onChange={(event) => onStyleChange({ ...style, fontFamily: event.currentTarget.value })}
            >
              <option value="Caveat Variable">Caveat</option>
              <option value="Segoe UI Variable">Segoe UI</option>
              <option value="Ink Free">Ink Free</option>
            </select>
          ) : null}
        </>
      ) : null}
    </div>
    </div>
  );
}
