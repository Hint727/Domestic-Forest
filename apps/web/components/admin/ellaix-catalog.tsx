"use client"

import { useState } from "react"
import { adminProductApi } from "@/services/api"

export function EllaixCatalog({onSelect,busy}:{onSelect:(code:string)=>void;busy:boolean}) {
  const [categories,setCategories]=useState<Awaited<ReturnType<typeof adminProductApi.ellaixCatalog>>>([])
  const [loading,setLoading]=useState(false),[error,setError]=useState("")
  const [keyword,setKeyword]=useState(""),[race,setRace]=useState(""),[sku,setSku]=useState("")
  const load=async()=>{setLoading(true);setError("");try{setCategories(await adminProductApi.ellaixCatalog())}catch(e){setError(e instanceof Error?e.message:"目录读取失败")}finally{setLoading(false)}}
  const select=(code:string)=>{
    try {
      const options=sku.trim()?JSON.parse(sku):undefined
      if(options && (Array.isArray(options)||typeof options!=="object"))throw new Error("SKU 请填写名称和值组成的对象")
      onSelect(race.trim()||options?JSON.stringify({code,race:race.trim()||undefined,sku:options}):code)
      setError("")
    }catch(e){setError(e instanceof Error?e.message:"SKU 配置格式错误")}
  }
  return <div className="col-span-2 min-w-0 space-y-3 rounded-lg border border-border p-3 text-xs">
    <div className="flex flex-wrap items-center justify-between gap-2"><span className="font-semibold">ELLAIXSHOP 商品目录</span><button type="button" disabled={loading||busy} onClick={()=>void load()} className="rounded-lg border px-3 py-2 font-medium text-primary disabled:opacity-50">{loading?"正在读取…":"读取全部可对接商品"}</button></div>
    <p className="text-muted-foreground">请先配置服务端商户 ID、密钥和结算币种。选中商品后会检测并填充资料，售价由你设置。要求买家填写额外资料的商品会提示暂不可接入。</p>
    {error&&<p role="alert" className="break-words text-destructive">{error}</p>}
    {categories.length>0&&<>
      <input aria-label="搜索上游商品" value={keyword} onChange={e=>setKeyword(e.target.value)} placeholder="搜索商品名称或编码" className="h-9 w-full rounded-lg border bg-background px-3"/>
      <details className="rounded-lg bg-muted/30 p-2"><summary className="cursor-pointer text-muted-foreground">种类与 SKU（仅多规格商品需要）</summary><div className="mt-2 grid gap-2 sm:grid-cols-2"><label>商品种类<input value={race} onChange={e=>setRace(e.target.value)} placeholder="例如：月卡；须与供应商完全一致" className="mt-1 h-9 w-full rounded border bg-background px-2"/></label><label>SKU 组合<textarea value={sku} onChange={e=>setSku(e.target.value)} placeholder={'例如：{"地区":"美国"}'} className="mt-1 w-full rounded border bg-background p-2"/></label></div></details>
      <div className="max-h-64 overflow-y-auto overscroll-contain rounded-lg border">
        {categories.map(category=>{const products=category.children.filter(p=>`${p.name} ${p.code}`.toLowerCase().includes(keyword.toLowerCase()));return products.length>0&&<div key={category.id}><p className="sticky top-0 bg-muted px-3 py-2 font-medium">{category.name}</p>{products.map(p=><button key={p.code} type="button" disabled={busy} onClick={()=>select(p.code)} className="flex w-full items-center justify-between gap-3 border-t px-3 py-2 text-left hover:bg-primary/5 disabled:opacity-50"><span className="min-w-0"><span className="block break-words">{p.name}</span><span className="block break-all text-muted-foreground">编码：{p.code}</span></span><span className="shrink-0 text-primary">检测并添加</span></button>)}</div>})}
      </div>
    </>}
  </div>
}
