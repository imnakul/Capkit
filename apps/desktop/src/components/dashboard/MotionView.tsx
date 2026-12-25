import { confirm } from "@tauri-apps/plugin-dialog";
import { useEffect, useMemo, useState } from "react";
import {
  deleteMotionProject, listMotionProjects, projectSeconds, readMotionProject,
  type MotionAngle, type MotionLayout, type MotionMedia, type MotionProject,
} from "../../domain/motionProject";
import { motionTemplates, newMotionProject, type MotionTemplate } from "../../domain/motionTemplates";
import { formatDuration } from "../../domain/recording";
import { projectsChangedEvent } from "../../lib/liveEditors";
import { pickMotionMedia, reopenMedia, type MotionSeed } from "../../lib/motionMedia";
import { recordingSrc } from "../../lib/recordingTauri";
import { describeInvokeError } from "../../lib/tauri";
import { Cancel, Delete, Film, ImageAdd } from "../icons";
import { Button } from "../ui/Button";
import { cardClass, cardGridClass } from "../ui/CardGrid";
import { IconButton } from "../ui/IconButton";
import { Notice } from "../ui/Notice";
import { PageHeader } from "../ui/PageHeader";
import { Tile } from "../ui/Tile";
import { MotionEditor } from "./motion/MotionEditor";
import { PoseCard, poseStage } from "./motion/PoseCard";
import { MediaThumbnail } from "./motion/ShotPanel";

/** The most a project can hold. */
const mediaLimit = 40;

type MotionViewProps = {
  /** The project being edited, or null for the start page. */
  openId: string | null;
  onOpen: (id: string | null) => void;
  /** Something sent here from another tab. */
  seed: MotionSeed | null;
  onSeedUsed: () => void;
};

/** Short films made from screenshots and recordings. */
export function MotionView({ openId, onOpen, seed, onSeedUsed }: MotionViewProps): React.JSX.Element {
  // The editor writes a new project to storage a moment later, so it is handed over from here.
  const [created, setCreated] = useState<MotionProject | null>(null);
  // Only for the first opening: later the stored project is the newer one.
  if (created !== null && created.id !== openId) setCreated(null);
  const project = useMemo(() => {
    if (openId === null) return null;
    return created?.id === openId ? created : readMotionProject(window.localStorage, openId);
  }, [created, openId]);

  if (project !== null) {
    return <MotionEditor initial={project} key={project.id} onHome={() => { setCreated(null); onOpen(null); }} />;
  }
  return (
    <MotionHome
      key={seed?.id ?? "empty"}
      lost={openId !== null}
      seed={seed}
      onCreate={(next) => { setCreated(next); onSeedUsed(); onOpen(next.id); }}
      onOpen={onOpen}
      onSeedCleared={onSeedUsed}
    />
  );
}

type MotionHomeProps = {
  /** True when the project that should be open could not be read. */
  lost: boolean;
  seed: MotionSeed | null;
  onCreate: (project: MotionProject) => void;
  onOpen: (id: string) => void;
  onSeedCleared: () => void;
};

function MotionHome({ lost, seed, onCreate, onOpen, onSeedCleared }: MotionHomeProps): React.JSX.Element {
  const [tray, setTray] = useState<readonly MotionMedia[]>(seed?.media ?? []);
  const [picking, setPicking] = useState(false);
  const [error, setError] = useState<string | null>(lost ? "That film could not be read. Start a new one, or open another below." : null);
  const [projects, setProjects] = useState(() => listMotionProjects(window.localStorage));
  const [ready, setReady] = useState(false);
  useEffect(() => {
    const refresh = (): void => setProjects(listMotionProjects(window.localStorage));
    window.addEventListener(projectsChangedEvent, refresh);
    return (): void => window.removeEventListener(projectsChangedEvent, refresh);
  }, []);
  const [first] = tray;
  // The clips of a Studio edit only make sense while all of its recordings are here.
  const edit = seed?.shots != null && seed.shots.length > 1
    && seed.shots.every((shot) => shot.media.every((id) => tray.some((item) => item.id === id))) ? seed.shots : null;
  const cover = first?.kind === "image" ? recordingSrc(first.path) : null;

  // Pictures from elsewhere on this computer have to be opened again before they can be shown.
  useEffect(() => {
    let cancelled = false;
    void Promise.allSettled(projects.map((project) => reopenMedia({ ...project, media: project.media.slice(0, 1) })))
      .then(() => { if (!cancelled) setReady(true); });
    return (): void => { cancelled = true; };
  }, [projects]);

  async function pick(): Promise<readonly MotionMedia[]> {
    setPicking(true);
    setError(null);
    try {
      const picked = await pickMotionMedia();
      const next = [...tray, ...picked].slice(0, mediaLimit);
      setTray(next);
      return next;
    } catch (reason: unknown) {
      setError(describeInvokeError(reason, "Those files could not be opened"));
      return [];
    } finally {
      setPicking(false);
    }
  }

  async function start(template: MotionTemplate): Promise<void> {
    const [main, ...others] = tray.length === 0 ? await pick() : tray;
    if (main === undefined) return;
    onCreate(newMotionProject({ template, media: [main, ...others], style: seed?.style ?? null, origin: seed?.origin ?? null }));
  }

  function startFromEdit(): void {
    const [main, ...others] = tray;
    const template = motionTemplates.find(({ id }) => id === "blank");
    if (main === undefined || edit === null || seed === null || template === undefined) return;
    onCreate({ ...newMotionProject({ template, media: [main, ...others], style: seed.style, origin: seed.origin, name: "Studio edit" }), shots: [...edit] });
  }

  function remove(id: string): void {
    const next = tray.filter((item) => item.id !== id);
    setTray(next);
    if (next.length === 0 && seed !== null) onSeedCleared();
  }

  async function deleteProject(project: MotionProject): Promise<void> {
    const approved = await confirm(`Delete “${project.name}”? Its pictures and recordings stay where they are.`, { title: "Delete film", kind: "warning" });
    if (!approved) return;
    deleteMotionProject(window.localStorage, project.id);
    setProjects((current) => current.filter(({ id }) => id !== project.id));
  }

  return (
    <section aria-labelledby="motion-title" className="flex h-full flex-col overflow-y-auto px-7 pb-8 pt-4">
      <PageHeader id="motion-title" title="Motion" />
      {error === null ? null : <Notice className="mb-4" tone="danger">{error}</Notice>}

      <div className="surface-panel flex min-h-16 flex-wrap items-center gap-2.5 rounded-panel p-3">
        {tray.length === 0 ? (
          <p className="min-w-0 flex-1 text-pretty text-label text-content/60">
            Turn screenshots and recordings into a short film. Add yours, then choose a template.
          </p>
        ) : (
          <ul aria-label="Chosen pictures and videos" className="flex min-w-0 flex-1 flex-wrap gap-2">
            {tray.map((item) => (
              <li className="group/item relative h-12 w-18 overflow-hidden rounded-inner bg-content/8" key={item.id} title={item.name}>
                <MediaThumbnail media={item} />
                <IconButton
                  className="surface-floating absolute right-0.5 top-0.5 opacity-0 focus-visible:opacity-100 group-hover/item:opacity-100"
                  label={`Remove ${item.name}`}
                  onClick={() => remove(item.id)}
                >
                  <Cancel aria-hidden="true" size={11} />
                </IconButton>
              </li>
            ))}
          </ul>
        )}
        <Button disabled={picking || tray.length >= mediaLimit} variant={tray.length === 0 ? "primary" : "secondary"} onClick={() => void pick()}>
          <ImageAdd aria-hidden="true" size={14} />
          {picking ? "Opening…" : "Add pictures or videos"}
        </Button>
      </div>

      <h2 className="mb-2.5 mt-6 text-body font-semibold text-content">Templates</h2>
      <ul className="grid grid-cols-[repeat(auto-fill,minmax(11rem,1fr))] gap-x-3 gap-y-4">
        {edit === null ? null : (
          <li>
            <Tile
              className="aspect-video"
              disabled={picking}
              label={`Your Studio edit, ${String(edit.length)} shots`}
              preview={<TemplatePreview angle="front" cover={cover} hoverAngle="left" layout="single" />}
              onClick={startFromEdit}
            />
            <TemplateText description="One shot for each clip, with its styling." name="Your Studio edit" />
          </li>
        )}
        {motionTemplates.map((template) => <TemplateTile cover={cover} disabled={picking} key={template.id} template={template} onChoose={() => void start(template)} />)}
      </ul>

      {projects.length === 0 ? null : (
        <>
          <h2 className="mb-2.5 mt-7 text-body font-semibold text-content">Your films</h2>
          <ul className={cardGridClass}>
            {projects.map((project) => {
              const media = project.media[0];
              return (
                <li className={`${cardClass} relative`} key={project.id}>
                  <button
                    aria-label={`Open ${project.name}`}
                    className="focus-ring-inset transition-control block w-full rounded-panel text-left active:scale-[0.99] motion-reduce:active:scale-100"
                    type="button"
                    onClick={() => onOpen(project.id)}
                  >
                    <span className="block aspect-video overflow-hidden bg-content/6">{ready && media !== undefined ? <MediaThumbnail media={media} /> : null}</span>
                    <span className="block px-3 py-2.5 pr-10">
                      <span className="block truncate text-body text-content">{project.name}</span>
                      <span className="mt-0.5 flex items-center gap-1.5 text-caption tabular-nums text-content/60">
                        <Film aria-hidden="true" size={11} />
                        {formatDuration(projectSeconds(project))} · {project.aspect} · {new Date(project.updatedAt).toLocaleDateString(undefined, { day: "numeric", month: "short" })}
                      </span>
                    </span>
                  </button>
                  <IconButton className="absolute bottom-3 right-2.5" label={`Delete ${project.name}`} onClick={() => void deleteProject(project)}>
                    <Delete aria-hidden="true" size={13} />
                  </IconButton>
                </li>
              );
            })}
          </ul>
        </>
      )}
    </section>
  );
}

function TemplateText({ name, description }: { name: string; description: string }): React.JSX.Element {
  return (
    <div aria-hidden="true" className="mt-1.5">
      <p className="text-body font-medium text-content">{name}</p>
      <p className="text-pretty text-caption leading-4 text-content/60">{description}</p>
    </div>
  );
}

function TemplateTile({ template, cover, disabled, onChoose }: { template: MotionTemplate; cover: string | null; disabled: boolean; onChoose: () => void }): React.JSX.Element {
  // The tile turns from the first angle of the template to the next one it uses.
  const preview = useMemo(() => {
    const shots = template.shots(["preview"]);
    const angle: MotionAngle = shots[0]?.angle ?? "front";
    const next = shots.find((shot) => shot.angle !== angle)?.angle;
    return { angle, next: next ?? (template.id === "blank" ? angle : angle === "hero" ? "right" : "hero"), layout: shots[0]?.layout ?? "single" };
  }, [template]);
  const amount = template.media === 1 ? "" : ` Best with ${String(template.media)}.`;
  return (
    <li>
      <Tile
        className="aspect-video"
        disabled={disabled}
        label={`${template.name}. ${template.description}${amount}`}
        preview={<TemplatePreview angle={preview.angle} cover={cover} hoverAngle={preview.next} layout={preview.layout} />}
        onClick={onChoose}
      />
      <TemplateText description={template.description + amount} name={template.name} />
    </li>
  );
}

const previewCards: Record<MotionLayout, number> = { single: 1, pair: 2, trio: 3, stack: 3, wall: 6 };
const previewGrid: Record<MotionLayout, string> = {
  single: "", pair: "grid-cols-2 gap-2 px-3", trio: "grid-cols-3 gap-1.5 px-3", stack: "", wall: "grid-cols-3 gap-1.5 px-2",
};
const stackOffsets = ["-translate-y-3 scale-90 opacity-40", "-translate-y-1.5 scale-95 opacity-70", ""] as const;

function TemplatePreview({ angle, hoverAngle, layout, cover }: { angle: MotionAngle; hoverAngle: MotionAngle; layout: MotionLayout; cover: string | null }): React.JSX.Element {
  const cards = Array.from({ length: previewCards[layout] }, (_, index) => index);
  if (layout === "stack") {
    return (
      <span className={poseStage}>
        {cards.map((index) => (
          <span className={`col-start-1 row-start-1 grid size-full place-items-center ${stackOffsets[index] ?? ""}`} key={index}>
            <PoseCard angle={angle} hoverAngle={hoverAngle} url={cover} />
          </span>
        ))}
      </span>
    );
  }
  const className = layout === "single" ? "h-3/5 aspect-[1.5]" : "aspect-[1.4] w-full";
  return (
    <span className={`${poseStage} ${previewGrid[layout]}`}>
      {cards.map((index) => <PoseCard angle={angle} className={className} hoverAngle={hoverAngle} key={index} url={cover} />)}
    </span>
  );
}
