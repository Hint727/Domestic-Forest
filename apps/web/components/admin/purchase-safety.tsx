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
  return <Link href="/admin/security" role="status" className="mb-5 flex items-start gap-2 rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-sm text-amber-800 dark:text-amber-200"><ShieldAlert className="mt-0.5 h-4 w-4 shrink-0"/><span>{error?"暂时无法获取采购状态，请稍后重试。":state?.trip_reason||(!state?.config.enabled?"自动采购已暂停。请在安全中心检查设置，暂停不影响已提交订单的交付查询。":recent?`采购告警：${latest.message}`:"采购服务尚未准备好，请完成 API 部署。")}</span></Link>
}

export function PurchaseSafetyPanel() {
  const {user}=useAuth(),[state,setState]=useState<PurchaseSafetyState|null>(null),[draft,setDraft]=useState<PurchasePolicy|null>(null)
  const [busy,setBusy]=useState(false),[error,setError]=useState(""),[reason,setReason]=useState("")
  const [balance,setBalance]=useState<{balance:number;pending_balance:number;currency:string}|null>(null),[balanceBusy,setBalanceBusy]=useState(false)
  useEffect(()=>{if(user?.is_super_admin)purchaseSafetyApi.get().then(value=>{setState(value);setDraft(value.config)}).catch(err=>setError(err instanceof Error?err.message:"加载失败"))},[user?.is_super_admin])
  if(!user?.is_super_admin)return null
  async function save(){if(!draft)return;setBusy(true);try{const value=await purchaseSafetyApi.save(draft);setState(value);setDraft(value.config);toast.success("采购设置已保存")}catch(err){toast.error(err instanceof Error?err.message:"保存失败")}finally{setBusy(false)}}
  async function reset(){setBusy(true);try{setState(await purchaseSafetyApi.reset(reason));setReason("");toast.success("熔断已解除，请继续核对异常订单")}catch(err){toast.error(err instanceof Error?err.message:"解除失败")}finally{setBusy(false)}}
  async function readBalance(){setBalanceBusy(true);try{setBalance(await purchaseSafetyApi.balance())}catch(err){toast.error(err instanceof Error?err.message:"读取余额失败")}finally{setBalanceBusy(false)}}
  const usd=(micros:number)=>`$${(Number(micros||0)/1_000_000).toFixed(2)}`
  return <section className="rounded-2xl border border-border bg-card p-5 shadow-sm sm:p-6">
    <div className="mb-5 flex flex-wrap items-start justify-between gap-3"><div><h2 className="font-semibold">自动采购</h2><p className="mt-1 text-sm text-muted-foreground">顾客付款后自动采购，付款核对和防重复扣款会自动完成。</p></div><span className="rounded-full bg-primary/10 px-3 py-1 text-xs text-primary">{!state?.secret_ready||!state.configured?"正在准备":state.tripped_at?"异常暂停":state.config.enabled?"采购已开启":"采购已关闭"}</span></div>
    {error&&<p role="alert" className="text-sm text-destructive">{error}</p>}
    {(!state||!draft)&&!error&&<p className="text-sm text-muted-foreground">加载采购安全设置…</p>}
    {state&&draft&&<>
      {!state.secret_ready&&<p role="alert" className="mb-4 rounded-xl bg-amber-500/10 p-3 text-sm text-amber-700 dark:text-amber-300">采购服务尚未准备好，暂时无法采购。重新部署 API 会自动完成首次配置，无需在这里填写密钥。</p>}
      {state.tripped_at&&<div role="alert" className="mb-5 space-y-3 rounded-xl border border-destructive/30 bg-destructive/5 p-4"><p className="text-sm font-semibold text-destructive">采购已自动暂停：{state.trip_reason}</p><p className="text-xs text-muted-foreground">请先核对异常订单和供应商扣款。恢复后不会重复提交扣款结果不明的订单。</p><input value={reason} onChange={e=>setReason(e.target.value)} placeholder="填写核查结果（至少四个字）" maxLength={500} className="h-11 w-full rounded-xl border bg-background px-3 text-sm"/><button disabled={busy||reason.trim().length<4} onClick={reset} className="rounded-lg border px-4 py-2 text-sm disabled:opacity-50">核查后恢复采购</button></div>}
      <label className="mb-5 flex items-center justify-between gap-3 rounded-xl border p-4"><span><strong className="text-sm">自动采购开关</strong><span className="mt-1 block text-xs text-muted-foreground">开启后，顾客付款会自动采购；关闭后暂停 API 商品下单。已采购订单继续交付。保存后生效。</span></span><input type="checkbox" checked={draft.enabled} onChange={e=>setDraft({...draft,enabled:e.target.checked})} className="h-5 w-5"/></label>
      <details className="rounded-xl border p-4"><summary className="cursor-pointer text-sm font-medium">高级设置 · 采购限额与异常保护</summary><p className="my-4 text-xs text-muted-foreground">平时无需调整。超过限额或连续出现异常时，会暂停新增采购并提示原因。</p>
      <div className="grid gap-4 md:grid-cols-3">{([
        ['single_enabled','single_micros','单笔采购上限'],['hour_enabled','hour_micros','滚动一小时采购上限'],['day_enabled','day_micros','每日采购上限（北京时间）'],
      ] as const).map(([enabled,amount,label])=><div key={amount} className="rounded-xl border p-4"><label className="mb-3 flex items-center justify-between gap-2 text-sm"><span>{label}</span><input type="checkbox" checked={draft[enabled]} onChange={e=>setDraft({...draft,[enabled]:e.target.checked})}/></label><label className="flex items-center gap-2 text-sm"><span>USD</span><input type="number" min="0.000001" max="1000000" step="0.01" value={Number.isFinite(draft[amount])?draft[amount]/1_000_000:""} onChange={e=>setDraft({...draft,[amount]:Math.round(Number(e.target.value)*1_000_000)})} className="h-11 min-w-0 w-full rounded-lg border bg-background px-3"/></label><p className="mt-2 text-xs text-muted-foreground">{draft[enabled]?"超限停止新增采购":"此项限额已关闭"}</p></div>)}</div>
      <div className="mt-4 rounded-xl border p-4"><label className="mb-4 flex items-center justify-between text-sm font-medium"><span>连续异常时自动暂停</span><input type="checkbox" checked={draft.breaker_enabled} onChange={e=>setDraft({...draft,breaker_enabled:e.target.checked})}/></label><div className="grid gap-3 sm:grid-cols-3">{([['burst_seconds','统计时长（秒）'],['burst_count','时长内最多采购笔数'],['failure_count','五分钟内最多异常订单数']] as const).map(([key,label])=><label key={key} className="space-y-2 text-xs text-muted-foreground"><span>{label}</span><input type="number" min={1} max={key==='burst_seconds'?3600:1000} value={draft[key]} onChange={e=>setDraft({...draft,[key]:Number(e.target.value)})} className="h-11 w-full rounded-lg border bg-background px-3 text-sm text-foreground"/></label>)}</div></div>
      <p className="mt-4 text-xs leading-5 text-muted-foreground">当前一小时已授权 {usd(state.usage.hour_micros)}，当日已授权 {usd(state.usage.day_micros)}；未确定扣款 {state.usage.uncertain_count||0} 笔。预算包含未确定请求，不会因超时而释放。限额按供应商报价预占，实际扣款超出报价会立即熔断；平台未提供最高成交价参数，不能保证异常差价在扣款前被阻止。</p>
      </details>
      <button disabled={busy||!state.secret_ready} onClick={save} className="mt-5 rounded-xl bg-primary px-5 py-2.5 text-sm font-semibold text-primary-foreground disabled:opacity-50">{busy?"处理中…":"保存设置"}</button>
      <div className="mt-5 rounded-xl bg-muted/40 p-4 text-sm"><p>供应商余额</p><button type="button" disabled={balanceBusy} onClick={readBalance} className="mt-2 text-primary disabled:opacity-50">{balanceBusy?"读取中…":"查看 HStora 余额"}</button>{balance&&<p className="mt-2 text-muted-foreground">主钱包 {balance.balance} {balance.currency}，待结算 {balance.pending_balance} {balance.currency}</p>}</div>
      <div className="mt-6 border-t pt-5"><h3 className="text-sm font-semibold">最近异常记录</h3><div className="mt-3 max-h-64 divide-y overflow-y-auto">{state.alerts.map((alert,index)=><div key={`${alert.code}-${alert.created_at}-${index}`} className="py-3 text-sm"><p>{alert.message}</p><p className="mt-1 text-xs text-muted-foreground">{new Date(alert.created_at*1000).toLocaleString()}{alert.order_id?` · 订单 ${alert.order_id}`:""}</p></div>)}{!state.alerts.length&&<p className="text-sm text-muted-foreground">暂无异常</p>}</div></div>
    </>}
  </section>
}
