/** Tailwind class sets mirroring the Framer /v2 text presets (phone, then tablet:, then desktop:). */
export const TEXT = {
  display:
    "font-geist text-[42px] font-semibold leading-[1.02] tracking-[-0.045em] text-v2-text tablet:text-[58px] desktop:text-[76px]",
  heading2:
    "font-geist text-[32px] font-semibold leading-[1.06] tracking-[-0.04em] text-v2-text tablet:text-[42px] desktop:text-[52px]",
  heading3: "font-geist text-[18px] font-medium leading-[1.3] tracking-[-0.015em] text-v2-text",
  stat: "font-geist text-[36px] font-medium leading-none tracking-[-0.04em] text-v2-text tablet:text-[40px] desktop:text-[44px]",
  lead: "text-[17px] leading-[1.6] tracking-[-0.005em] text-v2-muted tablet:text-[18px] desktop:text-[19px]",
  body: "text-[15px] leading-[1.6] tracking-[-0.02em] text-v2-muted",
  eyebrow: "text-[12px] font-semibold uppercase leading-[1.2] tracking-[0.14em] text-v2-accent",
  small: "text-[13px] font-medium leading-[1.5] tracking-[-0.02em] text-v2-dim",
  uiLabel: "text-[14px] font-semibold leading-[1.2] tracking-[-0.02em] text-v2-text",
} as const;

export const FOCUS_RING =
  "outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-v2-accent";

/** Accent for props that take a colour string; resolves through the Personalise override. */
export const ACCENT = "var(--token-e8nrHowCo, #E2774F)";

export const DOWNLOAD_URL = "https://github.com/imnakul/Capkit/releases/latest";
