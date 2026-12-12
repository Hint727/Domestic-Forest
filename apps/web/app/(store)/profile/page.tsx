"use client"

import React, { useEffect, useState } from "react"
import Link from "next/link"
import { ArrowRight, BadgeCheck, ClipboardList, Crown, Eye, EyeOff, Home, Package, Save, ShieldCheck, Sparkles, Star } from "lucide-react"
import { toast } from "sonner"
import { OrderStatusBadge } from "@/components/shared/order-status-badge"
import { useAuth, useLocale } from "@/lib/context"
import { useRequireAuth } from "@/lib/hooks"
import { mockOrderList, mockPointsData } from "@/lib/mock-data"
import { cn } from "@/lib/utils"
import { getApiErrorMessage, userApi, withMockFallback } from "@/services/api"
import type { OrderBrief, PointRecord } from "@/types"

type Tab = "overview" | "points" | "security"

export default function ProfilePage() {
  const { locale } = useLocale()
  const currentUser = useRequireAuth()
  const { user } = useAuth()
  const [activeTab, setActiveTab] = useState<Tab>("overview")
  const [recentOrders, setRecentOrders] = useState<OrderBrief[]>([])
  const [orderTotal, setOrderTotal] = useState(0)
  const [ordersLoading, setOrdersLoading] = useState(true)
  const zh = locale === "zh"

  useEffect(() => {
    if (!currentUser) return
    let cancelled = false
    async function loadOrders() {
      setOrdersLoading(true)
      try {
        const data = await withMockFallback(() => userApi.getOrders({ page: 1, page_size: 5 }), () => mockOrderList({ page: 1, page_size: 5 }))
        if (!cancelled) { setRecentOrders(data.list.slice(0, 5)); setOrderTotal(data.pagination.total) }
      } catch { if (!cancelled) { setRecentOrders([]); setOrderTotal(0) } } finally { if (!cancelled) setOrdersLoading(false) }
    }
    loadOrders()
    return () => { cancelled = true }
  }, [currentUser])

  if (!currentUser) return null
  const displayName = user?.username || "Forest User"
  const menu = [
    { key: "overview" as const, label: zh ? "概览" : "Overview", icon: Home },
    { href: "/my/orders", label: zh ? "我的订单" : "My orders", icon: ClipboardList },
    { key: "points" as const, label: zh ? "我的积分" : "My points", icon: Star },
    { key: "security" as const, label: zh ? "安全中心" : "Security", icon: ShieldCheck },
  ]

  return <div className="mx-auto w-full max-w-[1300px]">
    <section className="mb-7 flex flex-col justify-between gap-5 rounded-3xl border border-border bg-card p-6 shadow-sm sm:flex-row sm:items-center sm:p-8">
      <div className="flex min-w-0 items-center gap-4"><div className="grid h-16 w-16 shrink-0 place-items-center rounded-2xl bg-primary/10 text-2xl font-black text-primary sm:h-20 sm:w-20">{displayName.slice(0, 1).toUpperCase()}</div><div className="min-w-0"><p className="mb-1 text-xs font-bold uppercase tracking-[0.18em] text-primary">{zh ? "个人中心" : "Account center"}</p><h1 className="truncate text-2xl font-black tracking-tight sm:text-3xl">{displayName}</h1><p className="mt-1 truncate text-sm text-muted-foreground">{user?.email}</p></div></div>
      <span className="inline-flex w-fit items-center gap-1.5 rounded-full border border-emerald-500/20 bg-emerald-500/10 px-3 py-1.5 text-xs font-semibold text-emerald-700 dark:text-emerald-400"><BadgeCheck className="h-4 w-4" />{zh ? "账号状态正常" : "Account active"}</span>
    </section>

    <div className="grid items-start gap-6 lg:grid-cols-[260px_minmax(0,1fr)]">
      <aside className="rounded-2xl border border-border bg-card p-3 shadow-sm"><nav className="flex gap-2 overflow-x-auto lg:flex-col" aria-label={zh ? "个人中心导航" : "Account navigation"}>{menu.map(item => {
        const Icon = item.icon
        const cls = cn("flex min-w-max items-center gap-3 rounded-xl px-4 py-3 text-sm font-medium transition-colors lg:w-full", item.key === activeTab ? "bg-primary/10 text-primary" : "text-muted-foreground hover:bg-accent hover:text-foreground")
        if (item.href) return <Link key={item.label} href={item.href} className={cls}><Icon className="h-4 w-4" />{item.label}<ArrowRight className="ml-auto hidden h-4 w-4 lg:block" /></Link>
        return <button key={item.key} type="button" onClick={() => setActiveTab(item.key!)} className={cls}><Icon className="h-4 w-4" />{item.label}</button>
      })}</nav></aside>

      <main className="min-w-0">{activeTab === "overview" && <div className="space-y-6">
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4"><StatCard label={zh ? "我的订单" : "My orders"} value={String(orderTotal)} icon={ClipboardList} tone="blue" /><StatCard label={zh ? "当前等级" : "Member level"} value={user?.role === "ADMIN" ? (zh ? "管理员" : "Admin") : (zh ? "普通会员" : "Member")} icon={Crown} tone="violet" /><StatCard label={zh ? "积分余额" : "Points"} value={String(user?.points || 0)} icon={Sparkles} tone="amber" /><StatCard label={zh ? "账号信息" : "Account"} value={zh ? "状态正常" : "Active"} icon={ShieldCheck} tone="emerald" /></div>
        <section className="rounded-2xl border border-border bg-card p-5 shadow-sm sm:p-6"><div className="mb-5 flex items-center justify-between gap-4"><h2 className="text-lg font-bold">{zh ? "最近订单" : "Recent orders"}</h2><Link href="/my/orders" className="inline-flex items-center gap-1 text-sm font-medium text-primary hover:underline">{zh ? "查看全部订单" : "View all"}<ArrowRight className="h-4 w-4" /></Link></div>
          {ordersLoading ? <div className="grid h-28 place-items-center rounded-xl border border-dashed border-border"><span className="h-5 w-5 animate-spin rounded-full border-2 border-primary border-t-transparent" /></div> : recentOrders.length ? <div className="divide-y divide-border overflow-hidden rounded-xl border border-border">{recentOrders.map(order => <Link key={order.id} href={`/order/query?orderId=${order.id}`} className="flex flex-col gap-3 px-4 py-4 transition-colors hover:bg-accent/60 sm:flex-row sm:items-center sm:justify-between"><div className="min-w-0"><p className="truncate font-mono text-sm font-semibold">{order.id}</p><p className="mt-1 text-xs text-muted-foreground">{new Date(order.created_at).toLocaleString()}</p></div><div className="flex items-center justify-between gap-5 sm:justify-end"><OrderStatusBadge status={order.status} /><span className="font-bold">¥{order.actual_amount.toFixed(2)}</span><ArrowRight className="h-4 w-4 text-muted-foreground" /></div></Link>)}</div> : <div className="flex min-h-36 flex-col items-center justify-center rounded-xl border border-dashed border-border text-center"><Package className="mb-3 h-8 w-8 text-muted-foreground/40" /><p className="text-sm text-muted-foreground">{zh ? "暂无最近订单" : "No recent orders"}</p><Link href="/#product-catalog" className="mt-3 text-sm font-medium text-primary hover:underline">{zh ? "去逛逛" : "Browse products"}</Link></div>}
        </section>
      </div>}{activeTab === "points" && <PointsHistory />}{activeTab === "security" && <ChangePasswordForm />}</main>
    </div>
  </div>
}

function StatCard({ label, value, icon: Icon, tone }: { label: string; value: string; icon: React.ElementType; tone: "blue" | "violet" | "amber" | "emerald" }) {
  const tones = { blue: "bg-blue-500/10 text-blue-600", violet: "bg-violet-500/10 text-violet-600", amber: "bg-amber-500/10 text-amber-600", emerald: "bg-emerald-500/10 text-emerald-600" }
  return <div className="flex min-h-28 items-start justify-between rounded-2xl border border-border bg-card p-5 shadow-sm"><div><p className="text-xs font-medium text-muted-foreground">{label}</p><p className="mt-3 text-xl font-black tracking-tight">{value}</p></div><span className={cn("grid h-11 w-11 place-items-center rounded-xl", tones[tone])}><Icon className="h-5 w-5" /></span></div>
}

function ChangePasswordForm() {
  const { t, locale } = useLocale()
  const [form, setForm] = useState({ oldPassword: "", newPassword: "", confirmNew: "" })
  const [showOld, setShowOld] = useState(false)
  const [showNew, setShowNew] = useState(false)
  const [isLoading, setIsLoading] = useState(false)
  const handleSubmit = async (e: React.FormEvent) => { e.preventDefault(); if (isLoading) return; if (form.newPassword.length < 8 || form.newPassword.length > 128) return toast.error("新密码长度需为 8–128 位"); if (form.newPassword !== form.confirmNew) return toast.error(t("profile.passwordMismatch")); setIsLoading(true); try { await withMockFallback(() => userApi.updatePassword({ old_password: form.oldPassword, new_password: form.newPassword }), () => null); toast.success(t("common.success")); setForm({ oldPassword: "", newPassword: "", confirmNew: "" }) } catch (err: unknown) { toast.error(getApiErrorMessage(err, t)) } finally { setIsLoading(false) } }
  return <section className="rounded-2xl border border-border bg-card p-5 shadow-sm sm:p-7"><div className="mb-6"><h2 className="text-xl font-bold">{locale === "zh" ? "安全中心" : "Security"}</h2><p className="mt-1 text-sm text-muted-foreground">{locale === "zh" ? "定期更新密码，保护您的账号与订单信息" : "Keep your account and order information secure"}</p></div><form onSubmit={handleSubmit} className="max-w-xl space-y-5"><PasswordField label={t("profile.oldPassword")} value={form.oldPassword} show={showOld} onToggle={() => setShowOld(!showOld)} onChange={value => setForm({ ...form, oldPassword: value })} /><PasswordField label={t("profile.newPassword")} value={form.newPassword} show={showNew} onToggle={() => setShowNew(!showNew)} onChange={value => setForm({ ...form, newPassword: value })} /><div><label className="mb-1.5 block text-sm font-medium">{t("profile.confirmNew")}</label><input type="password" value={form.confirmNew} onChange={e => setForm({ ...form, confirmNew: e.target.value })} className="h-11 w-full rounded-xl border border-input bg-background px-3.5 text-sm outline-none focus:ring-2 focus:ring-ring" required /></div><button type="submit" disabled={isLoading} className="inline-flex h-11 items-center justify-center gap-2 rounded-xl bg-primary px-6 text-sm font-semibold text-primary-foreground hover:bg-primary/90 disabled:opacity-50">{isLoading ? <span className="h-4 w-4 animate-spin rounded-full border-2 border-current border-t-transparent" /> : <Save className="h-4 w-4" />}{t("profile.save")}</button></form></section>
}

function PasswordField({ label, value, show, onToggle, onChange }: { label: string; value: string; show: boolean; onToggle: () => void; onChange: (value: string) => void }) {
  return <div><label className="mb-1.5 block text-sm font-medium">{label}</label><div className="relative"><input type={show ? "text" : "password"} value={value} onChange={e => onChange(e.target.value)} className="h-11 w-full rounded-xl border border-input bg-background px-3.5 pr-11 text-sm outline-none focus:ring-2 focus:ring-ring" required /><button type="button" onClick={onToggle} className="absolute right-3 top-1/2 -translate-y-1/2 rounded-md p-1 text-muted-foreground hover:text-foreground" aria-label={show ? "隐藏密码" : "显示密码"}>{show ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}</button></div></div>
}

function PointsHistory() {
  const { t, locale } = useLocale(); const [records, setRecords] = useState<PointRecord[]>([]); const [totalPoints, setTotalPoints] = useState(0); const [loading, setLoading] = useState(true)
  useEffect(() => { let cancelled = false; async function fetchPoints() { try { const data = await withMockFallback(() => userApi.getPoints({ page: 1, page_size: 50 }), () => mockPointsData({ page: 1, page_size: 50 })); if (!cancelled) { setRecords(data.list); setTotalPoints(data.total_points) } } catch { if (!cancelled) { setRecords([]); setTotalPoints(0) } } finally { if (!cancelled) setLoading(false) } } fetchPoints(); return () => { cancelled = true } }, [])
  return <section className="overflow-hidden rounded-2xl border border-border bg-card shadow-sm"><div className="flex items-center justify-between border-b border-border p-5 sm:p-6"><div><p className="text-sm text-muted-foreground">{t("profile.pointsBalance")}</p><p className="mt-1 text-3xl font-black">{totalPoints}</p></div><span className="grid h-12 w-12 place-items-center rounded-xl bg-amber-500/10 text-amber-600"><Star className="h-6 w-6" /></span></div>{loading ? <div className="grid h-40 place-items-center"><span className="h-5 w-5 animate-spin rounded-full border-2 border-primary border-t-transparent" /></div> : <div className="divide-y divide-border">{records.map((record, idx) => <div key={idx} className="flex items-center justify-between gap-4 px-5 py-4 sm:px-6"><div><p className="text-sm font-medium">{record.reason}</p><p className="mt-1 text-xs text-muted-foreground">{new Date(record.created_at).toLocaleString()}</p></div><div className="text-right"><p className={cn("font-bold", record.change_amount > 0 ? "text-emerald-600" : "text-foreground")}>{record.change_amount > 0 ? "+" : ""}{record.change_amount}</p><p className="text-xs text-muted-foreground">{t("profile.pointsBalance")}: {record.balance_after}</p></div></div>)}{!records.length && <div className="py-16 text-center text-sm text-muted-foreground">{locale === "zh" ? "暂无积分记录" : "No points history"}</div>}</div>}</section>
}
