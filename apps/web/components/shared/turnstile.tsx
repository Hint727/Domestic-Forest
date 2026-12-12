"use client"

import { useEffect, useRef, useCallback, useState } from "react"
import { useSiteConfig, useTheme } from "@/lib/context"

const TURNSTILE_SCRIPT_URL = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit"

interface TurnstileProps {
  scene?: "login" | "register" | "order" | "query" | "deliver" | "refresh" | "txid"
  siteKey?: string
  resetKey?: number
  showRetry?: boolean
  /** 获取 token 后的回调 */
  onSuccess: (token: string) => void
  /** 验证失败/过期的回调 */
  onError?: () => void
  /** 组件 className */
  className?: string
}

// 全局脚本加载状态
let scriptPromise: Promise<void> | null = null
function loadScript(): Promise<void> {
  if ((window as unknown as {turnstile?:unknown}).turnstile) return Promise.resolve()
  if (scriptPromise) return scriptPromise
  scriptPromise = new Promise<void>((resolve,reject) => {
    const script = document.createElement("script")
    script.src = TURNSTILE_SCRIPT_URL; script.async = true
    const fail = () => { clearTimeout(timeout); script.remove(); scriptPromise = null; reject(new Error("Turnstile script failed")) }
    const timeout = setTimeout(fail, 12000)
    script.onload = () => { if((window as unknown as {turnstile?:unknown}).turnstile){clearTimeout(timeout);resolve()}else fail() }
    script.onerror = fail
    document.head.appendChild(script)
  })
  return scriptPromise
}

/**
 * Cloudflare Turnstile 组件（Managed 模式）
 *
 * 正常用户完全无感，可疑时自动出现复选框。
 * token 单次有效，提交失败后调用 reset() 获取新 token。
 */
export function Turnstile({ onSuccess, onError, className, scene, siteKey: serverSiteKey, resetKey = 0, showRetry = true }: TurnstileProps) {
  const containerRef = useRef<HTMLDivElement>(null)
  const widgetIdRef = useRef<string | null>(null)
  const [failed,setFailed] = useState(false)
  const [retryVersion,setRetryVersion] = useState(0)
  const { config } = useSiteConfig()
  const { resolvedTheme } = useTheme()
  // 从后端 /api/site/config 获取 site key（运行时读取，不依赖构建时环境变量）
  // turnstile_site_key 是后端动态注入的字段，不在 SiteConfig 接口定义中
  const settings = config as unknown as {turnstile_site_key?:string;turnstile_scenes?:Record<string,boolean>} | null
  const siteKey = serverSiteKey || (scene && settings?.turnstile_scenes?.[scene] === false ? undefined : settings?.turnstile_site_key)

  useEffect(() => {
    if (!siteKey || !containerRef.current) return

    let mounted = true
    setFailed(false)

    loadScript().then(() => {
      if (!mounted || !containerRef.current) return

      const turnstile = (window as unknown as Record<string, unknown>).turnstile as {
        render: (container: HTMLElement, options: Record<string, unknown>) => string
        reset: (widgetId: string) => void
        remove: (widgetId: string) => void
      } | undefined

      if (!turnstile) return

      // 防止重复渲染
      if (widgetIdRef.current) {
        try { turnstile.remove(widgetIdRef.current) } catch { /* ignore */ }
      }

      widgetIdRef.current = turnstile.render(containerRef.current!, {
        sitekey: siteKey,
        callback: (token: string) => { if(mounted){setFailed(false);onSuccess(token)} },
        "error-callback": () => { if(mounted){setFailed(true);onError?.()} },
        "expired-callback": () => { if(mounted){setFailed(true);onError?.()} },
        "timeout-callback": () => { if(mounted){setFailed(true);onError?.()} },
        retry: "never",
        "refresh-expired": "manual",
        "refresh-timeout": "manual",
        theme: resolvedTheme === "dark" ? "dark" : "light",
        size: "flexible",
      })
    }).catch(() => { if(mounted){setFailed(true);onError?.()} })

    return () => {
      mounted = false
      if (widgetIdRef.current) {
        try {
          const turnstile = (window as unknown as Record<string, unknown>).turnstile as {
            remove: (widgetId: string) => void
          } | undefined
          turnstile?.remove(widgetIdRef.current)
        } catch { /* ignore */ }
        widgetIdRef.current = null
      }
    }
  }, [siteKey, resolvedTheme, onSuccess, onError, resetKey, retryVersion])

  // 无 site key 时不渲染（Turnstile 未配置/关闭）
  if (!siteKey) return null

  return <div className={className}><div ref={containerRef}/>{failed && showRetry && <button type="button" onClick={()=>{setFailed(false);setRetryVersion(v=>v+1)}} className="mt-2 rounded-lg border px-3 py-2 text-xs text-muted-foreground">验证未完成，点击重试</button>}</div>
}

/** Form errors clear the proof; only an explicit submit/retry remounts this widget. */
export function useTurnstile() {
  const [turnstileToken,setTurnstileToken] = useState("")
  const [turnstileVersion,setTurnstileVersion] = useState(0)
  const handleTurnstileError = useCallback(()=>setTurnstileToken(""),[])
  const handleTurnstileReset = useCallback(()=>{setTurnstileToken("");setTurnstileVersion(v=>v+1)},[])
  return {turnstileToken,setTurnstileToken,turnstileReady:!!turnstileToken,turnstileVersion,handleTurnstileError,handleTurnstileReset}
}
