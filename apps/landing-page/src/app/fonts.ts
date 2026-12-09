import { Geist, Plus_Jakarta_Sans } from "next/font/google";
import localFont from "next/font/local";

/** Body copy (`font-sans`). */
export const jakarta = Plus_Jakarta_Sans({
  variable: "--font-jakarta",
  subsets: ["latin"],
  weight: ["200", "300", "400", "500", "600", "700", "800"],
  display: "swap",
});

/** Headings and UI labels (`font-geist`). */
export const geist = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
  weight: ["500", "600"],
  display: "swap",
});

/**
 * Plus Jakarta Sans draws mixed-case text about 0.08em below the centre of its line box.
 * This alias of the same variable font rebalances ascent and descent so text inside the
 * demo pills, keycaps and buttons sits optically centred, matching the Framer page.
 */
export const pjsOptical = localFont({
  src: "./fonts/PlusJakartaSans-Optical.woff2",
  variable: "--font-pjs-optical",
  weight: "200 800",
  style: "normal",
  display: "swap",
  declarations: [
    { prop: "ascent-override", value: "98%" },
    { prop: "descent-override", value: "28%" },
  ],
});
