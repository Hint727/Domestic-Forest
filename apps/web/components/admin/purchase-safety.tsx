"use client"

import { useEffect, useState } from "react"
import Link from "next/link"
import { ShieldAlert } from "lucide-react"
import { useAuth } from "@/lib/context"
import { purchaseSafetyApi, type PurchaseSafetyState, type PurchasePolicy } from "@/services/api"
import { toast } from "sonner"

export function PurchaseSafetyBanner() {
  const {user}=useAuth(),[state,setState]=useState<PurchaseSafetyState|null>(null),[error,setError]=useState(false)
  useEffect(()=>{
    if(!user?.is_super_admin)return
    let active=true
    const load=()=>purchaseSafetyApi.get().then(value=>{if(active){setState(value);setError(false)}}).catch(()=>{if(active)setError(true)})
    void load();const timer=setInterval(()=>void load(),60000)
    return ()=>{active=false;clearInterval(timer)}
  },[user?.is_super_admin])
  if(!user?.is_super_admin)return null
  const latest=state?.alerts[0],recent=latest && latest.created_at>Date.now()/1000-3600
  if(!error && state?.config.enabled && state.secret_ready && state.configured && !state.tripped_at && !recent)return null
  if(!state&&!error)return null
  return <Link href="/admin/security" role="status" className="mb-5 flex items-start gap-2 rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-sm text-amber-800 dark:text-amber-200"><ShieldAlert className="mt-0.5 h-4 w-4 shrink-0"/><span>{error?"无法读取采购安全状态，请检查 API 和数据库迁移。":state?.trip_reason||(!state?.config.enabled?"自动采购已暂停。请在安全中心检查设置，暂停不影响已提交订单的交付查询。":recent?`采购告警：${latest.message}`:"采购签名密钥或设置尚未就绪，已禁止新增采购。")}</span></Link>
}

export function PurchaseSafetyPanel() {
  const {user}=useAuth(),[state,setState]=useState<PurchaseSafetyState|null>(null),[draft,setDraft]=useState<PurchasePolicy|null>(null)
  const [busy,setBusy]=useState(false),[error,setError]=useState(""),[reason,setReason]=useState("")
  const [balance,setBalance]=useState<{balance:number;pending_balance:number;currency:string}|null>(null),[balanceBusy,setBalanceBusy]=useState(false)
  useEffect(()=>{if(user?.is_super_admin)purchaseSafetyApi.get().then(value=>{setState(value);setDraft(value.config)}).catch(err=>setError(err instanceof Error?err.message:"加载失败"))},[user?.is_super_admin])
  if(!user?.is_super_admin)return null
  async function save(){if(!draft)return;setBusy(true);try{const value=await purchaseSafetyApi.save(draft);setState(value);setDraft(value.config);toast.success("采购安全设置已保存")}catch(err){toast.error(err instanceof Error?err.message:"保存失败")}finally{setBusy(false)}}
  async function reset(){setBusy(true);try{setState(await purchaseSafetyApi.reset(reason));setReason("");toast.success("熔断已解除，请继续核对异常订单")}catch(err){toast.error(err instanceof Error?err.message:"解除失败")}finally{setBusy(false)}}
  async function readBalance(){setBalanceBusy(true);try{setBalance(await purchaseSafetyApi.balance())}catch(err){toast.error(err instanceof Error?err.message:"读取余额失败")}finally{setBalanceBusy(false)}}
  const usd=(micros:number)=>`$${(Number(micros||0)/1_000_000).toFixed(2)}`
  return <section className="rounded-2xl border border-border bg-card p-5 shadow-sm sm:p-6">
    <div className="mb-5 flex flex-wrap items-start justify-between gap-3"><div><h2 className="font-semibold">自动采购资金保护</h2><p className="mt-1 text-sm text-muted-foreground">采购前复核订单签名、链上到账与采购预算。仅超级管理员可设置。</p></div><span className="rounded-full bg-primary/10 px-3 py-1 text-xs text-primary">付款证据校验始终启用</span></div>
    {error&&<p role="alert" className="text-sm text-destructive">{error}</p>}
    {(!state||!draft)&&!error&&<p className="text-sm text-muted-foreground">加载采购安全设置…</p>}
    {state&&draft&&<>
      {!state.secret_ready&&<p role="alert" className="mb-4 rounded-xl bg-amber-500/10 p-3 text-sm text-amber-700 dark:text-amber-300">独立采购签名密钥尚未就绪，新增采购将被阻止。请完成部署配置后启用。</p>}
      {state.tripped_at&&<div role="alert" className="mb-5 space-y-3 rounded-xl border border-destructive/30 bg-destructive/5 p-4"><p className="text-sm font-semibold text-destructive">已自动熔断：{state.trip_reason}</p><p className="text-xs text-muted-foreground">先核对供应商扣款、异常订单与密钥，再解除。解除不会清空采购账本或重复提交不确定的采购。</p><input value={reason} onChange={e=>setReason(e.target.value)} placeholder="填写核查结果（至少四个字）" maxLength={500} className="h-11 w-full rounded-xl border bg-background px-3 text-sm"/><button disabled={busy||reason.trim().length<4} onClick={reset} className="rounded-lg border px-4 py-2 text-sm disabled:opacity-50">验证身份并解除熔断</button></div>}
      <label className="mb-5 flex items-center justify-between gap-3 rounded-xl border p-4"><span><strong className="text-sm">采购总开关</strong><span className="mt-1 block text-xs text-muted-foreground">关闭后禁止新增扣款，已提交的供应商订单仍可查询和交付。保存后生效。</span></span><input type="checkbox" checked={draft.enabled} onChange={e=>setDraft({...draft,enabled:e.target.checked})} className="h-5 w-5"/></label>
      <div className="grid gap-4 md:grid-cols-3">{([
        ['single_enabled','single_micros','单笔采购上限'],['hour_enabled','hour_micros','滚动一小时采购上限'],['day_enabled','day_micros','每日采购上限（北京时间）'],
      ] as const).map(([enabled,amount,label])=><div key={amount} className="rounded-xl border p-4"><label className="mb-3 flex items-center justify-between gap-2 text-sm"><span>{label}</span><input type="checkbox" checked={draft[enabled]} onChange={e=>setDraft({...draft,[enabled]:e.target.checked})}/></label><label className="flex items-center gap-2 text-sm"><span>USD</span><input type="number" min="0.000001" max="1000000" step="0.01" value={Number.isFinite(draft[amount])?draft[amount]/1_000_000:""} onChange={e=>setDraft({...draft,[amount]:Math.round(Number(e.target.value)*1_000_000)})} className="h-11 min-w-0 w-full rounded-lg border bg-background px-3"/></label><p className="mt-2 text-xs text-muted-foreground">{draft[enabled]?"超限停止新增采购":"此项限额已关闭"}</p></div>)}</div>
      <div className="mt-4 rounded-xl border p-4"><label className="mb-4 flex items-center justify-between text-sm font-medium"><span>异常连续采购自动熔断</span><input type="checkbox" checked={draft.breaker_enabled} onChange={e=>setDraft({...draft,breaker_enabled:e.target.checked})}/></label><div className="grid gap-3 sm:grid-cols-3">{([['burst_seconds','连续采购窗口（秒）'],['burst_count','窗口内最多采购笔数'],['failure_count','五分钟异常订单阈值']] as const).map(([key,label])=><label key={key} className="space-y-2 text-xs text-muted-foreground"><span>{label}</span><input type="number" min={1} max={key==='burst_seconds'?3600:1000} value={draft[key]} onChange={e=>setDraft({...draft,[key]:Number(e.target.value)})} className="h-11 w-full rounded-lg border bg-background px-3 text-sm text-foreground"/></label>)}</div></div>
      <p className="mt-4 text-xs leading-5 text-muted-foreground">当前一小时已授权 {usd(state.usage.hour_micros)}，当日已授权 {usd(state.usage.day_micros)}；未确定扣款 {state.usage.uncertain_count||0} 笔。预算包含未确定请求，不会因超时而释放。限额按供应商报价预占，实际扣款超出报价会立即熔断；平台未提供最高成交价参数，不能保证异常差价在扣款前被阻止。</p>
      <button disabled={busy||!state.secret_ready} onClick={save} className="mt-5 rounded-xl bg-primary px-5 py-2.5 text-sm font-semibold text-primary-foreground disabled:opacity-50">{busy?"处理中…":"验证身份并保存"}</button>
      <div className="mt-5 rounded-xl bg-muted/40 p-4 text-sm"><p>HStora 账户建议仅保留近期采购所需余额，余额调整请到供应商平台处理。</p><button type="button" disabled={balanceBusy} onClick={readBalance} className="mt-2 text-primary disabled:opacity-50">{balanceBusy?"读取中…":"查看 HStora 余额（只读）"}</button>{balance&&<p className="mt-2 text-muted-foreground">主钱包 {balance.balance} {balance.currency}，待结算 {balance.pending_balance} {balance.currency}</p>}</div>
      <div className="mt-6 border-t pt-5"><h3 className="text-sm font-semibold">最近采购告警</h3><div className="mt-3 max-h-64 divide-y overflow-y-auto">{state.alerts.map((alert,index)=><div key={`${alert.code}-${alert.created_at}-${index}`} className="py-3 text-sm"><p>{alert.message}</p><p className="mt-1 text-xs text-muted-foreground">{new Date(alert.created_at*1000).toLocaleString()}{alert.order_id?` · 订单 ${alert.order_id}`:""}</p></div>)}{!state.alerts.length&&<p className="text-sm text-muted-foreground">暂无告警</p>}</div></div>
    </>}
  </section>
}
