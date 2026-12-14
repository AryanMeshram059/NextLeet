import * as React from "react"
import { ChevronRightIcon } from "lucide-react"
import { CartesianGrid, Line, LineChart, XAxis, YAxis } from "recharts"

import { Badge } from "@/components/ui/badge"
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card"
import {
  ChartContainer,
  ChartTooltip,
  ChartTooltipContent,
  type ChartConfig,
} from "@/components/ui/chart"
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible"
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
} from "@/components/ui/empty"
import { ScrollArea } from "@/components/ui/scroll-area"
import { Skeleton } from "@/components/ui/skeleton"
import { PageHeader } from "@/components/page-header"
import { StrengthRadar } from "@/components/strength-radar"
import type { SubtopicRating } from "@/lib/api"
import { useAppState } from "@/lib/app-state"
import { cn } from "@/lib/utils"

export function ProgressPage() {
  const { stats } = useAppState()

  return (
    <div className="mx-auto grid w-full max-w-6xl gap-4 px-4 py-8 md:px-6 lg:grid-cols-3">
      <PageHeader
        className="mb-2 lg:col-span-3"
        eyebrow="Progress"
        title="How your ratings are moving."
      />
      <OverallCard />
      <ProgressCard />
      <Card>
        <CardHeader>
          <CardTitle>Web map</CardTitle>
          <CardDescription>The most-asked interview subtopics, against your overall level (dashed).</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-1 items-center">
          {stats ? (
            <StrengthRadar
              subtopics={stats.subtopics}
              overall={stats.overall}
              className="mx-auto aspect-square max-h-72 w-full"
            />
          ) : (
            <Skeleton className="aspect-square w-full rounded-full" />
          )}
        </CardContent>
      </Card>
      <Card className="lg:col-span-3">
        <CardHeader>
          <CardTitle>Subtopic strengths</CardTitle>
          <CardDescription>
            Green shows the rating you gained today.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <StrengthsList subtopics={stats?.subtopics} overall={stats?.overall ?? 0} />
        </CardContent>
      </Card>
    </div>
  )
}

function OverallCard() {
  const { stats } = useAppState()
  return (
    <Card>
      <CardHeader>
        <CardDescription className="type-caption-mono text-mute">Overall level</CardDescription>
        <div className="type-display-xl pt-1 tabular-nums">
          {stats ? stats.overall : <Skeleton className="h-10 w-24" />}
        </div>
      </CardHeader>
      <CardContent className="flex flex-1 flex-col gap-4">
        {stats && (
          <p className="text-sm text-muted-foreground">
            {stats.known_count} subtopics known · {stats.tracked_solved} solved
            problems tracked
          </p>
        )}
        {stats && stats.subtopics.length > 0 && <OverallFacts stats={stats} />}
        {stats && stats.learned.length > 0 && (
          <div className="flex flex-wrap items-center gap-1">
            <span className="text-xs text-muted-foreground">Recently learned:</span>
            {stats.learned.map((l) => (
              <Badge key={l.id} variant="secondary">
                {l.name}
              </Badge>
            ))}
          </div>
        )}
      </CardContent>
    </Card>
  )
}

function OverallFacts({ stats }: { stats: NonNullable<ReturnType<typeof useAppState>["stats"]> }) {
  const subs = stats.subtopics
  const strongest = subs.reduce((a, b) => (b.rating > a.rating ? b : a))
  const weakest = subs.reduce((a, b) => (b.rating < a.rating ? b : a))
  const above = subs.filter((s) => s.rating >= stats.overall).length
  const rusty = subs.filter((s) => s.rust > 0).length
  const rows: [string, React.ReactNode][] = [
    ["Strongest", <><span className="truncate">{strongest.name}</span><span className="font-mono tabular-nums">{strongest.rating}</span></>],
    ["Weakest", <><span className="truncate">{weakest.name}</span><span className="font-mono tabular-nums">{weakest.rating}</span></>],
    ["At or above your level", <span className="ml-auto font-mono tabular-nums">{above} / {subs.length}</span>],
    ["Getting rusty", <span className="ml-auto font-mono tabular-nums">{rusty}</span>],
  ]
  return (
    <dl className="mt-auto flex flex-col divide-y rounded-xl border">
      {rows.map(([label, value]) => (
        <div key={label} className="flex flex-col gap-0.5 px-3 py-2.5">
          <dt className="type-caption-mono text-mute">{label}</dt>
          <dd className="flex min-w-0 items-baseline justify-between gap-3 text-sm">{value}</dd>
        </div>
      ))}
    </dl>
  )
}

function HistorySummary({ history }: { history: { day: string; overall: number }[] }) {
  // History values are unrounded floats from the server; show whole points.
  const first = Math.round(history[0].overall)
  const last = Math.round(history.at(-1)!.overall)
  const best = Math.round(Math.max(...history.map((h) => h.overall)))
  const change = last - first
  return (
    <div className="grid grid-cols-3 gap-2">
      {[
        ["Change", `${change >= 0 ? "+" : "−"}${Math.abs(change)}`],
        ["Best", String(best)],
        ["Days", String(history.length)],
      ].map(([label, value]) => (
        <div key={label} className="flex min-w-0 flex-col gap-0.5 rounded-lg border px-3 py-2">
          <span className="type-caption-mono truncate text-mute">{label}</span>
          <span className="truncate font-mono text-base tabular-nums">{value}</span>
        </div>
      ))}
    </div>
  )
}

const lineConfig = {
  overall: { label: "Overall level", color: "var(--chart-1)" },
} satisfies ChartConfig

const localDay = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`

// The last 7 days (today and the 6 before), one point per day. The server stores
// a level only on days you were active, so a quiet day keeps the previous level.
// Days before your first recorded level are left out.
function lastSevenDays(history: { day: string; overall: number }[]) {
  const out: { day: string; overall: number }[] = []
  for (let i = 6; i >= 0; i--) {
    const d = new Date()
    d.setDate(d.getDate() - i)
    const day = localDay(d)
    const known = history.filter((h) => h.day <= day).at(-1)
    if (known) out.push({ day, overall: known.overall })
  }
  return out
}

function ProgressCard() {
  const { stats } = useAppState()
  const history = lastSevenDays(stats?.history ?? [])
  return (
    <Card>
      <CardHeader>
        <CardTitle>Progress</CardTitle>
        <CardDescription>Overall level over the past 7 days.</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-1 flex-col gap-3">
        {history.length >= 2 && <HistorySummary history={history} />}
        {history.length < 2 ? (
          <Empty className="min-h-40 flex-1 border p-4">
            <EmptyHeader>
              <EmptyTitle>Not enough days yet</EmptyTitle>
              <EmptyDescription>
                The progress line grows by one point per day you sync or log; it shows the past 7 days.
              </EmptyDescription>
            </EmptyHeader>
          </Empty>
        ) : (
          <ChartContainer config={lineConfig} className="min-h-44 w-full flex-1">
            <LineChart data={history} margin={{ left: 0, right: 8, top: 8 }}>
              <CartesianGrid vertical={false} />
              <XAxis dataKey="day" tickLine={false} axisLine={false} tickMargin={8} tickFormatter={(d: string) => d.slice(5)} />
              <YAxis domain={["dataMin - 30", "dataMax + 30"]} hide />
              <ChartTooltip cursor={false} content={<ChartTooltipContent />} />
              <Line dataKey="overall" type="monotone" stroke="var(--color-overall)" strokeWidth={2} dot={false} />
            </LineChart>
          </ChartContainer>
        )}
      </CardContent>
    </Card>
  )
}

const sign = (v: number) => `${v >= 0 ? "+" : "−"}${Math.abs(v)}`

function breakdownRows(t: SubtopicRating) {
  const b = t.breakdown
  const rows: [string, string][] = [["Base", "1200"]]
  rows.push([`Volume: ${b.estimated ? "~" : ""}${b.solved ?? t.solved} solved`, sign(b.volume ?? 0)])
  if (b.bands && b.need) {
    const band = (k: "Easy" | "Medium" | "Hard") => `${k} ${b.bands?.[k] ?? 0}/${b.need?.[k] ?? 0}`
    rows.push([
      `Difficulty ladder (${band("Easy")}, ${band("Medium")}, ${band("Hard")} → level ${b.level})`,
      sign(b.difficulty ?? 0),
    ])
  }
  if (b.signals)
    rows.push([`Quality: ${b.signals} tracked attempt${b.signals === 1 ? "" : "s"} (tries, hints, give-ups)`, sign(b.quality ?? 0)])
  if (b.climb) rows.push(["Climb (points above 1800 count ¾, above 2100 ½)", sign(b.climb)])
  if (t.rust > 0) rows.push(["Rust (30+ days without practice)", `−${t.rust}`])
  return rows
}

// One bar: the rating you started today with, then what you gained today in green.
function RatingBar({
  label,
  filled,
  gained,
  className,
}: {
  label: string
  filled: number
  gained: number
  className?: string
}) {
  return (
    <div
      role="progressbar"
      aria-label={label}
      aria-valuenow={Math.round(filled)}
      aria-valuemin={0}
      aria-valuemax={100}
      className={cn("flex h-1 w-full overflow-hidden rounded-full bg-muted", className)}
    >
      <div className="h-full bg-primary transition-all" style={{ width: `${filled - gained}%` }} />
      {gained > 0 && <div className="h-full bg-green-500 transition-all" style={{ width: `${gained}%` }} />}
    </div>
  )
}

function StrengthsList({ subtopics, overall }: { subtopics?: SubtopicRating[]; overall: number }) {
  if (!subtopics) return <Skeleton className="h-96 w-full" />
  if (subtopics.length === 0)
    return (
      <Empty className="border">
        <EmptyHeader>
          <EmptyTitle>No ratings yet</EmptyTitle>
        </EmptyHeader>
      </Empty>
    )
  const max = Math.max(...subtopics.map((t) => t.rating), 1600)
  const min = 1100
  return (
    <ScrollArea className="h-[28rem] pr-3">
      <div className="flex flex-col gap-1">
        {subtopics.map((t) => {
          const weak = t.rating < overall - 100
          const pct = Math.max(3, ((t.rating - min) / (max - min)) * 100)
          // Today's gain is the last stretch of the same bar, in green.
          // (At least a sliver, so a small gain is still visible.)
          const gainedPct = t.today > 0 ? Math.min(pct, Math.max(1.5, (t.today / (max - min)) * 100)) : 0
          return (
            <Collapsible key={t.id}>
              <CollapsibleTrigger
                render={
                  <button
                    type="button"
                    title={`${t.name} · ${t.category}`}
                    className="grid w-full cursor-pointer grid-cols-[1rem_minmax(0,16rem)_1fr_3rem] items-center gap-x-3 gap-y-2.5 rounded-lg px-2 py-3 text-left text-sm outline-none hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50 data-panel-open:grid-cols-[1rem_minmax(0,1fr)_3rem]"
                  />
                }
              >
                <ChevronRightIcon className="size-4 text-muted-foreground transition-transform in-data-panel-open:rotate-90" />
                <span className="flex min-w-0 items-center gap-1.5">
                  <span className="truncate">{t.name}</span>
                  {t.rust > 0 && <Badge variant="outline">rusty −{t.rust}</Badge>}
                  {weak && <Badge variant="destructive">weak</Badge>}
                </span>
                {/* Inline beside the name; drops below the name when the row is expanded. */}
                <RatingBar
                  label={`${t.name} rating`}
                  filled={pct}
                  gained={gainedPct}
                  className="in-data-panel-open:col-span-2 in-data-panel-open:col-start-2 in-data-panel-open:row-start-2"
                />
                <span className="text-right font-mono text-sm tabular-nums in-data-panel-open:col-start-3 in-data-panel-open:row-start-1">
                  {t.rating}
                </span>
              </CollapsibleTrigger>
              <CollapsibleContent>
                <div className="mb-2 ml-8 flex flex-col gap-1 rounded-md bg-muted/50 p-3 text-xs">
                  {breakdownRows(t).map(([label, value]) => (
                    <div key={label} className="flex justify-between gap-4">
                      <span className="text-muted-foreground">{label}</span>
                      <span className="font-mono tabular-nums">{value}</span>
                    </div>
                  ))}
                  <div className="flex justify-between gap-4 border-t pt-1">
                    <span>Rating</span>
                    <span className="font-mono font-medium tabular-nums">{t.rating}</span>
                  </div>
                  {t.breakdown.estimated && (
                    <p className="pt-1 text-muted-foreground">
                      ~ = estimated from LeetCode's per-tag counts; add your cookie for exact numbers.
                    </p>
                  )}
                </div>
              </CollapsibleContent>
            </Collapsible>
          )
        })}
      </div>
    </ScrollArea>
  )
}
