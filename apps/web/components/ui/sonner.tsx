'use client'

import React from "react"

import { useTheme } from '@/lib/context'
import { Toaster as Sonner } from 'sonner'
import { usePathname } from 'next/navigation'

type ToasterProps = React.ComponentProps<typeof Sonner>

const Toaster = ({ ...props }: ToasterProps) => {
  const { theme } = useTheme()

  const pathname = usePathname()
  const compact = pathname.startsWith("/admin") || pathname === "/register" || pathname === "/checkout" || pathname.startsWith("/pay/")

  return (
    <Sonner
      theme={theme as ToasterProps['theme']}
      className="toaster group"
      closeButton={!compact}
      duration={compact ? 2200 : 4000}
      toastOptions={{
        classNames: {
          toast:
            compact ? 'forest-admin-toast' : 'group toast group-[.toaster]:bg-background group-[.toaster]:text-foreground group-[.toaster]:border-border group-[.toaster]:shadow-lg',
          description: 'group-[.toast]:text-muted-foreground',
          actionButton:
            'group-[.toast]:bg-primary group-[.toast]:text-primary-foreground',
          cancelButton:
            'group-[.toast]:bg-muted group-[.toast]:text-muted-foreground',
        },
      }}
      {...props}
    />
  )
}

export { Toaster }
