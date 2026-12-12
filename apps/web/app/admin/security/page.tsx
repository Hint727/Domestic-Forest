"use client"

import { useEffect, useState } from "react"
import { QRCodeSVG } from "qrcode.react"
import { CheckCircle2, KeyRound, Laptop, LogOut, Monitor, ShieldCheck } from "lucide-react"
import { toast } from "sonner"
import { adminSecurityApi } from "@/services/api"
import type { AdminSession } from "@/types"
import { PurchaseSafetyPanel } from "@/components/admin/purchase-safety"

export default function AdminSecurityPage() {
  const [status,setStatus]=useState({enabled:false,recovery_codes_remaining:0}),[setup,setSetup]=useState<{secret:string;otpauth_uri:string}|null>(null),[code,setCode]=useState(""),[recoveryCodes,setRecoveryCodes]=useState<string[]>([]),[sessions,setSessions]=useState<AdminSession[]>([]),[busy,setBusy]=useState(false)
  const load=async()=>{const [mfa,active]=await Promise.all([adminSecurityApi.getMfaStatus(),adminSecurityApi.getSessions()]);setStatus(mfa);setSessions(active)}
  useEffect(()=>{load().catch(()=>toast.error("安全设置加载失败"))},[])
  const begin=async()=>{setBusy(true);try{setSetup(await adminSecurityApi.setupMfa())}catch(e){toast.error(e instanceof Error?e.message:"无法创建两步验证")}finally{setBusy(false)}}
  const enable=async()=>{setBusy(true);try{const result=await adminSecurityApi.enableMfa(code);setRecoveryCodes(result.recovery_codes);setSetup(null);setCode("");await load();toast.success("两步验证已启用")}catch(e){toast.error(e instanceof Error?e.message:"验证码无效")}finally{setBusy(false)}}
  const disable=async()=>{setBusy(true);try{await adminSecurityApi.disableMfa(code);setCode("");await load();toast.success("两步验证已关闭")}catch(e){toast.error(e instanceof Error?e.message:"验证码无效")}finally{setBusy(false)}}
  const revoke=async()=>{setBusy(true);try{await adminSecurityApi.revokeOtherSessions();await load();toast.success("其他会话已退出")}catch(error){toast.error(error instanceof Error?error.message:"退出其他会话失败")}finally{setBusy(false)}}
  return (
    <div className="flex w-full max-w-[1300px] flex-col gap-6">
      <PurchaseSafetyPanel />
      <div>
        <div className="mb-2 inline-flex items-center gap-2 rounded-full bg-primary/10 px-3 py-1 text-xs font-semibold text-primary"><ShieldCheck className="h-3.5 w-3.5" />账户防护</div>
        <h1>安全中心</h1>
        <p className="text-sm text-muted-foreground">管理管理员两步验证与当前登录会话</p>
      </div>

      <div className="grid items-start gap-6 xl:grid-cols-[minmax(0,1.05fr)_minmax(360px,.95fr)]">
        <section className="overflow-hidden rounded-2xl border border-border/70 bg-card shadow-sm">
          <div className="flex items-center justify-between gap-4 border-b border-border/60 p-5 sm:p-6">
            <div className="flex items-center gap-3">
              <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-primary/10 text-primary"><KeyRound className="h-5 w-5" /></span>
              <div><h2 className="font-semibold">两步验证</h2><p className="text-sm text-muted-foreground">为后台登录增加动态验证码保护</p></div>
            </div>
            <span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${status.enabled ? "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400" : "bg-muted text-muted-foreground"}`}>{status.enabled ? "已启用" : "未启用"}</span>
          </div>

          <div className="p-5 sm:p-6">
            {!status.enabled && !setup && (
              <div className="rounded-2xl border border-dashed border-border bg-muted/25 p-6 text-center">
                <ShieldCheck className="mx-auto h-9 w-9 text-muted-foreground/45" />
                <p className="mt-3 font-medium">提升管理账户安全性</p>
                <p className="mx-auto mt-1 max-w-md text-sm leading-6 text-muted-foreground">启用后，登录后台除了密码外，还需要身份验证器生成的动态验证码。</p>
                <button disabled={busy} onClick={begin} className="mt-5 rounded-xl bg-primary px-5 py-2.5 text-sm font-semibold text-primary-foreground disabled:opacity-50">开始设置</button>
              </div>
            )}

            {setup && (
              <div className="grid gap-6 sm:grid-cols-[180px_1fr]">
                <div className="self-start rounded-2xl border border-border bg-white p-3 shadow-sm"><QRCodeSVG value={setup.otpauth_uri} size={156} /></div>
                <div className="space-y-4">
                  <div><h3 className="font-semibold">扫描二维码</h3><p className="mt-1 text-sm leading-6 text-muted-foreground">使用身份验证器扫描二维码，然后输入生成的 6 位验证码。</p></div>
                  <code className="block break-all rounded-xl bg-muted p-3 text-xs">{setup.secret}</code>
                  <div><label className="mb-1.5 block text-sm font-medium" htmlFor="mfa-setup-code">验证码</label><input id="mfa-setup-code" value={code} onChange={e => setCode(e.target.value)} inputMode="numeric" autoComplete="one-time-code" className="h-11 w-full max-w-xs border border-input bg-background px-3" /></div>
                  <button disabled={busy || !code} onClick={enable} className="rounded-xl bg-primary px-5 py-2.5 text-sm font-semibold text-primary-foreground disabled:opacity-50">确认启用</button>
                </div>
              </div>
            )}

            {status.enabled && (
              <div className="space-y-5">
                <div className="flex items-start gap-3 rounded-xl bg-emerald-500/8 p-4 text-emerald-700 dark:text-emerald-300"><CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0" /><div><p className="text-sm font-semibold">账户已受到两步验证保护</p><p className="mt-1 text-xs opacity-80">剩余 {status.recovery_codes_remaining} 个恢复码</p></div></div>
                <div className="flex flex-wrap items-end gap-3"><div className="flex-1"><label className="mb-1.5 block text-sm font-medium" htmlFor="mfa-disable-code">验证码或恢复码</label><input id="mfa-disable-code" value={code} onChange={e => setCode(e.target.value)} className="h-11 w-full max-w-sm border border-input bg-background px-3" /></div><button disabled={busy || !code} onClick={disable} className="h-11 rounded-xl border border-destructive/40 px-4 text-sm font-medium text-destructive transition hover:bg-destructive/10 disabled:opacity-50">关闭两步验证</button></div>
              </div>
            )}

            {recoveryCodes.length > 0 && <div className="mt-5 rounded-xl border border-amber-300/60 bg-amber-50 p-4 text-amber-950 dark:border-amber-500/25 dark:bg-amber-500/10 dark:text-amber-100"><strong>请立即离线保存恢复码，关闭页面后不再显示</strong><div className="mt-3 grid grid-cols-2 gap-2 font-mono text-sm sm:grid-cols-4">{recoveryCodes.map(item => <code key={item}>{item}</code>)}</div></div>}
          </div>
        </section>

        <section className="overflow-hidden rounded-2xl border border-border/70 bg-card shadow-sm">
          <div className="border-b border-border/60 p-5 sm:p-6">
            <div className="flex items-center gap-3"><span className="flex h-11 w-11 items-center justify-center rounded-xl bg-blue-500/10 text-blue-600 dark:text-blue-400"><Laptop className="h-5 w-5" /></span><div><h2 className="font-semibold">登录会话</h2><p className="text-sm text-muted-foreground">当前共有 {sessions.length} 个活跃会话</p></div></div>
          </div>
          <div className="max-h-[480px] overflow-y-auto overscroll-contain divide-y divide-border/60 px-5 sm:px-6">
            {[...sessions].sort((a,b)=>Number(b.current)-Number(a.current)).map(session => <div key={session.id} className="flex items-start gap-3 py-4"><span className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-muted text-muted-foreground"><Monitor className="h-4 w-4" /></span><div className="min-w-0 flex-1"><div className="flex items-center gap-2"><p className="text-sm font-medium">{session.current ? "当前会话" : "其他会话"}</p>{session.current && <span className="rounded-full bg-emerald-500/10 px-2 py-0.5 text-[10px] font-semibold text-emerald-600">本机</span>}</div><p className="mt-1 text-xs text-muted-foreground">{session.ip_address}</p><p className="mt-1 truncate text-xs text-muted-foreground">{session.user_agent || "未知浏览器"}</p><p className="mt-1 text-xs text-muted-foreground">登录于 {new Date(session.created_at).toLocaleString()}</p></div></div>)}
            {sessions.length === 0 && <div className="py-12 text-center text-sm text-muted-foreground">暂无活跃会话</div>}
          </div>
          <div className="border-t border-border/60 p-5 sm:p-6"><button disabled={busy || sessions.length <= 1} onClick={revoke} className="inline-flex h-11 w-full items-center justify-center gap-2 rounded-xl border border-border text-sm font-medium transition hover:bg-accent disabled:opacity-50"><LogOut className="h-4 w-4" />退出其他会话</button></div>
        </section>
      </div>
    </div>
  )
}
