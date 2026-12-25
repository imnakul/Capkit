import { useEffect, useRef } from "react";
import { modelFinishes, motionModels, type MotionModel, type MotionModelId } from "../../../domain/motionProject";
import type { Size } from "../../../domain/showcase";
import { cancelPack, downloadPack, packState, removePack, usePacks, type PackState } from "../../../lib/mockupPacks";
import { modelScreen } from "../../../lib/motionScene";
import { Cancel, Computer, Delete, Download, Laptop, Smartphone, Tablet } from "../../icons";
import { Button } from "../../ui/Button";
import { ControlLabel, Hint, Toggle } from "../../ui/fields";
import { IconButton } from "../../ui/IconButton";
import { Notice } from "../../ui/Notice";
import { Segmented } from "../../ui/Segmented";
import { Slider } from "../../ui/Slider";
import { Tile } from "../../ui/Tile";
import { finishLabels, options } from "./labels";

const icons = { phone: Smartphone, tablet: Tablet, laptop: Laptop, monitor: Computer } as const;
/** The makers and licences of the models. Laptop and monitor may only be used with credit. */
const credits: Record<MotionModelId, string> = {
  phone: "3D model by thebigskyz, MIT licence.",
  tablet: "3D model by thebigskyz, MIT licence.",
  laptop: "3D model by jackbaeten, CC BY 4.0, changed.",
  monitor: "3D model by CG Asura, CC BY 4.0, changed.",
};
const corner = "surface-floating absolute right-1 top-1";

type ModelPickerProps = {
  model: MotionModel | null;
  /** The first picture of the selected shot. */
  picture: Size;
  onChange: (model: MotionModel | null, control?: string) => void;
};

/** Real 3D devices. Each one is downloaded the first time it is used. */
export function ModelPicker({ model, picture, onChange }: ModelPickerProps): React.JSX.Element {
  const packs = usePacks();
  const latest = useRef(onChange);
  useEffect(() => { latest.current = onChange; });
  /** The device to show once it has arrived. */
  const wanted = useRef<MotionModelId | null>(null);
  useEffect(() => (): void => { wanted.current = null; }, []);

  function show(id: MotionModelId): void {
    if (model?.id === id) return;
    latest.current({ id, finish: model?.finish ?? "graphite", sideways: false, fit: "fill", focusX: 50, focusY: 0 });
  }

  async function use(id: MotionModelId, pack: string): Promise<void> {
    wanted.current = id;
    if (packState(packs, pack).path !== null) { show(id); return; }
    // Something else may have been chosen while it was on its way.
    if (await downloadPack(pack) !== null && wanted.current === id) show(id);
  }

  async function remove(id: MotionModelId, pack: string): Promise<void> {
    if (await removePack(pack) && model?.id === id) latest.current(null);
  }

  const failed = motionModels.find(({ pack }) => packState(packs, pack).error !== null);
  const chosen = motionModels.find(({ id }) => id === model?.id);
  const lost = chosen !== undefined && packState(packs, chosen.pack).path === null && packState(packs, chosen.pack).percent === null;
  return (
    <div className="space-y-2.5">
      <div aria-label="3D devices" className="grid grid-cols-3 gap-2" role="group">
        <Tile
          active={model === null}
          caption="Flat"
          className="aspect-[1.2]"
          label="No 3D device"
          preview={<span className="grid size-full place-items-center bg-content/6"><span className="h-2/5 w-3/5 rounded-inner border border-content/45 bg-content/10" /></span>}
          onClick={() => { wanted.current = null; onChange(null); }}
        />
        {motionModels.map(({ id, pack, name }) => (
          <ModelTile
            active={model?.id === id}
            id={id}
            key={id}
            name={name}
            state={packState(packs, pack)}
            onCancel={() => cancelPack(pack)}
            onRemove={() => void remove(id, pack)}
            onUse={() => void use(id, pack)}
          />
        ))}
      </div>
      {failed === undefined ? null : (
        <Notice action={packState(packs, failed.pack).path === null ? <Button onClick={() => void use(failed.id, failed.pack)}>Try again</Button> : undefined} tone="danger">
          {failed.name}: {packState(packs, failed.pack).error}
        </Notice>
      )}
      {!lost || failed !== undefined ? null : (
        <Notice action={<Button onClick={() => void downloadPack(chosen.pack)}>Download again</Button>} tone="warning">
          The 3D {chosen.name.toLowerCase()} isn’t on this computer, so the flat picture is shown.
        </Notice>
      )}
      {model === null || chosen === undefined ? <Hint>About 1 MB each, downloaded once when you choose it.</Hint> : (
        <>
          <ModelControls model={model} picture={picture} turns={chosen.turn === "portrait"} onChange={onChange} />
          <Hint>{credits[chosen.id]}</Hint>
        </>
      )}
    </div>
  );
}

function ModelControls({ model, picture, turns, onChange }: {
  model: MotionModel;
  picture: Size;
  turns: boolean;
  onChange: (model: MotionModel, control?: string) => void;
}): React.JSX.Element {
  const screen = modelScreen(model);
  const shape = (picture.width / picture.height) / (screen.width / screen.height);
  const cropped = Math.abs(shape - 1) > 0.02;
  return (
    <>
      <ControlLabel label="Finish" />
      <Segmented label="Finish" options={options(finishLabels, modelFinishes)} value={model.finish} onChange={(finish) => onChange({ ...model, finish })} />
      {turns ? <Toggle checked={model.sideways} label="Lay it on its side" onChange={(sideways) => onChange({ ...model, sideways })} /> : null}
      {!cropped ? null : (
        <>
          <ControlLabel hint="Its shape differs from the screen" label="Picture" />
          <Segmented
            label="Picture on the screen"
            options={[{ value: "fill", label: "Fill the screen" }, { value: "fit", label: "Show all of it" }]}
            value={model.fit}
            onChange={(fit) => onChange({ ...model, fit })}
          />
          {model.fit === "fit" ? null : (
            shape > 1
              ? <Slider label="Visible part, left to right" max={100} min={0} suffix="%" value={model.focusX} onChange={(focusX) => onChange({ ...model, focusX }, "focusX")} />
              : <Slider label="Visible part, top to bottom" max={100} min={0} suffix="%" value={model.focusY} onChange={(focusY) => onChange({ ...model, focusY }, "focusY")} />
          )}
        </>
      )}
    </>
  );
}

function ModelTile({ id, name, state: { path, percent }, active, onUse, onCancel, onRemove }: {
  id: MotionModelId;
  name: string;
  state: PackState;
  active: boolean;
  onUse: () => void;
  onCancel: () => void;
  onRemove: () => void;
}): React.JSX.Element {
  const Icon = icons[id];
  return (
    <div className="group/mockup relative min-w-0">
      <Tile
        active={active}
        caption={percent === null ? name : `${String(Math.round(percent))}%`}
        className="aspect-[1.2]"
        label={path === null ? `Download and use the 3D ${name.toLowerCase()}` : `Use the 3D ${name.toLowerCase()}`}
        preview={<span className={`transition-control grid size-full place-items-center bg-content/6 text-content/60 ${percent === null ? "" : "opacity-45"}`}><Icon aria-hidden="true" size={26} /></span>}
        onClick={onUse}
      />
      {percent !== null ? (
        <>
          <span
            aria-label={`Downloading the 3D ${name.toLowerCase()}`}
            aria-valuemax={100}
            aria-valuemin={0}
            aria-valuenow={Math.round(percent)}
            className="pointer-events-none absolute inset-x-2 top-1/2 h-1 overflow-hidden rounded-full bg-content/15"
            role="progressbar"
          >
            <span className="transition-movement block size-full origin-left bg-accent" style={{ transform: `scaleX(${String(percent / 100)})` }} />
          </span>
          <IconButton className={corner} label={`Cancel downloading the 3D ${name.toLowerCase()}`} onClick={onCancel}><Cancel aria-hidden="true" size={11} /></IconButton>
        </>
      ) : path === null ? (
        <span aria-hidden="true" className={`${corner} pointer-events-none grid size-5 place-items-center rounded-inner text-content/60`}><Download size={11} /></span>
      ) : (
        <IconButton
          className={`${corner} opacity-0 focus-visible:opacity-100 group-hover/mockup:opacity-100`}
          label={`Delete the download of the 3D ${name.toLowerCase()}`}
          onClick={onRemove}
        >
          <Delete aria-hidden="true" size={11} />
        </IconButton>
      )}
    </div>
  );
}
