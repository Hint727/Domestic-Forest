"use client"

import Link from "next/link"
import { useEffect, useMemo, useRef, useState } from "react"
import {
  AlertCircle,
  ChevronDown,
  ChevronRight,
  ChevronsDownUp,
  ChevronsUpDown,
  Edit,
  Folder,
  FolderOpen,
  Plus,
  Search,
  Trash2,
} from "lucide-react"
import { toast } from "sonner"
import { cn } from "@/lib/utils"
import { adminCategoryApi, withMockFallback } from "@/services/api"
import { mockCategories } from "@/lib/mock-data"
import { useLocale } from "@/lib/context"
import { Modal } from "@/components/ui/modal"
import type { Category } from "@/types"
import { AdminPageHeader } from "@/components/admin/admin-page-header"

type EditorMode = "create" | "edit" | null

function sortCategories(items: Category[]) {
  return [...items].sort((a, b) => a.sort_order - b.sort_order || a.name.localeCompare(b.name, "zh-CN"))
}

export default function AdminCategoriesPage() {
  const { t } = useLocale()
  const [categories, setCategories] = useState<Category[]>([])
  const [loading, setLoading] = useState(true)
  const [query, setQuery] = useState("")
  const [expanded, setExpanded] = useState<Set<string>>(new Set())
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [editorMode, setEditorMode] = useState<EditorMode>(null)
  const [editId, setEditId] = useState<string | null>(null)
  const [showDeleteConfirm, setShowDeleteConfirm] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const [formData, setFormData] = useState({ name: "", icon_url: "", parent_id: "", sort_order: "" })
  const [formErrors, setFormErrors] = useState<Record<string, boolean>>({})
  const nameRef = useRef<HTMLInputElement>(null)

  const byParent = useMemo(() => {
    const map = new Map<string | null, Category[]>()
    for (const category of categories) {
      const parentId = category.parent_id || null
      map.set(parentId, [...(map.get(parentId) || []), category])
    }
    for (const [key, items] of map) map.set(key, sortCategories(items))
    return map
  }, [categories])

  const byId = useMemo(() => new Map(categories.map(category => [category.id, category])), [categories])
  const selectedCategory = selectedId ? byId.get(selectedId) || null : null
  const deletingCategory = showDeleteConfirm ? byId.get(showDeleteConfirm) || null : null

  const searchVisibleIds = useMemo(() => {
    const keyword = query.trim().toLocaleLowerCase()
    if (!keyword) return null
    const visible = new Set<string>()
    for (const category of categories) {
      const path = (category.path?.join(" / ") || category.name).toLocaleLowerCase()
      if (!path.includes(keyword)) continue
      visible.add(category.id)
      let parentId = category.parent_id
      while (parentId) {
        visible.add(parentId)
        parentId = byId.get(parentId)?.parent_id
      }
    }
    return visible
  }, [byId, categories, query])

  const invalidParentIds = useMemo(() => {
    const ids = new Set<string>()
    if (!editId) return ids
    const visit = (id: string) => {
      if (ids.has(id)) return
      ids.add(id)
      for (const child of byParent.get(id) || []) visit(child.id)
    }
    visit(editId)
    return ids
  }, [byParent, editId])

  const fetchCategories = async () => {
    try {
      const data = await withMockFallback(
        () => adminCategoryApi.getList(),
        () => [...mockCategories]
      )
      setCategories(data)
      setExpanded(current => current.size ? current : new Set(data.filter(item => !item.parent_id).map(item => item.id)))
    } catch {
      setCategories([])
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => { fetchCategories() }, [])

  const openCreate = (parent?: Category | null) => {
    setEditorMode("create")
    setEditId(null)
    setSelectedId(parent?.id || null)
    setFormData({ name: "", icon_url: "", parent_id: parent?.id || "", sort_order: "10" })
    setFormErrors({})
    if (parent) setExpanded(current => new Set(current).add(parent.id))
    requestAnimationFrame(() => nameRef.current?.focus())
  }

  const openEdit = (category: Category) => {
    setSelectedId(category.id)
    setEditId(category.id)
    setEditorMode("edit")
    setFormData({ name: category.name, icon_url: category.icon_url || "", parent_id: category.parent_id || "", sort_order: String(category.sort_order) })
    setFormErrors({})
  }

  const handleSave = async () => {
    if (!formData.name.trim()) {
      setFormErrors({ name: true })
      toast.error("请输入分类名称")
      nameRef.current?.focus()
      return
    }
    setFormErrors({})
    setSaving(true)
    try {
      if (editId) {
        await withMockFallback(
          () => adminCategoryApi.update(editId, {
            name: formData.name.trim(),
            icon_url: formData.icon_url.trim(),
            parent_id: formData.parent_id || null,
            sort_order: Number.parseInt(formData.sort_order, 10) || 0,
          }),
          () => null
        )
        toast.success("分类已更新")
      } else {
        const result = await withMockFallback(
          () => adminCategoryApi.create({
            name: formData.name.trim(),
            icon_url: formData.icon_url.trim(),
            parent_id: formData.parent_id || null,
            sort_order: Number.parseInt(formData.sort_order, 10) || 0,
          }),
          () => ({ id: "" })
        )
        if (formData.parent_id) setExpanded(current => new Set(current).add(formData.parent_id))
        if (result.id) setSelectedId(result.id)
        toast.success("分类已创建")
      }
      setEditorMode(null)
      setEditId(null)
      setFormData({ name: "", icon_url: "", parent_id: "", sort_order: "" })
      await fetchCategories()
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : "保存失败")
    } finally {
      setSaving(false)
    }
  }

  const requestDelete = (category: Category) => {
    const childCount = byParent.get(category.id)?.length || 0
    if (childCount > 0) {
      toast.error(`请先处理该分类下的 ${childCount} 个子分类`)
      return
    }
    setShowDeleteConfirm(category.id)
  }

  const handleDelete = async (id: string) => {
    try {
      await withMockFallback(() => adminCategoryApi.delete(id), () => null)
      toast.success("分类已删除")
      setShowDeleteConfirm(null)
      if (selectedId === id) {
        setSelectedId(null)
        setEditorMode(null)
      }
      await fetchCategories()
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : "删除失败；请确认分类下没有商品")
    }
  }

  const toggleExpanded = (id: string) => {
    setExpanded(current => {
      const next = new Set(current)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  const renderTree = (parentId: string | null, depth = 0) => {
    const items = byParent.get(parentId) || []
    return items.map(category => {
      if (searchVisibleIds && !searchVisibleIds.has(category.id)) return null
      const children = byParent.get(category.id) || []
      const hasChildren = children.length > 0
      const isExpanded = query.trim() ? true : expanded.has(category.id)
      const isSelected = selectedId === category.id
      return (
        <div key={category.id}>
          <div
            className={cn(
              "group flex min-h-11 items-center gap-2 rounded-lg border border-transparent pr-2 transition-colors",
              isSelected ? "border-primary/20 bg-primary/10" : "hover:bg-accent/70"
            )}
            style={{ paddingLeft: `${8 + depth * 24}px` }}
          >
            <button
              type="button"
              aria-label={isExpanded ? "收起子分类" : "展开子分类"}
              className={cn("flex h-8 w-8 shrink-0 items-center justify-center rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring", !hasChildren && "invisible")}
              onClick={() => toggleExpanded(category.id)}
            >
              {isExpanded ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
            </button>
            <button
              type="button"
              className="flex min-w-0 flex-1 items-center gap-2 py-2 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              onClick={() => openEdit(category)}
            >
              {hasChildren && isExpanded ? <FolderOpen className="h-4 w-4 shrink-0 text-primary" /> : <Folder className="h-4 w-4 shrink-0 text-primary" />}
              <span className="truncate text-sm font-medium text-foreground">{category.name}</span>
              {hasChildren && <span className="rounded-full bg-muted px-2 py-0.5 text-[11px] text-muted-foreground">{children.length}</span>}
            </button>
            <div className="flex shrink-0 items-center gap-0.5">
              {(category.level || depth + 1) < 3 && (
                <button type="button" className="rounded-md p-1.5 text-muted-foreground hover:bg-background hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" onClick={() => openCreate(category)} title="添加子分类" aria-label={`在 ${category.name} 下添加子分类`}>
                  <Plus className="h-4 w-4" />
                </button>
              )}
              <button type="button" className="rounded-md p-1.5 text-muted-foreground hover:bg-background hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" onClick={() => openEdit(category)} title="编辑" aria-label={`编辑 ${category.name}`}>
                <Edit className="h-4 w-4" />
              </button>
              <button type="button" className="rounded-md p-1.5 text-muted-foreground hover:bg-destructive/10 hover:text-destructive focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" onClick={() => requestDelete(category)} title="删除" aria-label={`删除 ${category.name}`}>
                <Trash2 className="h-4 w-4" />
              </button>
            </div>
          </div>
          {hasChildren && isExpanded && <div>{renderTree(category.id, depth + 1)}</div>}
        </div>
      )
    })
  }

  if (loading) {
    return (
      <div className="flex flex-col gap-6">
        <div><h1 className="text-2xl font-bold text-foreground">{t("admin.categories")}</h1><p className="text-sm text-muted-foreground">{t("admin.manageCategories")}</p></div>
        <div className="flex items-center justify-center py-24"><div className="h-6 w-6 animate-spin rounded-full border-2 border-primary border-t-transparent" /></div>
      </div>
    )
  }

  const parentOptions = categories.filter(item => !invalidParentIds.has(item.id) && (item.level || 1) < 3)
  const activePath = editorMode === "create" && formData.parent_id
    ? [...(byId.get(formData.parent_id)?.path || []), "新分类"]
    : selectedCategory?.path || []

  return (
    <div className="flex flex-col gap-6">
      <AdminPageHeader icon={FolderOpen} eyebrow="CATALOG STRUCTURE" title={t("admin.categories")} description="按业务分类、平台和商品类型管理三级目录" actions={
        <button type="button" className="flex items-center justify-center gap-2 rounded-lg bg-primary px-4 py-2.5 text-sm font-medium text-primary-foreground shadow-sm transition-colors hover:bg-primary/90" onClick={() => openCreate(null)}>
          <Plus className="h-4 w-4" />添加一级分类
        </button>
      } />

      <div className="grid min-h-[620px] grid-cols-1 overflow-hidden rounded-2xl border border-border/70 bg-card shadow-sm lg:grid-cols-[minmax(420px,3fr)_minmax(320px,2fr)]">
        <section className="border-b border-border lg:border-b-0 lg:border-r" aria-label="分类树">
          <div className="flex flex-col gap-3 border-b border-border p-4">
            <div className="relative">
              <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <input value={query} onChange={event => setQuery(event.target.value)} className="h-10 w-full rounded-lg border border-input bg-background pl-9 pr-9 text-sm outline-none focus:ring-2 focus:ring-ring" placeholder="搜索分类名称或完整路径" aria-label="搜索分类" />
              {query && <button type="button" onClick={() => setQuery("")} className="absolute right-3 top-1/2 -translate-y-1/2 text-xs text-muted-foreground hover:text-foreground">清空</button>}
            </div>
            <div className="flex items-center justify-between text-xs text-muted-foreground">
              <span>共 {categories.length} 个分类，最多三级</span>
              <div className="flex gap-1">
                <button type="button" onClick={() => setExpanded(new Set(categories.map(item => item.id)))} className="flex items-center gap-1 rounded-md px-2 py-1 hover:bg-accent hover:text-foreground"><ChevronsUpDown className="h-3.5 w-3.5" />全部展开</button>
                <button type="button" onClick={() => setExpanded(new Set())} className="flex items-center gap-1 rounded-md px-2 py-1 hover:bg-accent hover:text-foreground"><ChevronsDownUp className="h-3.5 w-3.5" />全部收起</button>
              </div>
            </div>
          </div>
          <div className="max-h-[70vh] overflow-y-auto p-3">
            {categories.length === 0 ? (
              <div className="flex flex-col items-center gap-3 py-20 text-center"><Folder className="h-9 w-9 text-muted-foreground/50" /><div><p className="text-sm font-medium">还没有分类</p><p className="mt-1 text-xs text-muted-foreground">先创建一个一级业务分类</p></div></div>
            ) : searchVisibleIds?.size === 0 ? (
              <div className="py-20 text-center text-sm text-muted-foreground">没有找到匹配的分类</div>
            ) : renderTree(null)}
          </div>
        </section>

        <aside className="bg-muted/20" aria-label="分类编辑面板">
          {editorMode ? (
            <div className="flex h-full flex-col">
              <div className="border-b border-border p-5">
                <p className="text-xs text-muted-foreground">{activePath.join(" / ") || "一级分类"}</p>
                <h2 className="mt-1 text-lg font-semibold text-foreground">{editorMode === "edit" ? "编辑分类" : "新增分类"}</h2>
              </div>
              <div className="flex flex-1 flex-col gap-5 p-5">
                <div className="flex flex-col gap-1.5">
                  <label htmlFor="category-name" className="text-sm font-medium text-foreground">分类名称 <span className="text-destructive">*</span></label>
                  <input id="category-name" ref={nameRef} type="text" maxLength={40} className={cn("h-10 rounded-lg border bg-background px-3 text-sm text-foreground outline-none focus:ring-2", formErrors.name ? "border-destructive ring-destructive/20" : "border-input focus:ring-ring")} placeholder="例如：Twitter / X" value={formData.name} onChange={event => { setFormData({ ...formData, name: event.target.value }); setFormErrors(previous => ({ ...previous, name: false })) }} />
                  <p className="text-xs text-muted-foreground">建议只填写当前层级名称，不要重复完整路径。</p>
                </div>
                <div className="flex flex-col gap-1.5">
                  <label htmlFor="category-icon" className="text-sm font-medium">分类图标</label>
                  <input id="category-icon" type="url" value={formData.icon_url} onChange={event=>setFormData({...formData,icon_url:event.target.value})} placeholder="https://example.com/icon.png" className="h-10 rounded-lg border border-input bg-background px-3 text-sm outline-none focus:ring-2 focus:ring-ring"/>
                  <p className="text-xs text-muted-foreground">填写 HTTPS 图片直链，建议使用 128×128 透明 PNG/WebP。清空可恢复默认图标。</p>
                  {formData.icon_url && <img src={formData.icon_url} alt="分类图标预览" className="h-12 w-12 rounded-lg border border-border object-contain p-1"/>}
                </div>
                <div className="flex flex-col gap-1.5">
                  <label htmlFor="category-parent" className="text-sm font-medium text-foreground">上级分类</label>
                  <select id="category-parent" className="h-10 rounded-lg border border-input bg-background px-3 text-sm text-foreground outline-none focus:ring-2 focus:ring-ring" value={formData.parent_id} onChange={event => setFormData({ ...formData, parent_id: event.target.value })}>
                    <option value="">无（一级分类）</option>
                    {parentOptions.map(item => <option key={item.id} value={item.id}>{item.path?.join(" / ") || item.name}</option>)}
                  </select>
                  <p className="text-xs text-muted-foreground">最多三级：业务分类 / 平台 / 商品类型。</p>
                </div>
                <div className="flex flex-col gap-1.5">
                  <label htmlFor="category-sort" className="text-sm font-medium text-foreground">同级排序</label>
                  <input id="category-sort" type="number" min="0" className="h-10 rounded-lg border border-input bg-background px-3 text-sm text-foreground outline-none focus:ring-2 focus:ring-ring" value={formData.sort_order} onChange={event => setFormData({ ...formData, sort_order: event.target.value })} />
                  <p className="text-xs text-muted-foreground">数字越小越靠前，建议按 10、20、30 留出调整空间。</p>
                </div>
                <div className="mt-auto flex flex-wrap items-center justify-between gap-3 border-t border-border pt-5">
                  {editorMode === "edit" && selectedCategory && <Link className="rounded-lg bg-primary/10 px-3 py-2 text-sm font-medium text-primary" href={`/admin/products?category=${encodeURIComponent(selectedCategory.id)}&create=1`}>在此分类添加商品</Link>}
                  {editorMode === "edit" && selectedCategory ? (
                    <button type="button" className="flex items-center gap-2 rounded-lg px-3 py-2 text-sm text-destructive hover:bg-destructive/10" onClick={() => requestDelete(selectedCategory)}><Trash2 className="h-4 w-4" />删除分类</button>
                  ) : <span />}
                  <div className="flex gap-2">
                    <button type="button" className="rounded-lg border border-input bg-background px-4 py-2 text-sm font-medium hover:bg-accent" onClick={() => { setEditorMode(null); setEditId(null) }}>取消</button>
                    <button type="button" className="rounded-lg bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90 disabled:opacity-50" onClick={handleSave} disabled={saving}>{saving ? "保存中…" : "保存分类"}</button>
                  </div>
                </div>
              </div>
            </div>
          ) : (
            <div className="flex h-full min-h-80 flex-col items-center justify-center gap-3 p-8 text-center">
              <FolderOpen className="h-10 w-10 text-muted-foreground/40" />
              <div><h2 className="text-base font-semibold text-foreground">选择一个分类进行管理</h2><p className="mt-1 max-w-xs text-sm text-muted-foreground">可以编辑名称和上级分类，也可以直接在分类树中添加子分类。</p></div>
              <button type="button" onClick={() => openCreate(null)} className="mt-2 flex items-center gap-2 rounded-lg border border-input bg-background px-4 py-2 text-sm font-medium hover:bg-accent"><Plus className="h-4 w-4" />添加一级分类</button>
            </div>
          )}
        </aside>
      </div>

      <Modal open={showDeleteConfirm !== null} onClose={() => setShowDeleteConfirm(null)} className="max-w-md">
        <div className="flex flex-col gap-4 p-6">
          <div className="flex items-start gap-3">
            <div className="rounded-full bg-destructive/10 p-2"><AlertCircle className="h-5 w-5 text-destructive" /></div>
            <div className="flex-1">
              <h3 className="text-base font-semibold text-foreground">确认删除分类？</h3>
              <p className="mt-1 text-sm font-medium text-foreground">{deletingCategory?.path?.join(" / ") || deletingCategory?.name}</p>
              <p className="mt-2 text-sm text-muted-foreground">删除后无法恢复。如果该分类仍有关联商品，系统会拒绝删除，请先迁移或下架商品。</p>
            </div>
          </div>
          <div className="flex justify-end gap-3">
            <button type="button" className="rounded-lg border border-input bg-transparent px-4 py-2 text-sm font-medium text-foreground hover:bg-accent" onClick={() => setShowDeleteConfirm(null)}>{t("admin.cancel")}</button>
            <button type="button" className="rounded-lg bg-destructive px-4 py-2 text-sm font-medium text-destructive-foreground hover:bg-destructive/90" onClick={() => showDeleteConfirm && handleDelete(showDeleteConfirm)}>{t("admin.delete")}</button>
          </div>
        </div>
      </Modal>
    </div>
  )
}
