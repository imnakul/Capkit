import { useId } from "react";
import { deviceFont, type DeviceArt, type DeviceShape } from "../../../domain/devices";

/** Draws one list of device shapes. It fills whatever box it is put in. */
export function DeviceLayer({ art, shapes }: { art: DeviceArt; shapes: readonly DeviceShape[] }): React.JSX.Element {
  // Colons and similar characters in React's ids would break `url(#…)`.
  const id = useId().replace(/[^\w-]/g, "");
  const place = `translate(${String(art.origin.x)} ${String(art.origin.y)})${art.turned ? " rotate(-90)" : ""}`;
  return (
    <svg
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 block size-full"
      preserveAspectRatio="none"
      viewBox={`0 0 ${String(art.width)} ${String(art.height)}`}
    >
      <g transform={place}>
        <ShapeList id={id} shapes={shapes} />
      </g>
    </svg>
  );
}

export function ShapeList({ id, shapes }: { id: string; shapes: readonly DeviceShape[] }): React.JSX.Element {
  return (
    <>
      {shapes.map((shape, index) => {
        const key = `${id}-${String(index)}`;
        if (shape.type === "text") {
          return (
            <text fill={shape.color} fontFamily={deviceFont} fontSize={shape.size} fontWeight={500} key={key} textAnchor="middle" x={shape.x} y={shape.y}>
              {shape.text}
            </text>
          );
        }
        const { fill, stroke } = shape;
        const gradient = fill === undefined || typeof fill === "string" ? null : fill;
        return (
          <g key={key}>
            {gradient === null ? null : (
              <linearGradient gradientUnits="userSpaceOnUse" id={key} x1={0} x2={0} y1={gradient.from} y2={gradient.to}>
                {gradient.stops.map((stop) => <stop key={stop.at} offset={stop.at} stopColor={stop.color} />)}
              </linearGradient>
            )}
            <path
              d={shape.d}
              fill={gradient === null ? (typeof fill === "string" ? fill : "none") : `url(#${key})`}
              fillRule={shape.evenOdd ? "evenodd" : "nonzero"}
              opacity={shape.opacity}
              stroke={stroke?.color}
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeWidth={stroke?.width}
            />
          </g>
        );
      })}
    </>
  );
}
