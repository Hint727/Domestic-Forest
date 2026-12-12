"use client"

import { useEffect, useRef, useState } from "react"
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"

export type AdminConfirmation = { action: string; fingerprint: string; resolve: (token: string | null) => void }

export function AdminActionConfirm() {
  const pending = useRef<AdminConfirmation | null>(null)
  const [open,setOpen]=useState(false), [password,setPassword]=useState(""), [code,setCode]=useState("")
  const [busy,setBusy]=useState(false), [error,setError]=useState(""), [mfa,setMfa]=useState(false)
  function close() { pending.current?.resolve(null); pending.current=null; setOpen(false); setPassword(""); setCode(""); setError("") }
  useEffect(()=>{
    const listener=(event: Event)=>{
      const detail=(event as CustomEvent<AdminConfirmation>).detail
      if(pending.current){ detail.resolve(null); return }
      pending.current=detail; setOpen(true); setError(""); setPassword(""); setCode(""); setMfa(false)
      void fetch("/api/admin/security/mfa",{cache:"no-store"}).then(r=>r.json()).then(v=>setMfa(v.data?.enabled === true || v.data?.enabled === 1)).catch(()=>undefined)
    }
    window.addEventListener("forest-admin-confirm",listener)
    return ()=>{ window.removeEventListener("forest-admin-confirm",listener); pending.current?.resolve(null) }
  },[])
  async function submit(event: React.FormEvent) {
    event.preventDefault(); if(!pending.current||busy)return
    setBusy(true);setError("")
    try {
      const response=await fetch("/api/admin/security/reauth",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({action:pending.current.action,fingerprint:pending.current.fingerprint,password,code})})
      const result=await response.json()
      if(!response.ok || result.code!==0)throw new Error(result.message || "验证失败")
      pending.current.resolve(result.data.token); pending.current=null; close()
    }catch(err){setError(err instanceof Error?err.message:"验证失败")}
    finally{setBusy(false)}
  }
  return <Dialog open={open} onOpenChange={value=>{if(!value && !busy)close()}}>
    <DialogContent className="max-w-sm">
      <DialogHeader><DialogTitle>确认修改</DialogTitle><DialogDescription>为保护收款信息，请输入当前登录账号的密码。验证成功后会自动保存。</DialogDescription></DialogHeader>
      <form onSubmit={submit} className="space-y-4">
        <label className="block space-y-2 text-sm"><span>当前密码</span><Input type="password" value={password} onChange={e=>setPassword(e.target.value)} autoComplete="current-password" required maxLength={128} /></label>
        {mfa && <label className="block space-y-2 text-sm"><span>两步验证码或恢复码</span><Input value={code} onChange={e=>setCode(e.target.value)} autoComplete="one-time-code" maxLength={32} required /></label>}
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
        <div className="flex justify-end gap-2"><Button type="button" variant="outline" disabled={busy} onClick={close}>取消</Button><Button disabled={busy}>{busy?"验证中…":"确认并保存"}</Button></div>
      </form>
    </DialogContent>
  </Dialog>
}
