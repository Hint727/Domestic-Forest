"use client"

import { useCallback, useEffect, useRef, useState } from "react"
import { Modal } from "@/components/ui/modal"
import { Turnstile } from "./turnstile"
import { TurnstileChallenges, type TurnstileChallenge } from "./turnstile-challenges"
import { setTurnstileHeaders } from "@/services/api"

// Each challenge remounts the widget; a previously successful widget cannot
// strand the next protected operation without producing another token.
export function TurnstileGate() {
  const [activeId,setActiveId] = useState<string|null>(null), [error,setError] = useState("")
  const [attempt,setAttempt] = useState(0)
  const queue = useRef<TurnstileChallenges | null>(null)
  if (!queue.current) queue.current = new TurnstileChallenges(id => { setActiveId(id); setError("") })
  const close = useCallback(() => { if(activeId)queue.current?.complete(activeId,null) },[activeId])
  const success = useCallback((token:string) => { if(activeId)queue.current?.complete(activeId,token) },[activeId])
  const failure = useCallback(() => { if(queue.current?.activeId===activeId)setError("验证未完成或加载失败，请重试。") },[activeId])
  useEffect(() => {
    const listener = (event:Event) => queue.current?.enqueue((event as CustomEvent<TurnstileChallenge>).detail)
    const cancel = (event:Event) => queue.current?.cancel((event as CustomEvent<{id:string}>).detail.id)
    window.addEventListener("forest-turnstile-required",listener)
    window.addEventListener("forest-turnstile-cancel",cancel)
    return () => {window.removeEventListener("forest-turnstile-cancel",cancel);window.removeEventListener("forest-turnstile-required",listener);queue.current?.clear()}
  },[])
  return <Modal open={!!activeId} onClose={close} className="max-w-sm"><div className="space-y-4 p-5"><h2 className="font-semibold">安全验证</h2><p className="text-sm text-muted-foreground">请完成人机验证，通过后会自动继续刚才的操作。</p><Turnstile showRetry={false} siteKey={queue.current?.active?.siteKey} key={`${activeId}:${attempt}`} onSuccess={success} onError={failure}/>{error&&<p role="alert" className="text-sm text-destructive">{error}</p>}<div className="flex gap-2">{error&&<button type="button" onClick={()=>{setError("");setAttempt(v=>v+1)}} className="rounded-lg border px-4 py-2 text-sm">重新验证</button>}<button type="button" onClick={close} className="rounded-lg border px-4 py-2 text-sm">取消</button></div></div></Modal>
}

// The payment page prepares new proofs quietly for automatic chain checks.
export function PaymentTurnstile() {
  const [version,setVersion]=useState(0)
  const success=useCallback((token:string)=>setTurnstileHeaders(token,"refresh"),[])
  const failure=useCallback(()=>setTurnstileHeaders("","refresh"),[])
  useEffect(()=>{
    const consumed=()=>setVersion(v=>v+1)
    window.addEventListener("forest-turnstile-consumed",consumed)
    return ()=>{window.removeEventListener("forest-turnstile-consumed",consumed);setTurnstileHeaders("","refresh")}
  },[])
  return <Turnstile scene="refresh" key={version} onSuccess={success} onError={failure} className="w-full"/>
}
