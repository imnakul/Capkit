import { useId } from "react";
import type { DeviceSettings } from "../../../domain/deviceSettings";
import { glareShape, screenPath, type DeviceArt, type DeviceBox } from "../../../domain/devices";
import { dropShadowValue, type FrameSettings, type Size } from "../../../domain/showcase";
import { DeviceLayer, ShapeList } from "../studio/DeviceArtwork";

type DeviceFrameProps = {
  art: DeviceArt;
  device: DeviceSettings;
  frame: FrameSettings;
  /** The whole device as displayed. */
  size: Size;
  /** Whole pixels covering the screen, from the device's corner. */
  screen: DeviceBox;
  tiltX: number;
  tiltY: number;
  children: React.ReactNode;
};

/** A drawn device with the picture on its screen. */
export function DeviceFrame({ art, device, frame, size, screen, tiltX, tiltY, children }: DeviceFrameProps): React.JSX.Element {
  const glareId = useId().replace(/[^\w-]/g, "");
  const scale = size.width / art.width;
  const glare = glareShape(screen, device.glare);
  const pieces = art.silhouette.map((piece) => `M${piece.map((point) => `${String(point.x)} ${String(point.y)}`).join("L")}Z`).join("");
  // The outline starts at the exact corner of the screen, a fraction of a pixel
  // inside the whole pixels around it.
  const corner = { x: art.screen.x * scale - screen.x, y: art.screen.y * scale - screen.y };
  return (
    <div className="relative" data-device={device.id} style={{ width: `${String(size.width)}px`, height: `${String(size.height)}px` }}>
      <svg
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 block size-full overflow-visible"
        preserveAspectRatio="none"
        style={{ filter: dropShadowValue(frame.shadow, frame.shadowColor, frame.shadowSpread, tiltX, tiltY) }}
        viewBox={`0 0 ${String(art.width)} ${String(art.height)}`}
      >
        <path d={pieces} fill="#000000" />
      </svg>
      <DeviceLayer art={art} shapes={art.under} />
      <div
        className="absolute"
        style={{ left: `${String(screen.x + corner.x)}px`, top: `${String(screen.y + corner.y)}px`, clipPath: `path("${screenPath(art, size.width)}")` }}
      >
        <div
          className="relative overflow-hidden"
          style={{
            width: `${String(screen.width)}px`,
            height: `${String(screen.height)}px`,
            marginLeft: `${String(-corner.x)}px`,
            marginTop: `${String(-corner.y)}px`,
            backgroundColor: device.fit === "fit" ? "#000000" : undefined,
          }}
        >
          {children}
          {glare === null ? null : (
            <svg aria-hidden="true" className="pointer-events-none absolute inset-0 block size-full" viewBox={`0 0 ${String(screen.width)} ${String(screen.height)}`}>
              <ShapeList id={glareId} shapes={[glare]} />
            </svg>
          )}
        </div>
      </div>
      <DeviceLayer art={art} shapes={art.over} />
    </div>
  );
}
