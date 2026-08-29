import { HomeContent } from "./home-content"
import type { Metadata } from "next"
import { safeJsonLd } from "@/lib/utils"

export const metadata: Metadata = { title: "Forest Shop", alternates: { canonical: "/" } }

export default function HomePage() {
  const jsonLd = {
    "@context": "https://schema.org",
    "@type": "WebSite",
    name: "Forest Shop",
  }

  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: safeJsonLd(jsonLd) }}
      />
      <HomeContent />
    </>
  )
}
