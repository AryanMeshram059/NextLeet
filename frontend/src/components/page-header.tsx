import * as React from "react"

import { cn } from "@/lib/utils"

// Mono eyebrow + sentence-case, period-terminated display headline (DESIGN.md voice).
export function PageHeader({
  eyebrow,
  title,
  description,
  actions,
  size = "lg",
  className,
}: {
  eyebrow: string
  title: string
  description?: React.ReactNode
  actions?: React.ReactNode
  size?: "xl" | "lg" | "md"
  className?: string
}) {
  return (
    <div className={cn("flex items-end justify-between gap-4", className)}>
      <div className="flex min-w-0 flex-col gap-2">
        <span className="type-caption-mono text-mute">{eyebrow}</span>
        <h1
          className={cn(
            size === "xl" && "type-display-xl",
            size === "lg" && "type-display-lg",
            size === "md" && "type-display-md"
          )}
        >
          {title}
        </h1>
        {description && (
          <p className="type-body-sm max-w-2xl text-muted-foreground">{description}</p>
        )}
      </div>
      {actions && <div className="flex shrink-0 items-center gap-2">{actions}</div>}
    </div>
  )
}

// Small mono label used for pane and section eyebrows.
export function Eyebrow({ className, ...props }: React.ComponentProps<"span">) {
  return <span className={cn("type-caption-mono text-mute", className)} {...props} />
}
