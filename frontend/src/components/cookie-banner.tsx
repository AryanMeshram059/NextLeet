import { CookieIcon } from "lucide-react"

import { Button } from "@/components/ui/button"
import { useAppState } from "@/lib/app-state"
import { href } from "@/lib/router"
import { cn } from "@/lib/utils"

// A thin full-width ribbon shown right beneath the top bar when the saved
// LeetCode cookie has expired.
export function CookieBanner({ className }: { className?: string }) {
  const { status } = useAppState()
  if (!status?.cookie_expired) return null
  return (
    <div
      role="status"
      className={cn(
        "flex w-full shrink-0 items-center gap-3 border-b bg-warning-soft px-4 py-1.5 text-sm text-warning md:px-6",
        className
      )}
    >
      <CookieIcon className="size-4 shrink-0" />
      <p className="min-w-0 flex-1 truncate">
        <span className="font-medium">Your LeetCode cookie has expired.</span>{" "}
        <span className="opacity-80">Paste a fresh one to keep your solved list and exact tries up to date.</span>
      </p>
      <Button
        size="xs"
        variant="outline"
        className="shrink-0"
        render={<a href={`${href("settings")}?focus=cookie`} />}
        nativeButton={false}
      >
        Update cookie
      </Button>
    </div>
  )
}
