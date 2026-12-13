"use client"

import { useState, useEffect } from "react"
import { Search, UserCheck, UserX, ChevronLeft, ChevronRight, Users } from "lucide-react"
import { cn } from "@/lib/utils"
import { useLocale, useAuth } from "@/lib/context"
import { toast } from "sonner"
import { adminUserApi, withMockFallback } from "@/services/api"
import { mockAdminUserList } from "@/lib/mock-data"
import type { AdminUserItem } from "@/types"
import { AdminPageHeader } from "@/components/admin/admin-page-header"

const ITEMS_PER_PAGE = 20

export default function AdminUsersPage() {
  const { t } = useLocale()
  const { user:currentUser } = useAuth()
  const [showAdminForm,setShowAdminForm] = useState(false)
  const [adminForm,setAdminForm] = useState({username:"",email:"",password:""})
  const [creating,setCreating] = useState(false)
  const createAdmin = async(event:React.FormEvent) => {
    event.preventDefault()
    if(creating)return
    setCreating(true)
    try {
      await adminUserApi.createAdministrator(adminForm)
      setAdminForm({username:"",email:"",password:""})
      setShowAdminForm(false)
      toast.success("管理员已创建")
      await fetchUsers()
    } catch(error) { toast.error(error instanceof Error?error.message:"创建失败") }
    finally { setCreating(false) }
  }
  const [users, setUsers] = useState<AdminUserItem[]>([])
  const [total, setTotal] = useState(0)
  const [loading, setLoading] = useState(true)
  const [search, setSearch] = useState("")
  const [currentPage, setCurrentPage] = useState(1)

  const [debouncedSearch, setDebouncedSearch] = useState("")

  const fetchUsers = async () => {
    setLoading(true)
    try {
      const data = await withMockFallback(
        () => adminUserApi.getList({
          page: currentPage,
          page_size: ITEMS_PER_PAGE,
          keyword: debouncedSearch || undefined,
        }),
        () => mockAdminUserList({
          keyword: debouncedSearch || undefined,
          page: currentPage,
          page_size: ITEMS_PER_PAGE,
        })
      )
      setUsers(data.list)
      setTotal(data.pagination.total)
    } catch {
      setUsers([])
      setTotal(0)
    } finally {
      setLoading(false)
    }
  }

  // Debounce search input → reset page + commit debounced value
  useEffect(() => {
    if (search === debouncedSearch) return
    const timer = setTimeout(() => {
      setCurrentPage(1)
      setDebouncedSearch(search)
    }, 300)
    return () => clearTimeout(timer)
  }, [search])

  // Single fetch effect for all dependencies
  useEffect(() => { fetchUsers() }, [currentPage, debouncedSearch])

  const totalPages = Math.ceil(total / ITEMS_PER_PAGE)

  const handleToggleStatus = async (user: AdminUserItem) => {
    if (!currentUser || user.id === currentUser.id) return
    const newStatus: 0 | 1 = user.is_deleted === 0 ? 1 : 0
    try {
      await withMockFallback(
        () => adminUserApi.toggleStatus(user.id, newStatus),
        () => null
      )
      toast.success(newStatus === 1 ? "已禁用" : "已启用")
      await fetchUsers()
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : "操作失败")
    }
  }

  return (
    <div className="flex flex-col gap-6">
      <AdminPageHeader icon={Users} eyebrow="CUSTOMER DIRECTORY" title={t("admin.users")} description={t("admin.usersDesc")} />

      {Boolean(currentUser?.is_super_admin) && <div>
        <button type="button" onClick={()=>setShowAdminForm(!showAdminForm)} className="rounded-xl bg-primary px-4 py-2.5 text-sm font-semibold text-primary-foreground">添加管理员</button>
        {showAdminForm && <form onSubmit={createAdmin} className="mt-4 grid max-w-xl gap-4 rounded-2xl border border-border bg-card p-5">
          <h2 className="font-semibold">添加管理员</h2>
          <p className="text-sm text-muted-foreground">新管理员可使用现有后台业务功能。创建管理员权限仅属于超级管理员。</p>
          <label className="grid gap-2 text-sm">用户名<input required minLength={3} maxLength={32} pattern="[A-Za-z0-9_]{3,32}" autoComplete="off" value={adminForm.username} onChange={e=>setAdminForm({...adminForm,username:e.target.value})} className="h-11 rounded-lg border border-input bg-background px-3"/></label>
          <label className="grid gap-2 text-sm">邮箱<input required type="email" maxLength={254} value={adminForm.email} onChange={e=>setAdminForm({...adminForm,email:e.target.value})} className="h-11 rounded-lg border border-input bg-background px-3"/></label>
          <label className="grid gap-2 text-sm">初始密码<input required type="password" minLength={8} maxLength={128} autoComplete="new-password" value={adminForm.password} onChange={e=>setAdminForm({...adminForm,password:e.target.value})} className="h-11 rounded-lg border border-input bg-background px-3"/></label>
          <button disabled={creating} className="h-11 rounded-lg bg-primary text-primary-foreground disabled:opacity-50">{creating?"创建中…":"创建管理员"}</button>
        </form>}
      </div>}

      {/* Filters */}
      <div className="admin-toolbar">
        <div className="relative flex-1 max-w-sm">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <input
            type="text"
            placeholder={t("admin.searchUser")}
            className="h-10 w-full rounded-lg border border-input bg-background pl-9 pr-4 text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-ring"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
      </div>

      {/* Table */}
      <div className="overflow-hidden rounded-xl border border-border bg-card shadow-sm">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-border bg-muted/30">
                <th className="px-4 py-3 text-left font-medium text-muted-foreground">{t("admin.usernameLabel")}</th>
                <th className="px-4 py-3 text-left font-medium text-muted-foreground">{t("admin.emailLabel")}</th>
                <th className="px-4 py-3 text-left font-medium text-muted-foreground">{t("admin.role")}</th>
                <th className="px-4 py-3 text-left font-medium text-muted-foreground">{t("admin.pointsLabel")}</th>
                <th className="px-4 py-3 text-left font-medium text-muted-foreground">{t("admin.statusLabel")}</th>
                <th className="px-4 py-3 text-left font-medium text-muted-foreground">{t("admin.registeredAt")}</th>
                <th className="px-4 py-3 text-right font-medium text-muted-foreground">{t("admin.actions")}</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr>
                  <td colSpan={7} className="py-12">
                    <div className="flex items-center justify-center">
                      <div className="h-6 w-6 animate-spin rounded-full border-2 border-primary border-t-transparent" />
                    </div>
                  </td>
                </tr>
              ) : users.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-8 text-center text-sm text-muted-foreground">{t("admin.noUserData")}</td>
                </tr>
              ) : (
                users.map((user) => (
                  <tr key={user.id} className="border-b border-border/50 last:border-0 hover:bg-muted/20 transition-colors">
                    <td className="px-4 py-3 font-medium text-foreground">{user.username}</td>
                    <td className="px-4 py-3 text-muted-foreground">{user.email}</td>
                    <td className="px-4 py-3 text-foreground">{user.role}</td>
                    <td className="px-4 py-3 text-foreground">{user.points}</td>
                    <td className="px-4 py-3">
                      <span
                        className={cn(
                          "rounded-full px-2.5 py-0.5 text-xs font-medium",
                          user.is_deleted === 0
                            ? "bg-emerald-500/10 text-emerald-600"
                            : "bg-red-500/10 text-red-500"
                        )}
                      >
                        {user.is_deleted === 0 ? t("admin.normal") : t("admin.banned")}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-muted-foreground">
                      {new Date(user.created_at).toLocaleDateString()}
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex items-center justify-end">
                        {user.id === currentUser?.id ? (
                          <span className="px-2.5 py-1.5 text-xs text-muted-foreground">当前账号</span>
                        ) : (
                        <button
                          type="button"
                          disabled={!currentUser}
                          className={cn(
                            "flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors",
                            user.is_deleted === 0
                              ? "text-red-500 hover:bg-red-500/10"
                              : "text-emerald-600 hover:bg-emerald-500/10"
                          )}
                          onClick={() => handleToggleStatus(user)}
                        >
                          {user.is_deleted === 0 ? (
                            <>
                              <UserX className="h-3.5 w-3.5" />
                              {t("admin.ban")}
                            </>
                          ) : (
                            <>
                              <UserCheck className="h-3.5 w-3.5" />
                              {t("admin.unban")}
                            </>
                          )}
                        </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
        <div className="flex items-center justify-between border-t border-border px-4 py-3">
          <span className="text-sm text-muted-foreground">{t("admin.totalRecords")} {total} {t("admin.totalUsers")}</span>
          {totalPages > 1 && (
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => setCurrentPage(p => Math.max(1, p - 1))}
                disabled={currentPage === 1}
                className="flex h-8 w-8 items-center justify-center rounded-md border border-input text-muted-foreground hover:bg-accent disabled:opacity-50"
              >
                <ChevronLeft className="h-4 w-4" />
              </button>
              {Array.from({ length: totalPages }, (_, i) => i + 1).map((page) => (
                <button
                  key={page}
                  type="button"
                  onClick={() => setCurrentPage(page)}
                  className={cn(
                    "flex h-8 w-8 items-center justify-center rounded-md text-sm font-medium",
                    currentPage === page
                      ? "bg-primary text-primary-foreground"
                      : "border border-input text-foreground hover:bg-accent"
                  )}
                >
                  {page}
                </button>
              ))}
              <button
                type="button"
                onClick={() => setCurrentPage(p => Math.min(totalPages, p + 1))}
                disabled={currentPage === totalPages}
                className="flex h-8 w-8 items-center justify-center rounded-md border border-input text-muted-foreground hover:bg-accent disabled:opacity-50"
              >
                <ChevronRight className="h-4 w-4" />
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
