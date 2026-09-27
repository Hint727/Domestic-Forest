import type { ReactNode } from "react"
import type { LucideIcon } from "lucide-react"

interface AdminPageHeaderProps {
  icon: LucideIcon
  eyebrow: string
  title: string
  description: string
  actions?: ReactNode
}

export function AdminPageHeader({ icon: Icon, eyebrow, title, description, actions }: AdminPageHeaderProps) {
  return (
    <header className="admin-page-header">
      <div className="flex min-w-0 items-start gap-3.5">
        <div className="admin-page-header-icon" aria-hidden="true">
          <Icon className="h-5 w-5" />
        </div>
        <div className="min-w-0">
          <p className="admin-page-kicker">{eyebrow}</p>
          <h1>{title}</h1>
          <p className="admin-page-description">{description}</p>
        </div>
      </div>
      {actions ? <div className="admin-page-actions">{actions}</div> : null}
    </header>
  )
}
