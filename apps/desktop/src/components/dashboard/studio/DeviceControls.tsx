import { useMemo } from "react";
import { defaultDeviceSettings, type DeviceSettings, type DeviceTurn } from "../../../domain/deviceSettings";
import {
  chooseDevice,
  deviceArt,
  deviceCatalogue,
  deviceEntry,
  deviceTurns,
  screenCrop,
  type DeviceEntry,
  type DeviceKind,
} from "../../../domain/devices";
import { hasOwnFrame, shownDevice, type FrameSettings, type Size } from "../../../domain/showcase";
import { Chip } from "../../ui/Chip";
import { ControlLabel, Hint, TextField } from "../../ui/fields";
import { Notice } from "../../ui/Notice";
import { Segmented } from "../../ui/Segmented";
import { Slider } from "../../ui/Slider";
import { Tile } from "../../ui/Tile";
import { DeviceLayer } from "./DeviceArtwork";
import { MockupControls } from "./MockupControls";

const plain = deviceCatalogue.filter((entry) => !entry.named);
const named = deviceCatalogue.filter((entry) => entry.named);

const thumbnailPicture: Record<DeviceKind, Size> = {
  phone: { width: 9, height: 19.5 },
  tablet: { width: 3, height: 4 },
  laptop: { width: 16, height: 10 },
  monitor: { width: 16, height: 9 },
  browser: { width: 16, height: 10 },
};

const turns: readonly { value: DeviceTurn; label: string }[] = [
  { value: "auto", label: "Auto" },
  { value: "portrait", label: "Upright" },
  { value: "landscape", label: "Sideways" },
];

function DeviceThumbnail({ entry }: { entry: DeviceEntry }): React.JSX.Element | null {
  const art = useMemo(() => deviceArt({ ...defaultDeviceSettings, id: entry.id }, thumbnailPicture[entry.kind]), [entry]);
  if (art === null) return null;
  const { screen } = art;
  const share = (value: number, of: number): string => `${String((value / of) * 100)}%`;
  const wide = art.width / art.height > 1.2;
  return (
    <span className="grid size-full place-items-center bg-content/6 p-2">
      <span
        className={`relative block ${wide ? "w-full" : "h-full"}`}
        style={{ aspectRatio: `${String(art.width)} / ${String(art.height)}` }}
      >
        <DeviceLayer art={art} shapes={art.under} />
        <span
          className="absolute bg-linear-to-br from-sky-300 to-indigo-500"
          style={{ left: share(screen.x, art.width), top: share(screen.y, art.height), width: share(screen.width, art.width), height: share(screen.height, art.height) }}
        />
        <DeviceLayer art={art} shapes={art.over} />
      </span>
    </span>
  );
}

type DeviceControlsProps = {
  frame: FrameSettings;
  /** The picture or recording that goes on the screen. */
  mediaSize: Size;
  onPatchFrame: (patch: Partial<FrameSettings>, mergeKey?: string) => void;
};

/** Choose a device and how the picture sits on its screen. Shared by images and video. */
export function DeviceControls({ frame, mediaSize, onPatchFrame }: DeviceControlsProps): React.JSX.Element {
  const device = shownDevice(frame);
  const entry = device === null ? null : deviceEntry(device.id);

  function tiles(entries: readonly DeviceEntry[]): React.ReactNode {
    return entries.map((item) => (
      <Tile
        active={device?.id === item.id}
        caption={item.name}
        className="aspect-[1.1]"
        key={item.id}
        label={`Use the ${item.name} device`}
        preview={<DeviceThumbnail entry={item} />}
        title={item.name}
        onClick={() => onPatchFrame({ frameEnabled: true, device: chooseDevice(item.id, frame.device), mockup: null })}
      />
    ));
  }

  return (
    <>
      {device !== null && entry === null ? (
        <Notice tone="warning">This design uses a device that this version of CapKit doesn’t have, so it’s shown without one.</Notice>
      ) : null}
      <div aria-label="Devices" className="grid grid-cols-3 gap-2" role="group">
        <Tile
          active={!hasOwnFrame(frame)}
          caption="None"
          className="aspect-[1.1]"
          label="Use no device"
          preview={(
            <span className="grid size-full place-items-center bg-content/6">
              <span className="block h-2/5 w-3/5 rounded-inner bg-linear-to-br from-sky-300 to-indigo-500" />
            </span>
          )}
          onClick={() => onPatchFrame({ device: null, mockup: null })}
        />
        {tiles(plain)}
      </div>

      {device === null || entry === null ? null : (
        <DeviceOptions device={device} entry={entry} mediaSize={mediaSize} onChange={(patch, key) => onPatchFrame({ device: { ...device, ...patch } }, key)} />
      )}

      <MockupControls frame={frame} mediaSize={mediaSize} onPatchFrame={onPatchFrame} />

      <div className="space-y-2">
        <ControlLabel label="Real models" />
        <div aria-label="Real models" className="grid grid-cols-3 gap-2" role="group">{tiles(named)}</div>
        <Hint>
          Drawn by CapKit. Not made or approved by Apple, Google or Samsung. For App Store pages, Apple allows only its own device images, untilted and unchanged.
        </Hint>
      </div>
    </>
  );
}

type DeviceOptionsProps = {
  device: DeviceSettings;
  entry: DeviceEntry;
  mediaSize: Size;
  onChange: (patch: Partial<DeviceSettings>, mergeKey: string) => void;
};

function DeviceOptions({ device, entry, mediaSize, onChange }: DeviceOptionsProps): React.JSX.Element {
  const art = deviceArt(device, mediaSize);
  const crop = art === null ? null : screenCrop(mediaSize, art.screen);
  const finish = entry.finishes.find((item) => item.id === device.finish) ?? entry.finishes[0];
  return (
    <div className="space-y-3.5 border-t border-content/8 pt-3">
      {entry.finishes.length < 2 ? null : (
        <div className="space-y-2">
          <ControlLabel label="Colour" />
          <div aria-label="Device colour" className="flex flex-wrap gap-1.5" role="group">
            {entry.finishes.map((item) => (
              <Chip active={finish?.id === item.id} key={item.id} label={`${item.label} ${entry.name}`} onClick={() => onChange({ finish: item.id }, "deviceFinish")}>
                <span aria-hidden="true" className="size-3 rounded-full border border-content/15" style={{ backgroundColor: item.body }} />
                {item.label}
              </Chip>
            ))}
          </div>
        </div>
      )}
      {deviceTurns(entry.kind) ? (
        <div className="space-y-2">
          <ControlLabel label="Held" />
          <Segmented label="How the device is held" options={turns} value={device.turn} onChange={(turn) => onChange({ turn }, "deviceTurn")} />
        </div>
      ) : null}
      {crop === null || crop.share <= 0.01 ? null : (
        <div className="space-y-2">
          <ControlLabel
            hint={device.fit === "fill" ? `Cuts ${String(Math.round(crop.share * 100))}% off ${crop.axis === "x" ? "the sides" : "the height"}` : "Shows bars"}
            label="Picture"
          />
          <Segmented
            label="How the picture fits the screen"
            options={[{ value: "fill", label: "Fill screen" }, { value: "fit", label: "Show all" }]}
            value={device.fit}
            onChange={(fit) => onChange({ fit }, "deviceFit")}
          />
          {device.fit === "fit" ? null : crop.axis === "x" ? (
            <Slider label="Keep, left to right" max={100} min={0} suffix="%" value={device.focusX} onChange={(focusX) => onChange({ focusX }, "deviceFocus")} />
          ) : (
            <Slider label="Keep, top to bottom" max={100} min={0} suffix="%" value={device.focusY} onChange={(focusY) => onChange({ focusY }, "deviceFocus")} />
          )}
        </div>
      )}
      {entry.kind === "browser" ? (
        <TextField label="Address" placeholder="example.com" value={device.address} onChange={(address) => onChange({ address: address.slice(0, 200) }, "deviceAddress")} />
      ) : null}
      <Slider label="Screen reflection" max={100} min={0} suffix="%" value={device.glare} onChange={(glare) => onChange({ glare }, "deviceGlare")} />
    </div>
  );
}
