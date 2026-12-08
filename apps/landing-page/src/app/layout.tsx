import type { Metadata } from "next";
import { jakarta } from "./fonts";
import "./globals.css";

const TITLE = "CapKit: Capture. Record. Showcase.";
const DESCRIPTION =
  "CapKit is the Capture Kit for Windows 11. Snap anything with one shortcut, mark it up on screen, draw live during calls, record with auto zoom and polish it in Studio. No account, no uploads, no bloat.";

export const metadata: Metadata = {
  title: TITLE,
  description: DESCRIPTION,
  metadataBase: new URL("https://snaphub.app"),
  openGraph: { title: TITLE, description: DESCRIPTION, type: "website" },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>): React.JSX.Element {
  return (
    <html lang="en" className={`${jakarta.variable} h-full`}>
      <body className="flex min-h-full flex-col bg-v2-bg text-v2-text antialiased">
        {children}
      </body>
    </html>
  );
}
