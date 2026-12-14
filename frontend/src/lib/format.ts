import type { RatingChange } from "@/lib/api"

const DAY = 86400

// Whole calendar days ago in local time: 0 = today, 1 = yesterday, ... (null if unknown).
// A solve at 11pm last night is "yesterday", not "today", even if it was 5 hours ago.
export function daysAgo(unix: number | null | undefined) {
  if (!unix) return null
  const midnight = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime()
  return Math.max(0, Math.round((midnight(new Date()) - midnight(new Date(unix * 1000))) / (DAY * 1000)))
}

export function relativeDay(unix: number | null | undefined) {
  const d = daysAgo(unix)
  if (d === null) return "date unknown"
  if (d <= 0) return "today"
  if (d === 1) return "yesterday"
  return `${d} days ago`
}

export function syncLabel(unix: number | null | undefined) {
  if (!unix) return "Not synced yet"
  const mins = Math.floor((Date.now() / 1000 - unix) / 60)
  if (mins < 1) return "Synced just now"
  if (mins < 60) return `Synced ${mins} min ago`
  const d = daysAgo(unix) ?? 0
  if (d <= 0) return "Synced today"
  if (d === 1) return "Synced yesterday"
  return `Synced ${d} days ago`
}

export function attemptStatus(a: {
  solved: boolean | number
  tries: number | null
  used_hint: boolean | number
  source?: string
}) {
  if (!a.solved) return "Gave up"
  if (a.source === "marked") return "Marked solved"
  let s = a.tries ? `Solved in ${a.tries} ${a.tries === 1 ? "try" : "tries"}` : "Solved"
  if (a.used_hint) s += ", with hint"
  return s
}

export function formatChange(c: RatingChange) {
  const diff = c.after - c.before
  return `${c.topic}: ${c.before} → ${c.after} (${diff >= 0 ? "+" : ""}${diff})`
}

export function shortName(name: string, max = 18) {
  const base = name.replace(/\s*\(.*\)\s*/, "")
  return base.length > max ? `${base.slice(0, max - 1)}…` : base
}

export function understoodLine(u: {
  subtopics: string[]
  difficulties: string[]
  interview_only: boolean
  count: number
}) {
  const parts = [
    ...u.difficulties,
    ...u.subtopics,
    u.interview_only ? "interview lists only" : "",
    `${u.count} problems`,
  ].filter(Boolean)
  return parts.join(" · ")
}
