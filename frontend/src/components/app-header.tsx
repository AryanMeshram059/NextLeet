import { RefreshCwIcon } from "lucide-react"

import { CookieBanner } from "@/components/cookie-banner"
import { Button } from "@/components/ui/button"
import {
  NavigationMenu,
  NavigationMenuItem,
  NavigationMenuLink,
  NavigationMenuList,
} from "@/components/ui/navigation-menu"
import { SidebarTrigger } from "@/components/ui/sidebar"
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip"
import { useAppState } from "@/lib/app-state"
import { syncLabel } from "@/lib/format"
import { href, type Route } from "@/lib/router"
import { cn } from "@/lib/utils"

const LINKS: { route: Route; label: string }[] = [
  { route: "home", label: "Home" },
  { route: "progress", label: "Progress" },
  { route: "topics", label: "Topics" },
  { route: "settings", label: "Settings" },
]

// A clean top bar: the sidebar toggle on the left; nav links and a square
// sync button on the right.
export function AppHeader({
  route,
  showSidebarTrigger,
}: {
  route?: Route
  showSidebarTrigger?: boolean
}) {
  const { status, syncing, syncError, sync } = useAppState()
  const ready = !!status?.username && !!status?.onboarded

  return (
    <>
      <header className="sticky top-0 z-50 flex h-(--header-height) w-full shrink-0 items-center gap-2 border-b bg-card px-4 md:px-6">
        {showSidebarTrigger && <SidebarTrigger />}

        {ready && (
          <div className="ml-auto flex items-center gap-2">
            <NavigationMenu>
              <NavigationMenuList>
                {LINKS.map((l) => (
                  <NavigationMenuItem key={l.route}>
                    <NavigationMenuLink
                      href={href(l.route)}
                      active={route === l.route}
                      className="type-body-sm rounded-full px-3 py-1.5 text-muted-foreground hover:bg-accent hover:text-foreground focus:bg-transparent focus-visible:bg-accent data-active:bg-accent data-active:text-foreground data-active:focus:bg-accent"
                    >
                      {l.label}
                    </NavigationMenuLink>
                  </NavigationMenuItem>
                ))}
              </NavigationMenuList>
            </NavigationMenu>

            <Tooltip>
              <TooltipTrigger
                render={
                  <Button
                    variant="outline"
                    size="icon-sm"
                    aria-label="Sync with LeetCode"
                    onClick={() => sync()}
                    disabled={syncing}
                    className={cn(syncError && "text-destructive")}
                  />
                }
              >
                <RefreshCwIcon className={cn(syncing && "animate-spin")} />
              </TooltipTrigger>
              <TooltipContent>
                {syncing
                  ? "Syncing with LeetCode…"
                  : syncError
                    ? `Sync failed: ${syncError}`
                    : `Sync with LeetCode · ${syncLabel(status?.last_synced).toLowerCase()}`}
              </TooltipContent>
            </Tooltip>
          </div>
        )}
      </header>
      <CookieBanner />
    </>
  )
}
