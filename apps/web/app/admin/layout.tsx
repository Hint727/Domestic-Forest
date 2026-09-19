"use client"

import React, { useState } from "react"
import { AdminSidebar } from "@/components/layout/admin-sidebar"
import { useRequireAdmin } from "@/lib/hooks"
import { cn } from "@/lib/utils"

export default function AdminLayout({ children }: { children: React.ReactNode }) {
  const user = useRequireAdmin()
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false)

  if (!user) return null

  return (
    <div className="admin-shell min-h-screen bg-muted/25">
      <AdminSidebar collapsed={sidebarCollapsed} onCollapsedChange={setSidebarCollapsed} />
      <main className={cn("min-h-screen transition-[margin] duration-200", sidebarCollapsed ? "md:ml-20" : "md:ml-[264px]")}>
        <div className="admin-content mx-auto w-full max-w-[1680px] p-4 pt-20 sm:p-6 sm:pt-20 md:pt-6 lg:p-8">{children}</div>
      </main>
    </div>
  )
}
