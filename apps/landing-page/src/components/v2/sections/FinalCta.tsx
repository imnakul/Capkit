import { ButtonLink } from "../Button";
import { Reveal } from "../Reveal";
import { ACCENT, DOWNLOAD_URL, TEXT } from "../typography";
import { Dither } from "../visuals/Dither";

export function FinalCta(): React.JSX.Element {
  return (
    <section
      aria-label="Download CapKit"
      className="relative overflow-hidden px-5 py-28 shadow-[inset_0_1px_0_rgba(255,255,255,0.08)] tablet:px-10 tablet:py-[136px] desktop:px-16 desktop:py-40"
    >
      <div className="pointer-events-none absolute inset-0">
        <Dither color={ACCENT} cell={4.5} intensity={0.95} speed={1} flip />
      </div>
      <Reveal className="relative flex flex-col items-center gap-7 text-center">
        <h2 className={TEXT.heading2}>
          <span className="block">Get the whole kit.</span>
          <span className="block text-v2-heading-muted">It’s smaller than you think.</span>
        </h2>
        <ButtonLink href={DOWNLOAD_URL} variant="primary" external>
          Download for Windows
        </ButtonLink>
        <p className={`${TEXT.small} max-w-[520px]`}>
          Free download for Windows 11. macOS, Ubuntu and Fedora are planned.
        </p>
      </Reveal>
    </section>
  );
}
