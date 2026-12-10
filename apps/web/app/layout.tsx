import React from "react"
import type { Metadata } from "next"
import { Inter } from "next/font/google"
import { Toaster } from "@/components/ui/sonner"
import { AppProviders } from "@/lib/context"
import { getSiteConfig } from "@/services/api-server"
import { ThemeScript } from "./theme-script"
import { DynamicFavicon } from "@/components/dynamic-favicon"
import "./globals.css"

const inter = Inter({ subsets: ["latin"], variable: "--font-inter" })

export async function generateMetadata(): Promise<Metadata> {
  const config = await getSiteConfig().catch(() => null)
  const siteName = config?.site_name || "Forest Shop"
  const iconUrl = config?.logo_url || config?.favicon_url
  return {
    metadataBase: new URL(process.env.NEXT_PUBLIC_BASE_URL || "http://localhost:3000"),
    title: {
      template: `%s | ${siteName}`,
      default: `${siteName} - Auto Card Delivery`,
    },
    description: config?.site_description || "Automated virtual goods card delivery platform",
    robots: { index: true, follow: true },
    icons: iconUrl ? { icon: [{ url: iconUrl }] } : undefined,
    openGraph: {
      type: "website",
      locale: "zh_CN",
      siteName,
    },
    twitter: {
      card: "summary_large_image",
    },
  }
}

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode
}>) {
  return (
    <html lang="zh" suppressHydrationWarning>
      <head>
        <ThemeScript />
      </head>
      <body className={`${inter.variable} font-sans antialiased`} suppressHydrationWarning>
        <AppProviders>
          <DynamicFavicon />
          {children}
          <Toaster position="top-center" richColors />
        </AppProviders>
      </body>
    </html>
  )
}
