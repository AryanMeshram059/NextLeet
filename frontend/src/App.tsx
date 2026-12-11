import * as React from "react"

import { AppHeader } from "@/components/app-header"
import { AppShell } from "@/components/app-shell"
import { TopicPicker } from "@/components/topic-picker"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { SidebarProvider } from "@/components/ui/sidebar"
import { Spinner } from "@/components/ui/spinner"
import { Toaster } from "@/components/ui/sonner"
import { TooltipProvider } from "@/components/ui/tooltip"
import { api } from "@/lib/api"
import { AppStateProvider, useAppState } from "@/lib/app-state"
import { useRoute } from "@/lib/router"
import { CookieHelpPage } from "@/pages/cookie-help"
import { HomePage } from "@/pages/home"
import { ProgressPage } from "@/pages/progress"
import { SettingsPage } from "@/pages/settings"
import { SignupPage } from "@/pages/signup"
import { TopicsPage } from "@/pages/topics"

export function App() {
  return (
    <TooltipProvider>
      <AppStateProvider>
        <Shell />
        <Toaster position="bottom-center" />
      </AppStateProvider>
    </TooltipProvider>
  )
}

function Shell() {
  const { status, statusError, refreshStatus } = useAppState()
  const route = useRoute()
  // The first LeetCode download runs while the user picks topics.
  const [download, setDownload] = React.useState<Promise<unknown> | null>(null)

  let view: React.ReactNode
  if (route === "cookie-help") {
    // A standalone help page, opened in its own tab from the sign-up form:
    // no sidebar and no top bar.
    return <CookieHelpPage />
  } else if (!status) {
    view = statusError ? (
      <div className="flex flex-1 items-center justify-center p-6">
        <Alert variant="destructive" className="max-w-md">
          <AlertTitle>Can't reach NextLeet</AlertTitle>
          <AlertDescription>
            {statusError} Start it with <code>python main.py serve</code>.
          </AlertDescription>
          <Button size="sm" variant="outline" className="mt-3 w-fit" onClick={() => refreshStatus()}>
            Try again
          </Button>
        </Alert>
      </div>
    ) : (
      <div className="flex flex-1 items-center justify-center">
        <Spinner />
      </div>
    )
  } else if (!status.username) {
    view = (
      <SignupPage
        onDone={() => {
          setDownload(api.sync())
          refreshStatus()
        }}
      />
    )
  } else if (!status.onboarded) {
    view = <TopicPicker mode="onboarding" download={download} onSaved={() => refreshStatus()} />
  } else {
    // Every signed-in page shares the sidebar shell.
    view = (
      <AppShell route={route} scroll={route !== "home"}>
        {route === "home" && <HomePage />}
        {route === "progress" && <ProgressPage />}
        {route === "topics" && <TopicsPage />}
        {route === "settings" && <SettingsPage />}
      </AppShell>
    )
  }

  const inShell = !!status?.onboarded
  return (
    <SidebarProvider
      className="flex flex-col"
      style={
        {
          "--header-height": "4rem",
          "--sidebar-width": "18rem",
          "--coach-width": "23rem",
        } as React.CSSProperties
      }
    >
      {/* Signed-in pages render the top bar inside the shell, beside the sidebar. */}
      {!inShell && <AppHeader route={route} />}
      {view}
    </SidebarProvider>
  )
}

export default App
