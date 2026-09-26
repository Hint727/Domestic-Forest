"use client"

import Link from "next/link"
import { ArrowLeft, SearchX } from "lucide-react"
import { useLocale } from "@/lib/context"

export default function NotFound() {
  const { t } = useLocale()

  return (
    <div className="relative flex min-h-screen flex-col items-center justify-center overflow-hidden bg-background px-4">
      <div className="absolute inset-0 bg-[radial-gradient(circle_at_center,hsl(var(--primary)/.09),transparent_30rem)]" />
      <div className="relative w-full max-w-lg rounded-3xl border border-border/70 bg-card/90 p-8 text-center shadow-xl backdrop-blur sm:p-12">
        <span className="mx-auto flex h-16 w-16 items-center justify-center rounded-2xl bg-primary/10 text-primary"><SearchX className="h-8 w-8" /></span>
        <p className="mt-5 text-7xl font-black tracking-tighter text-primary">404</p>
        <h1 className="mt-3 text-2xl font-bold tracking-tight text-foreground">{t("notFound.title")}</h1>
        <p className="mx-auto mt-2 max-w-sm text-sm leading-6 text-muted-foreground">
          {t("notFound.desc")}
        </p>
        <Link
          href="/"
          className="scheme-glow mt-7 inline-flex h-11 items-center gap-2 rounded-xl bg-primary px-5 text-sm font-semibold text-primary-foreground transition-colors hover:bg-primary/90"
        >
          <ArrowLeft className="h-4 w-4" />
          {t("notFound.goHome")}
        </Link>
      </div>
    </div>
  )
}
