import { FOOTER_LINKS } from "@/lib/v2-content";
import { FOCUS_RING, TEXT } from "./typography";

export function Footer(): React.JSX.Element {
  return (
    <footer className="flex w-full max-w-[1200px] flex-col items-start gap-4 px-5 py-7 shadow-[inset_0_1px_0_rgba(255,255,255,0.08),inset_1px_0_0_rgba(255,255,255,0.08),inset_-1px_0_0_rgba(255,255,255,0.08)] tablet:flex-row tablet:items-center tablet:justify-between tablet:px-10 desktop:px-16 desktop:py-8">
      <p className={TEXT.small}>© 2026 CapKit</p>
      <ul className="flex items-center gap-6">
        {FOOTER_LINKS.map((link) => (
          <li key={link.href}>
            <a
              href={link.href}
              target="_blank"
              rel="noopener noreferrer"
              className={`${TEXT.small} rounded-sm transition-colors duration-200 ease-out hover:text-v2-text ${FOCUS_RING}`}
            >
              {link.label}
            </a>
          </li>
        ))}
      </ul>
    </footer>
  );
}
