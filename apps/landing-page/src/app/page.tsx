import { AccentFavicon } from "@/components/v2/AccentFavicon";
import { Footer } from "@/components/v2/Footer";
import { Nav } from "@/components/v2/Nav";
import { Agents } from "@/components/v2/sections/Agents";
import { Compare } from "@/components/v2/sections/Compare";
import { Faq } from "@/components/v2/sections/Faq";
import { Features } from "@/components/v2/sections/Features";
import { FinalCta } from "@/components/v2/sections/FinalCta";
import { Hero } from "@/components/v2/sections/Hero";
import { Kit } from "@/components/v2/sections/Kit";
import { Performance } from "@/components/v2/sections/Performance";
import { Personalise } from "@/components/v2/sections/Personalise";
import { Privacy } from "@/components/v2/sections/Privacy";
import { Record } from "@/components/v2/sections/Record";
import { Shortcuts } from "@/components/v2/sections/Shortcuts";
import { Studio } from "@/components/v2/sections/Studio";
import { StructuredData } from "@/components/v2/StructuredData";
import { Workflow } from "@/components/v2/sections/Workflow";
import { geist, pjsOptical } from "./fonts";


export default function HomePage(): React.JSX.Element {
  return (
    <div
      className={`v2-theme ${geist.variable} ${pjsOptical.variable} flex min-h-screen w-full flex-col items-center bg-v2-bg font-sans text-v2-text`}
    >
      <StructuredData />
      <AccentFavicon />
      <Nav />
      <main className="w-full max-w-[1200px] shadow-[inset_1px_0_0_rgba(255,255,255,0.08),inset_-1px_0_0_rgba(255,255,255,0.08)]">
        <Hero />
        <Kit />
        <Workflow />
        <Features />
        <Record />
        <Studio />
        <Agents />
        <Personalise />
        <Compare />
        <Performance />
        <Privacy />
        <Shortcuts />
        <Faq />
        <FinalCta />
      </main>
      <Footer />
    </div>
  );
}
