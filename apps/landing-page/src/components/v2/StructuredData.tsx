import { FAQS } from "@/lib/v2-content";
import { SITE_DESCRIPTION, SITE_NAME, SITE_URL, SOURCE_URL } from "@/lib/site";
import { DOWNLOAD_URL } from "./typography";

/**
 * schema.org JSON-LD for search engines: the app itself and the FAQ shown on the page.
 * Every value is a build-time constant from this repo, and `<` is escaped as the
 * Next.js JSON-LD guide recommends, so the inline script cannot be broken out of.
 */
export function StructuredData(): React.JSX.Element {
  const graph = {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "WebSite",
        "@id": `${SITE_URL}/#website`,
        url: SITE_URL,
        name: SITE_NAME,
        description: SITE_DESCRIPTION,
        inLanguage: "en",
      },
      {
        "@type": "SoftwareApplication",
        "@id": `${SITE_URL}/#app`,
        name: SITE_NAME,
        description: SITE_DESCRIPTION,
        url: SITE_URL,
        image: `${SITE_URL}/opengraph-image`,
        applicationCategory: "MultimediaApplication",
        operatingSystem: "Windows 11",
        downloadUrl: DOWNLOAD_URL,
        installUrl: DOWNLOAD_URL,
        sameAs: [SOURCE_URL],
        offers: { "@type": "Offer", price: "0", priceCurrency: "USD" },
      },
      {
        "@type": "FAQPage",
        "@id": `${SITE_URL}/#faq`,
        mainEntity: FAQS.map((faq) => ({
          "@type": "Question",
          name: faq.question,
          acceptedAnswer: { "@type": "Answer", text: faq.answer },
        })),
      },
    ],
  };

  return (
    <script
      type="application/ld+json"
      dangerouslySetInnerHTML={{ __html: JSON.stringify(graph).replace(/</g, "\\u003c") }}
    />
  );
}
