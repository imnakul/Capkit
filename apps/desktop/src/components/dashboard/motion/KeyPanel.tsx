import { motionEases, zoomRange, type Keyframe, type Pose } from "../../../domain/motionProject";
import { Cube, Delete, KeyframeAdd } from "../../icons";
import { Button } from "../../ui/Button";
import { ControlLabel, Hint, Toggle } from "../../ui/fields";
import { Select } from "../../ui/Select";
import { Slider } from "../../ui/Slider";
import { easeLabels, options } from "./labels";

type KeyPanelProps = {
  keys: readonly Keyframe[];
  selected: Keyframe | null;
  seconds: number;
  onChange: (id: string, patch: Partial<Keyframe>, control: string) => void;
  onAdd: () => void;
  onRemove: (id: string) => void;
  /** Gives the camera back to the simple controls. */
  onSimplify: () => void;
};

const poseControls: readonly { readonly id: Exclude<keyof Pose, "zoom" | "x" | "y">; readonly label: string; readonly limit: number }[] = [
  { id: "yaw", label: "Turn", limit: 90 },
  { id: "pitch", label: "Lean", limit: 85 },
  { id: "roll", label: "Roll", limit: 90 },
];

/** The camera of one shot, position by position. */
export function KeyPanel({ keys, selected, seconds, onChange, onAdd, onRemove, onSimplify }: KeyPanelProps): React.JSX.Element {
  return (
    <div className="space-y-2.5">
      <div className="flex gap-1.5">
        <Button className="flex-1" disabled={keys.length >= 60} onClick={onAdd}>
          <KeyframeAdd aria-hidden="true" size={13} />
          Add keyframe here
        </Button>
        <Button variant="ghost" onClick={onSimplify}>Use the simple version</Button>
      </div>
      {selected === null ? <Hint>Choose a keyframe in the timeline, or add one where the playhead is.</Hint> : (
        <div className="space-y-2">
          <div className="flex items-center justify-between gap-2">
            <ControlLabel label={`Keyframe ${String(keys.indexOf(selected) + 1)} of ${String(keys.length)}`} />
            <Button disabled={keys.length < 2} variant="ghost" onClick={() => onRemove(selected.id)}>
              <Delete aria-hidden="true" size={12} />
              Delete
            </Button>
          </div>
          <Slider
            display={`${(selected.at * seconds).toFixed(2)} s`}
            label="Position"
            max={1}
            min={0}
            step={0.005}
            suffix=""
            value={selected.at}
            onChange={(at) => onChange(selected.id, { at }, "at")}
          />
          {poseControls.map(({ id, label, limit }) => (
            <Slider
              key={id}
              label={label}
              max={limit}
              min={-limit}
              suffix="°"
              value={Math.round(selected.pose[id])}
              onChange={(value) => onChange(selected.id, { pose: { ...selected.pose, [id]: value } }, id)}
            />
          ))}
          <Slider
            label="Zoom"
            max={zoomRange.max * 100}
            min={zoomRange.min * 100}
            suffix="%"
            value={Math.round(selected.pose.zoom * 100)}
            onChange={(value) => onChange(selected.id, { pose: { ...selected.pose, zoom: value / 100 } }, "zoom")}
          />
          {(["x", "y"] as const).map((axis) => (
            <Slider
              key={axis}
              label={axis === "x" ? "Look left or right" : "Look up or down"}
              max={150}
              min={-50}
              suffix="%"
              value={Math.round(selected.pose[axis] * 100)}
              onChange={(value) => onChange(selected.id, { pose: { ...selected.pose, [axis]: value / 100 } }, axis)}
            />
          ))}
          {selected === keys[0] ? null : (
            <div className="space-y-1.5">
              <ControlLabel hint="From the one before" label="Movement" />
              <Select
                className="w-full"
                label="Movement to this keyframe"
                options={options(easeLabels, motionEases)}
                value={selected.ease}
                onChange={(ease) => onChange(selected.id, { ease }, "ease")}
              />
            </div>
          )}
          {selected === keys[0] || selected === keys.at(-1) ? null : (
            <Toggle
              checked={selected.through}
              label="Keep moving through it"
              onChange={(through) => onChange(selected.id, { through }, "through")}
            />
          )}
          <Hint>
            <Cube aria-hidden="true" className="mr-1 inline align-[-2px]" size={12} />
            Drag the preview to turn this keyframe. Hold Shift to move it instead.
          </Hint>
        </div>
      )}
    </div>
  );
}
