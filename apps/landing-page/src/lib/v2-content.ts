import type { IconName } from "@/components/v2/Icon";
import type { Feature } from "@/components/v2/visuals/FeatureVisual";

/** Copy for /v2, transcribed from the Framer page. */

export const NAV_LINKS = [
  { label: "Kit", href: "#kit" },
  { label: "Record", href: "#record" },
  { label: "Studio", href: "#studio" },
  { label: "AI agents", href: "#agents" },
] as const;

type KitTool = {
  title: string;
  icon: IconName;
  keys: readonly string[];
  body: string;
  /** Tailwind span classes for the 6-column desktop and 2-column tablet grids. */
  spanClassName: string;
};

export const KIT_TOOLS: readonly KitTool[] = [
  { title: "Capture", icon: "crop", keys: ["Alt", "Shift", "S"], body: "Freeze the screen, snap any window, button or region, and edit it right there.", spanClassName: "desktop:col-span-2" },
  { title: "Draw", icon: "penTool", keys: ["Alt", "Shift", "A"], body: "Draw, point and spotlight over your live screen during demos, calls and lessons.", spanClassName: "desktop:col-span-2" },
  { title: "Record", icon: "video", keys: ["Alt", "Shift", "R"], body: "Record with system audio, mic and webcam. Auto zoom does most of the editing.", spanClassName: "desktop:col-span-2" },
  { title: "Studio", icon: "paintBrush", keys: [], body: "Backgrounds, frames and tilt for screenshots and recordings. Post-ready in seconds.", spanClassName: "desktop:col-span-3" },
  { title: "AI handoff", icon: "cursorPointer", keys: ["Alt", "Shift", "C"], body: "Point at elements on a web page and hand your AI agent exactly what to change. Beta.", spanClassName: "tablet:col-span-2 desktop:col-span-3" },
];

type WorkflowStep = { number: string; title: string; body: string; keys: readonly string[] };

export const WORKFLOW_STEPS: readonly WorkflowStep[] = [
  { number: "01", title: "Shortcut", body: "Press anywhere. The screen under your cursor freezes instantly.", keys: ["Alt", "Shift", "S"] },
  { number: "02", title: "Select", body: "Snap to a window, a panel or a single control, or drag a region.", keys: [] },
  { number: "03", title: "Edit in place", body: "Arrows, steps, highlights and redaction right on the frozen frame.", keys: [] },
  { number: "04", title: "Finish", body: "Copy, save, or both, with one key.", keys: ["C", "A", "S"] },
  { number: "05", title: "Back to work", body: "The overlay disappears. Your clipboard has the result.", keys: ["Esc"] },
];

type FeatureCard = { feature: Feature; title: string; body: string; spanClassName: string };

export const FEATURE_CARDS: readonly FeatureCard[] = [
  { feature: "selection", title: "Snaps to anything", body: "Hover a window, a panel or a single button and CapKit snaps to it. Or drag any region with live dimensions and a pixel magnifier.", spanClassName: "tablet:col-span-2" },
  { feature: "redact", title: "Redaction you can’t undo", body: "Blur, pixelate or black out secrets. CapKit flattens them into the pixels, so nobody can peel them back.", spanClassName: "" },
  { feature: "edit", title: "Edit where you captured", body: "Arrows, numbered steps, highlights, spotlight, sketchy shapes and text, drawn straight on the frozen screen. Full undo.", spanClassName: "" },
  { feature: "pin", title: "Pin it on top", body: "Float a capture above every window while you work. Move, resize, rotate, fade or lock it.", spanClassName: "" },
  { feature: "scroll", title: "Whole pages, one capture", body: "Scroll automatically or by hand. CapKit stitches the frames and handles sticky headers.", spanClassName: "" },
  { feature: "draw", title: "Draw on your live screen", body: "Pen, arrows, spotlight, magnifier and a laser pointer that fades, for demos, calls and teaching. Alt+Shift+A.", spanClassName: "" },
  { feature: "ocr", title: "Copy text, catch secrets", body: "Pull text from any capture with on-device Windows OCR, and spot API keys, card numbers and emails before you share.", spanClassName: "desktop:col-span-2" },
];

type Point = { title: string; icon: IconName; body: string };

export const RECORD_POINTS: readonly Point[] = [
  { title: "Auto zoom on clicks", icon: "zoomInArea", body: "Every click becomes a smooth zoom. Keep it, tweak the keyframes or turn it off." },
  { title: "A calmer cursor", icon: "cursor", body: "Shaky mouse paths come out smooth and deliberate, without re-recording." },
  { title: "Webcam as its own layer", icon: "cameraVideo", body: "Recorded separately, so you can move it and crop it to a circle, square or rounded shape later." },
  { title: "System audio and mic", icon: "mic", body: "Separate tracks with device choice, at up to your monitor’s refresh rate." },
  { title: "Shortcut labels", icon: "keyboard", body: "Show the shortcuts you press and your clicks. What you type is never recorded." },
  { title: "Exports that fit", icon: "download", body: "MP4 or GIF, with Under 25 MB and Under 10 MB targets for chat, email and docs." },
];

export const STUDIO_CHECKLIST = [
  "Wallpapers, gradients and custom backgrounds",
  "Padding, rounded corners and soft shadows",
  "Browser, glass and device frames",
  "Tilt, perspective, titles and notes",
  "The same look on your screen recordings",
] as const;

export const AGENT_POINTS: readonly Point[] = [
  { title: "Pick and comment", icon: "cursorPointer", body: "Click elements, add a note to each and copy them all at once. Alt+Shift+C, the popup or right-click." },
  { title: "Page notes", icon: "copy", body: "Pin numbered notes on a capture and copy Markdown plus a screenshot, ready for a teammate or an agent." },
  { title: "Redact before you paste", icon: "shield", body: "Find sensitive text spots keys, tokens and emails so you can black them out before anything leaves your screen." },
];

type CompareColumn = {
  title: string;
  isCapKit: boolean;
  rows: readonly { text: string; isIncluded: boolean }[];
};

export const COMPARE_COLUMNS: readonly CompareColumn[] = [
  {
    title: "Built-in snipping",
    isCapKit: false,
    rows: [
      { text: "Instant and already installed", isIncluded: true },
      { text: "Basic pen, highlighter and crop", isIncluded: true },
      { text: "No pinning or drawing on your live screen", isIncluded: false },
      { text: "No auto-zoom recording or mockup studio", isIncluded: false },
    ],
  },
  {
    title: "Heavyweight suites",
    isCapKit: false,
    rows: [
      { text: "Deep editing and recording", isIncluded: true },
      { text: "Editor windows, menus and settings to learn", isIncluded: false },
      { text: "Often subscriptions, accounts or cloud uploads", isIncluded: false },
      { text: "Heavy to keep running all day", isIncluded: false },
    ],
  },
  {
    title: "CapKit",
    isCapKit: true,
    rows: [
      { text: "Edits in place, no editor window", isIncluded: true },
      { text: "Capture, draw, record and showcase in one app", isIncluded: true },
      { text: "No account, no uploads, no telemetry", isIncluded: true },
      { text: "Near-zero CPU while it waits", isIncluded: true },
    ],
  },
];

export const STATS = [
  { value: "0%", label: "Idle CPU", body: "No polling loops while it waits." },
  { value: "~33 MB", label: "Idle memory", body: "Working set of the resident process." },
] as const;

export const PRIVACY_POINTS: readonly Point[] = [
  { title: "No account", icon: "noAccount", body: "Install and press the shortcut. There is nothing to sign up for." },
  { title: "No cloud", icon: "noCloud", body: "Files stay on your disk, in Pictures\\CapKit and Videos\\CapKit." },
  { title: "No telemetry", icon: "noTelemetry", body: "Nothing is sent anywhere. CapKit works fully offline." },
];

export const SHORTCUTS = [
  { action: "Capture", keys: ["Alt", "Shift", "S"] },
  { action: "Capture and copy", keys: ["Alt", "Shift", "C"] },
  { action: "Capture and save", keys: ["Alt", "Shift", "D"] },
  { action: "Screen Draw", keys: ["Alt", "Shift", "A"] },
  { action: "Start recording", keys: ["Alt", "Shift", "R"] },
  { action: "Copy", keys: ["C"] },
  { action: "Copy and save", keys: ["A"] },
  { action: "Save", keys: ["S"] },
  { action: "Cancel", keys: ["Esc"] },
] as const;

export const FAQS = [
  { question: "Is CapKit free?", answer: "Yes, CapKit is free to download. The everyday core needs no account and adds no watermark. Paid extras may come later, and the free core will stay useful." },
  { question: "Does CapKit upload my screenshots?", answer: "No. Capturing, editing, recording and exporting all happen on your PC. There’s no account, no cloud and no telemetry." },
  { question: "Why does Windows show a SmartScreen warning?", answer: "The installer isn’t code-signed yet, so Windows may say it protected your PC. Choose More info, then Run anyway. Every release ships with a SHA-256 checksum so you can verify the download." },
  { question: "Which systems does it run on?", answer: "Windows 11 with WebView2, which current Windows already includes. macOS, Ubuntu and Fedora are planned." },
  { question: "How is it different from the Snipping Tool?", answer: "It’s just as quick, but you edit right on the frozen screen, redact for real, capture scrolling pages, pin captures, draw on your live screen, record with auto zoom and polish it all in Studio." },
  { question: "Do I need admin rights?", answer: "No. CapKit installs for your user account only, and it updates itself only when you click Install." },
] as const;

export const FOOTER_LINKS = [
  { label: "Changelog", href: "https://github.com/imnakul/snaphub/blob/master/CHANGELOG-PUBLIC.md" },
  { label: "Privacy", href: "https://github.com/imnakul/snaphub/blob/master/PRIVACY.md" },
  { label: "GitHub", href: "https://github.com/imnakul/snaphub" },
] as const;
