import { ButtonLink } from "../Button";
import { Reveal } from "../Reveal";
import { ACCENT, DOWNLOAD_URL, TEXT } from "../typography";
import { Dither } from "../visuals/Dither";
import { HeroDemo } from "../visuals/HeroDemo";

export function Hero(): React.JSX.Element {
  return (
    <header className="relative overflow-hidden px-5 pt-[72px] tablet:px-10 tablet:pt-24 desktop:px-16 desktop:pt-28">
      <div className="pointer-events-none absolute inset-x-0 -top-[70px] h-[640px] tablet:top-0 tablet:h-[820px]">
        <Dither color={ACCENT} cell={4.5} intensity={0.95} speed={1} flip={false} />
      </div>
      <Reveal trigger="mount" y={20} delay={0.05} className="relative flex flex-col items-center gap-7 text-center">
        <p className="flex items-center gap-2.5 rounded-full border border-v2-line bg-white/4 pt-1.5 pr-3.5 pb-2 pl-2.5">
          <span aria-hidden="true" className="size-1.5 rounded-full bg-v2-accent" />
          <span className={`${TEXT.small} text-v2-muted`}>CapKit = Capture Kit · for Windows 11</span>
        </p>
        <h1 className={`${TEXT.display} max-w-[1040px]`}>
          <span className="block">Capture. Record. Showcase.</span>
          <span className="block text-v2-heading-muted">One tiny kit for Windows.</span>
        </h1>
        <p className={`${TEXT.lead} max-w-[620px]`}>
          CapKit is the Capture Kit for Windows 11. Snap anything with one shortcut, mark it up right on screen, draw
          live during calls, record with auto zoom, and make it all look good before you post. No account, no uploads,
          no bloat.
        </p>
        <div className="flex flex-col items-center gap-2.5 pt-2 tablet:flex-row tablet:gap-3">
          <ButtonLink href={DOWNLOAD_URL} variant="primary" external>
            Download for Windows
          </ButtonLink>
          <ButtonLink href="#kit" variant="secondary">
            See what&apos;s in the kit
          </ButtonLink>
        </div>
        <p className={`${TEXT.small} w-full text-center tablet:w-auto`}>
          Free download · Windows 11 · 5.4 MB installer
        </p>
      </Reveal>
      <Reveal trigger="mount" y={40} scale={0.98} delay={0.25} className="relative pt-12 tablet:pt-14 desktop:pt-[72px]">
        <div className="h-[200px] tablet:h-[420px] desktop:h-[600px]">
          <HeroDemo accent={ACCENT} />
        </div>
      </Reveal>
    </header>
  );
}
