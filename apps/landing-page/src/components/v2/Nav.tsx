import Link from "next/link";
import { NAV_LINKS } from "@/lib/v2-content";
import { ButtonLink } from "./Button";
import { DOWNLOAD_URL, FOCUS_RING, TEXT } from "./typography";

export function Logo(): React.JSX.Element {
  return (
    <Link href="/v2" aria-label="CapKit home" className={`flex items-center gap-2.5 rounded-md ${FOCUS_RING}`}>
      <span aria-hidden="true" className="flex size-[22px] items-center justify-center rounded-[6px] bg-v2-accent">
        <span className="size-2 rounded-[2px] bg-v2-on-accent" />
      </span>
      <span className={TEXT.heading3}>CapKit</span>
    </Link>
  );
}

export function Nav(): React.JSX.Element {
  return (
    <nav
      aria-label="Main"
      className="sticky top-0 z-20 w-full bg-[rgba(24,25,29,0.72)] px-5 shadow-[inset_0_-1px_0_rgba(255,255,255,0.08)] backdrop-blur-[14px] tablet:px-10 desktop:px-8"
    >
      <div className="mx-auto flex h-16 w-full max-w-[1136px] items-center justify-between">
        <Logo />
        <ul className="hidden items-center gap-8 tablet:flex">
          {NAV_LINKS.map((link) => (
            <li key={link.href}>
              <a
                href={link.href}
                className={`${TEXT.uiLabel} rounded-sm text-v2-muted transition-colors duration-200 ease-out hover:text-v2-text ${FOCUS_RING}`}
              >
                {link.label}
              </a>
            </li>
          ))}
        </ul>
        <ButtonLink href={DOWNLOAD_URL} variant="primary" external>
          Download
        </ButtonLink>
      </div>
    </nav>
  );
}
