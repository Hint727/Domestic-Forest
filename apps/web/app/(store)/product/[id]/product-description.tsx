"use client"

import { useRef, useState } from "react"
import { Languages, LoaderCircle, RotateCcw } from "lucide-react"
import ReactMarkdown from "react-markdown"
import rehypeRaw from "rehype-raw"
import rehypeSanitize from "rehype-sanitize"
import { toast } from "sonner"
import { useLocale } from "@/lib/context"
import type { ProductDetail } from "@/types"

type TranslationAvailability = "unavailable" | "downloadable" | "downloading" | "available"
type BrowserTranslator = {
  translate: (input: string) => Promise<string>
  destroy?: () => void
}
type TranslationMonitor = {
  addEventListener: (type: "downloadprogress", listener: (event: { loaded: number }) => void) => void
}
type TranslatorFactory = {
  availability: (options: { sourceLanguage: string; targetLanguage: string }) => Promise<TranslationAvailability>
  create: (options: {
    sourceLanguage: string
    targetLanguage: string
    monitor?: (monitor: TranslationMonitor) => void
  }) => Promise<BrowserTranslator>
}

declare global {
  interface Window {
    Translator?: TranslatorFactory
  }
}

export function ProductDescription({ product }: { product: ProductDetail }) {
  const { t } = useLocale()
  const contentRef = useRef<HTMLDivElement>(null)
  const originalTextRef = useRef<Array<{ node: Text; value: string }>>([])
  const [translationState, setTranslationState] = useState<"idle" | "translating" | "translated">("idle")
  const [translationProgress, setTranslationProgress] = useState(0)

  const restoreOriginal = () => {
    for (const item of originalTextRef.current) {
      if (item.node.isConnected) item.node.nodeValue = item.value
    }
    originalTextRef.current = []
    setTranslationState("idle")
    setTranslationProgress(0)
  }

  const translateToChinese = async () => {
    const factory = window.Translator
    if (!factory) {
      toast.error("当前浏览器暂不支持网页本地翻译，请使用最新版 Chrome 或 Edge")
      return
    }

    const root = contentRef.current
    if (!root) return
    setTranslationState("translating")
    setTranslationProgress(0)

    let translator: BrowserTranslator | null = null
    try {
      const options = { sourceLanguage: "en", targetLanguage: "zh" }
      const availability = await factory.availability(options)
      if (availability === "unavailable") throw new Error("当前设备没有可用的中英文翻译模型")

      translator = await factory.create({
        ...options,
        monitor(monitor) {
          monitor.addEventListener("downloadprogress", event => {
            setTranslationProgress(Math.round(event.loaded * 100))
          })
        },
      })

      const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
      const originals: Array<{ node: Text; value: string }> = []
      let current = walker.nextNode()
      while (current) {
        const node = current as Text
        const value = node.nodeValue || ""
        const parent = node.parentElement
        if (
          value.trim().length > 1 &&
          /[A-Za-z]{2,}/.test(value) &&
          !parent?.closest("code, pre, script, style")
        ) originals.push({ node, value })
        current = walker.nextNode()
      }

      if (originals.length === 0) {
        setTranslationState("idle")
        toast.info("当前详情中没有需要翻译的英文内容")
        return
      }

      originalTextRef.current = originals
      for (let index = 0; index < originals.length; index += 1) {
        const item = originals[index]
        item.node.nodeValue = await translator.translate(item.value)
        setTranslationProgress(Math.round(((index + 1) / originals.length) * 100))
      }
      setTranslationState("translated")
      toast.success("商品详情已翻译为中文")
    } catch (error) {
      for (const item of originalTextRef.current) {
        if (item.node.isConnected) item.node.nodeValue = item.value
      }
      originalTextRef.current = []
      setTranslationState("idle")
      setTranslationProgress(0)
      toast.error(error instanceof Error ? error.message : "翻译失败，请稍后重试")
    } finally {
      translator?.destroy?.()
    }
  }

  return (
    <section className="mt-4 rounded-2xl border border-border bg-card p-5 shadow-sm sm:p-7">
      <div className="mb-6 flex items-center gap-2 border-b border-border pb-4">
        <svg className="h-5 w-5 text-primary" fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
        </svg>
        <h2 className="text-lg font-bold text-foreground">
          {t("product.description")}
        </h2>
        {product.detail_md && (
          <button
            type="button"
            onClick={translationState === "translated" ? restoreOriginal : translateToChinese}
            disabled={translationState === "translating"}
            className="ml-auto inline-flex h-9 items-center gap-2 rounded-lg border border-input bg-background px-3 text-sm font-medium text-foreground transition-colors hover:bg-accent disabled:cursor-wait disabled:opacity-60"
          >
            {translationState === "translating" ? (
              <><LoaderCircle className="h-4 w-4 animate-spin" />{translationProgress > 0 ? `翻译中 ${translationProgress}%` : "准备翻译…"}</>
            ) : translationState === "translated" ? (
              <><RotateCcw className="h-4 w-4" />查看原文</>
            ) : (
              <><Languages className="h-4 w-4" />翻译为中文</>
            )}
          </button>
        )}
      </div>

      {product.detail_md ? (
        <div ref={contentRef} className="prose prose-sm max-w-none text-muted-foreground dark:prose-invert">
          <ReactMarkdown
            rehypePlugins={[rehypeRaw, rehypeSanitize]}
            components={{
              a: ({ href, children, ...props }) => (
                <a
                  {...props}
                  href={href}
                  target="_blank"
                  rel="nofollow noopener noreferrer"
                >
                  {children}
                </a>
              ),
            }}
          >
            {product.detail_md}
          </ReactMarkdown>
        </div>
      ) : (
        <p className="text-sm text-muted-foreground">{product.description}</p>
      )}
    </section>
  )
}
