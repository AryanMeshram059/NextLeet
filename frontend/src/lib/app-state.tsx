import * as React from "react"

import {
  api,
  errorMessage,
  type Attempt,
  type Pick,
  type Stats,
  type Status,
  type Understood,
} from "@/lib/api"

type Recs = {
  picks: Pick[]
  loading: boolean
  error: string | null
  source: "plain" | "coach"
  query: string
  understood?: Understood
}

type AppState = {
  status: Status | null
  statusError: string | null
  stats: Stats | null
  attempts: Attempt[] | null
  recs: Recs
  syncing: boolean
  syncError: string | null
  refreshStatus: () => Promise<Status | null>
  refreshData: () => Promise<void>
  loadRecs: (query?: string) => Promise<void>
  setRecs: (next: Partial<Recs>) => void
  sync: () => Promise<void>
}

const AppStateContext = React.createContext<AppState | null>(null)

const AUTO_SYNC_AFTER = 30 * 60 // seconds

export function AppStateProvider({ children }: { children: React.ReactNode }) {
  const [status, setStatus] = React.useState<Status | null>(null)
  const [statusError, setStatusError] = React.useState<string | null>(null)
  const [stats, setStats] = React.useState<Stats | null>(null)
  const [attempts, setAttempts] = React.useState<Attempt[] | null>(null)
  const [syncing, setSyncing] = React.useState(false)
  const [syncError, setSyncError] = React.useState<string | null>(null)
  const [recs, setRecsState] = React.useState<Recs>({
    picks: [],
    loading: false,
    error: null,
    source: "plain",
    query: "",
  })
  const autoSynced = React.useRef(false)

  const refreshStatus = React.useCallback(async () => {
    try {
      const s = await api.status()
      setStatus(s)
      setStatusError(null)
      return s
    } catch (e) {
      setStatusError(errorMessage(e))
      return null
    }
  }, [])

  const refreshData = React.useCallback(async () => {
    const [s, a] = await Promise.allSettled([api.stats(), api.attempts()])
    if (s.status === "fulfilled") setStats(s.value)
    if (a.status === "fulfilled") setAttempts(a.value)
  }, [])

  const setRecs = React.useCallback(
    (next: Partial<Recs>) => setRecsState((r) => ({ ...r, ...next })),
    []
  )

  const loadRecs = React.useCallback(
    async (query = "") => {
      setRecs({ loading: true, error: null })
      try {
        const r = await api.ask(query)
        setRecs({
          picks: r.picks,
          source: "plain",
          query,
          understood: query ? r.understood : undefined,
          loading: false,
        })
      } catch (e) {
        setRecs({ loading: false, error: errorMessage(e) })
      }
    },
    [setRecs]
  )

  const sync = React.useCallback(async () => {
    setSyncing(true)
    setSyncError(null)
    try {
      await api.sync()
    } catch (e) {
      setSyncError(errorMessage(e))
    } finally {
      setSyncing(false)
    }
    await refreshStatus()
    await Promise.all([refreshData(), loadRecs(recs.source === "plain" ? recs.query : "")])
  }, [refreshStatus, refreshData, loadRecs, recs.source, recs.query])

  // First load.
  React.useEffect(() => {
    refreshStatus()
  }, [refreshStatus])

  // Once onboarded: load the dashboard data, and auto-sync stale data once.
  const onboarded = !!status?.onboarded
  React.useEffect(() => {
    if (!onboarded) return
    refreshData()
    loadRecs()
    if (autoSynced.current) return
    autoSynced.current = true
    const age = Date.now() / 1000 - (status?.last_synced ?? 0)
    if (age > AUTO_SYNC_AFTER) sync()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [onboarded])

  const value: AppState = {
    status,
    statusError,
    stats,
    attempts,
    recs,
    syncing,
    syncError,
    refreshStatus,
    refreshData,
    loadRecs,
    setRecs,
    sync,
  }
  return (
    <AppStateContext.Provider value={value}>{children}</AppStateContext.Provider>
  )
}

export function useAppState() {
  const ctx = React.useContext(AppStateContext)
  if (!ctx) throw new Error("useAppState must be used inside AppStateProvider")
  return ctx
}
