import { useEffect, useRef } from "react";
import cafe from "../../../assets/mockupPhotos/photo-cafe.jpg";
import coffee from "../../../assets/mockupPhotos/photo-coffee.jpg";
import desk from "../../../assets/mockupPhotos/photo-desk.jpg";
import marble from "../../../assets/mockupPhotos/photo-marble.jpg";
import pink from "../../../assets/mockupPhotos/photo-pink.jpg";
import walnut from "../../../assets/mockupPhotos/photo-walnut.jpg";
import yellow from "../../../assets/mockupPhotos/photo-yellow.jpg";
import { mockupPhotos, type MockupPhoto } from "../../../domain/mockupPacks";
import type { FrameSettings } from "../../../domain/showcase";
import { cancelPack, downloadPack, packState, removePack, usePacks, type PackState } from "../../../lib/mockupPacks";
import { Cancel, Delete, Download } from "../../icons";
import { Button } from "../../ui/Button";
import { ControlLabel, Hint } from "../../ui/fields";
import { IconButton } from "../../ui/IconButton";
import { Notice } from "../../ui/Notice";
import { Tile } from "../../ui/Tile";

const thumbnails: Readonly<Record<string, string>> = {
  "photo-cafe": cafe,
  "photo-coffee": coffee,
  "photo-desk": desk,
  "photo-marble": marble,
  "photo-pink": pink,
  "photo-walnut": walnut,
  "photo-yellow": yellow,
};

const corner = "surface-floating absolute right-1 top-1";

type MockupPhotosProps = {
  frame: FrameSettings;
  activeId: string | null;
  onUse: (photo: MockupPhoto, path: string) => void;
  /** The photo in use was deleted from this computer. */
  onRemoved: () => void;
};

/** Photos of real devices. Each one is downloaded the first time it is used. */
export function MockupPhotos({ frame, activeId, onUse, onRemoved }: MockupPhotosProps): React.JSX.Element {
  const packs = usePacks();
  const latest = useRef({ frame, activeId, onUse, onRemoved });
  useEffect(() => { latest.current = { frame, activeId, onUse, onRemoved }; });
  /** The photo to put in the design once it has arrived. */
  const wanted = useRef<string | null>(null);
  useEffect(() => (): void => { wanted.current = null; }, []);

  async function use(photo: MockupPhoto): Promise<void> {
    wanted.current = photo.id;
    const { path } = packState(packs, photo.id);
    if (path !== null) { if (activeId !== photo.id) onUse(photo, path); return; }
    const downloaded = await downloadPack(photo.id);
    // Something else may have been chosen while it was on its way.
    const now = latest.current;
    if (downloaded !== null && wanted.current === photo.id && now.frame.device === frame.device && now.frame.mockup === frame.mockup) now.onUse(photo, downloaded);
  }

  async function remove(photo: MockupPhoto): Promise<void> {
    if (await removePack(photo.id) && latest.current.activeId === photo.id) latest.current.onRemoved();
  }

  const failed = mockupPhotos.find((photo) => packState(packs, photo.id).error !== null) ?? null;
  return (
    <div className="space-y-2">
      <ControlLabel label="Photo mockups" />
      <div aria-label="Photo mockups" className="grid grid-cols-3 gap-2" role="group">
        {mockupPhotos.map((photo) => (
          <PhotoTile
            active={activeId === photo.id}
            key={photo.id}
            photo={photo}
            state={packState(packs, photo.id)}
            onRemove={() => void remove(photo)}
            onUse={() => void use(photo)}
          />
        ))}
      </div>
      {failed === null ? null : (
        <Notice
          action={packState(packs, failed.id).path === null ? <Button onClick={() => void use(failed)}>Try again</Button> : undefined}
          tone="danger"
        >
          {failed.name}: {packState(packs, failed.id).error}
        </Notice>
      )}
      <Hint>Photos from Burst by Shopify, free to use. Each one is downloaded once, when you choose it.</Hint>
    </div>
  );
}

type PhotoTileProps = {
  photo: MockupPhoto;
  state: PackState;
  active: boolean;
  onUse: () => void;
  onRemove: () => void;
};

function PhotoTile({ photo, state: { path, percent }, active, onUse, onRemove }: PhotoTileProps): React.JSX.Element {
  const size = `${photo.megabytes.toFixed(1)} MB`;
  return (
    <div className="group/mockup relative min-w-0">
      <Tile
        active={active}
        caption={percent === null ? photo.name : `${String(Math.round(percent))}%`}
        className="aspect-[1.1]"
        label={path === null ? `Download and use ${photo.name}, ${size}` : `Use the photo ${photo.name}`}
        preview={(
          <img
            alt=""
            className={`transition-control size-full object-cover ${percent === null ? "" : "opacity-45"}`}
            draggable={false}
            loading="lazy"
            src={thumbnails[photo.id]}
          />
        )}
        title={path === null ? `${photo.name} · ${size} download · Photo by ${photo.author}` : `${photo.name} · Photo by ${photo.author}`}
        onClick={onUse}
      />
      {percent !== null ? (
        <>
          <span
            aria-label={`Downloading ${photo.name}`}
            aria-valuemax={100}
            aria-valuemin={0}
            aria-valuenow={Math.round(percent)}
            className="pointer-events-none absolute inset-x-2 top-1/2 h-1 overflow-hidden rounded-full bg-content/15"
            role="progressbar"
          >
            <span className="transition-movement block size-full origin-left bg-accent" style={{ transform: `scaleX(${String(percent / 100)})` }} />
          </span>
          <IconButton className={corner} label={`Cancel downloading ${photo.name}`} onClick={() => cancelPack(photo.id)}>
            <Cancel aria-hidden="true" size={11} />
          </IconButton>
        </>
      ) : path === null ? (
        <span aria-hidden="true" className={`${corner} pointer-events-none grid size-5 place-items-center rounded-inner text-content/60`}>
          <Download size={11} />
        </span>
      ) : (
        <IconButton
          className={`${corner} opacity-0 focus-visible:opacity-100 group-hover/mockup:opacity-100`}
          label={`Delete the download of ${photo.name}`}
          onClick={onRemove}
        >
          <Delete aria-hidden="true" size={11} />
        </IconButton>
      )}
    </div>
  );
}
