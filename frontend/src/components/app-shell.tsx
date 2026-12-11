import * as React from "react"
import { usePanelRef } from "react-resizable-panels"

import { AppHeader } from "@/components/app-header"
import { DoneSidebar } from "@/components/done-sidebar"
import {
  ResizableHandle,
  ResizablePanel,
  ResizablePanelGroup,
} from "@/components/ui/resizable"
import { useSidebar } from "@/components/ui/sidebar"
import type { Route } from "@/lib/router"

// The layout for every signed-in page: the full-height, resizable done-problems
// sidebar on the left; the top bar and the page itself on the right.
export function AppShell({
  route,
  scroll = true,
  children,
}: {
  route: Route
  /** false when the page manages its own scrolling (Home). */
  scroll?: boolean
  children: React.ReactNode
}) {
  const { open, setOpen } = useSidebar()
  const leftRef = usePanelRef()

  // The top bar's sidebar button collapses/expands the left pane.
  React.useEffect(() => {
    const panel = leftRef.current
    if (!panel) return
    if (open && panel.isCollapsed()) panel.expand()
    if (!open && !panel.isCollapsed()) panel.collapse()
  }, [open, leftRef])

  return (
    <ResizablePanelGroup orientation="horizontal" className="h-svh! overflow-hidden">
      <ResizablePanel
        panelRef={leftRef}
        defaultSize="22"
        minSize="15"
        maxSize="35"
        collapsible
        collapsedSize="0"
        onResize={() => {
          const collapsed = leftRef.current?.isCollapsed() ?? false
          if (collapsed === open) setOpen(!collapsed)
        }}
      >
        <DoneSidebar collapsible="none" className="h-full w-full" />
      </ResizablePanel>
      <ResizableHandle withHandle />
      <ResizablePanel defaultSize="78" minSize="50" className="flex flex-col">
        <AppHeader route={route} showSidebarTrigger />
        <div className={scroll ? "min-h-0 flex-1 overflow-y-auto" : "flex min-h-0 min-w-0 flex-1 overflow-hidden"}>
          {children}
        </div>
      </ResizablePanel>
    </ResizablePanelGroup>
  )
}
