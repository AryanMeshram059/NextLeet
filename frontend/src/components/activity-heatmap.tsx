import * as React from "react"

import { useAppState } from "@/lib/app-state"
import { cn } from "@/lib/utils"

const DAY = 86400
const WEEKS = 20
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"]

// White intensity scale (ink in light mode); level 0 is an empty cell.
const LEVEL = [
  "bg-muted",
  "bg-foreground/20",
  "bg-foreground/45",
  "bg-foreground/70",
  "bg-foreground shadow-[0_0_6px_var(--foreground)]",
]

function level(n: number) {
  return n === 0 ? 0 : n === 1 ? 1 : n <= 3 ? 2 : n <= 5 ? 3 : 4
}

// A contribution-style heatmap of LeetCode attempts: one column per week
// (oldest left), one row per weekday, for the last WEEKS weeks.
export function ActivityHeatmap({ className }: { className?: string }) {
  const { attempts } = useAppState()

  const { days, total, months } = React.useMemo(() => {
    const counts = new Map<number, number>()
    for (const a of attempts ?? []) {
      if (!a.attempted_at) continue
      const d = Math.floor((a.attempted_at - new Date().getTimezoneOffset() * 60) / DAY)
      counts.set(d, (counts.get(d) ?? 0) + 1)
    }
    const now = new Date()
    const today = Math.floor((now.getTime() / 1000 - now.getTimezoneOffset() * 60) / DAY)
    // End on this week's Saturday so the grid lines up by weekday (Sun..Sat rows).
    const end = today + (6 - now.getDay())
    const start = end - WEEKS * 7 + 1
    const days = Array.from({ length: WEEKS * 7 }, (_, i) => {
      const d = start + i
      return { d, n: counts.get(d) ?? 0, future: d > today }
    })
    const total = days.reduce((s, x) => s + x.n, 0)
    // Month label above the first week that starts in a new month.
    const months: { col: number; label: string }[] = []
    let last = -1
    for (let w = 0; w < WEEKS; w++) {
      const m = new Date(days[w * 7].d * DAY * 1000).getUTCMonth()
      if (m !== last) {
        // Skip a label that would collide with the previous one (needs ~3 columns).
        const prev = months.at(-1)
        if (prev && w - prev.col < 3) prev.label = MONTHS[m]
        else months.push({ col: w, label: MONTHS[m] })
        last = m
      }
    }
    return { days, total, months }
  }, [attempts])

  return (
    <div className={cn("flex flex-col gap-3 rounded-2xl border bg-card p-4 shadow-sm", className)}>
      <div className="flex items-baseline justify-between gap-2">
        <span className="text-sm font-medium">Activity</span>
        <span className="font-mono text-xs text-muted-foreground tabular-nums">
          {total} attempts · {WEEKS} weeks
        </span>
      </div>

      <div className="flex flex-col gap-1">
        <div className="relative h-3.5 font-mono text-[10px] text-mute">
          {months.map((m) => (
            <span key={m.col} className="absolute" style={{ left: `${(m.col / WEEKS) * 100}%` }}>
              {m.label}
            </span>
          ))}
        </div>
        <div
          className="grid grid-flow-col gap-[3px]"
          style={{ gridTemplateRows: "repeat(7, minmax(0, 1fr))", gridTemplateColumns: `repeat(${WEEKS}, minmax(0, 1fr))` }}
        >
          {days.map(({ d, n, future }) => (
            <span
              key={d}
              title={future ? undefined : `${new Date(d * DAY * 1000).toUTCString().slice(0, 16)}: ${n} attempt${n === 1 ? "" : "s"}`}
              className={cn("aspect-square rounded-[3px]", future ? "bg-transparent" : LEVEL[level(n)])}
            />
          ))}
        </div>
      </div>

      <div className="flex items-center justify-end gap-1 font-mono text-[10px] text-mute">
        Less
        {LEVEL.map((c, i) => (
          <span key={i} className={cn("size-2.5 rounded-[2px]", c)} />
        ))}
        More
      </div>
    </div>
  )
}
