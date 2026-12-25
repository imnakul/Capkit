import type { MockupLayout } from "../../../domain/mockups";
import type { MockupSettings } from "../../../domain/mockupSettings";
import { warpOnto, warpTransform } from "../../../domain/quad";
import { dropShadowValue, type FrameSettings, type Size } from "../../../domain/showcase";
import { reportMissingMockup } from "../../../lib/mockupLibrary";

type MockupFrameProps = {
  mockup: MockupSettings;
  /** Null while the file is being opened. */
  url: string | null;
  layout: MockupLayout;
  frame: FrameSettings;
  /** The whole mockup image as displayed. */
  size: Size;
  tiltX: number;
  tiltY: number;
  children: React.ReactNode;
};

/** The user's own mockup image with the picture warped onto its screen. */
export function MockupFrame({ mockup, url, layout, frame, size, tiltX, tiltY, children }: MockupFrameProps): React.JSX.Element {
  const image = url === null ? null : (
    <img
      alt=""
      className="pointer-events-none absolute inset-0 size-full max-w-none"
      data-mockup-image=""
      draggable={false}
      src={url}
      onError={() => reportMissingMockup(mockup.path)}
    />
  );
  return (
    <div
      className="relative"
      data-mockup={mockup.name}
      style={{
        width: `${String(size.width)}px`,
        height: `${String(size.height)}px`,
        filter: dropShadowValue(frame.shadow, frame.shadowColor, frame.shadowSpread, tiltX, tiltY),
      }}
    >
      {mockup.layer === "over" ? image : null}
      <div
        className="absolute left-0 top-0 overflow-hidden"
        style={{
          width: `${String(layout.screen.width)}px`,
          height: `${String(layout.screen.height)}px`,
          borderRadius: `${String(layout.radius)}px`,
          backgroundColor: mockup.fit === "fit" ? "#000000" : undefined,
          transform: warpTransform(warpOnto(layout.quad), layout.screen),
          transformOrigin: "0 0",
        }}
      >
        {children}
      </div>
      {mockup.layer === "under" ? image : null}
    </div>
  );
}
