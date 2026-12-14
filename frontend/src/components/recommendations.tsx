import * as React from "react"
import {
  CheckIcon,
  EyeOffIcon,
  FlagIcon,
  HistoryIcon,
  RefreshCwIcon,
  SearchXIcon,
  FlameIcon,
} from "lucide-react"
import { toast } from "sonner"

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Collapsible, CollapsibleContent } from "@/components/ui/collapsible"
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty"
import { ProblemMenu } from "@/components/problem-menu"
import { Item, ItemActions, ItemGroup } from "@/components/ui/item"
import { Skeleton } from "@/components/ui/skeleton"
import { api, errorMessage, type Pick, type Stats } from "@/lib/api"
import { useAppState } from "@/lib/app-state"
import { formatChange, understoodLine } from "@/lib/format"
import { href } from "@/lib/router"
import { cn } from "@/lib/utils"

// A short case for why this problem was picked: the recommender's reason
// (or the AI's), plus one line on how it fits the user's level.
function whyRecommended(p: Pick, stats: Stats | null): string[] {
  const lines: string[] = [p.why || p.reason]
  const overall = stats?.overall
  if (overall) {
    const diff = p.rating - overall
    const fit =
      diff > 250
        ? "a real stretch"
        : diff > 60
          ? "a step above your level"
          : diff > -100
            ? "right at your level"
            : "a quick confidence builder"
    lines.push(`Rated ${p.rating}, ${fit}.`)
  }
  return lines
}

type Action = "solved" | "gave_up" | "hide"

function timeGreeting() {
  const h = new Date().getHours()
  if (h < 5) return "Up late"
  if (h < 12) return "Good morning"
  if (h < 17) return "Good afternoon"
  return "Good evening"
}

// Gap between cards (ItemGroup gap-2) and where the focused card sits in the stage.
const GAP = 8
const ANCHOR = 0.1 // fraction of the stage height

export function Recommendations() {
  const { recs, loadRecs, status } = useAppState()

  const [focused, setFocused] = React.useState<string | null>(null)
  const stageRef = React.useRef<HTMLDivElement>(null)
  const listRef = React.useRef<HTMLDivElement>(null)
  const [stageH, setStageH] = React.useState(0)
  const [step, setStep] = React.useState(56)
  const [focusH, setFocusH] = React.useState(240)

  // The card in focus is expanded; it defaults to the top pick.
  const focusSlug =
    focused && recs.picks.some((p) => p.slug === focused) ? focused : recs.picks[0]?.slug
  const focusIndex = Math.max(0, recs.picks.findIndex((p) => p.slug === focusSlug))
  const filtered = !!recs.query || recs.source === "coach"
  const { setRecs, refreshData } = useAppState()

  // Latest recs for async handlers (state updates land between awaits).
  const recsRef = React.useRef(recs)
  React.useEffect(() => {
    recsRef.current = recs
  })

  // Solved / Gave up / Not interested: the card leaves at once, the outcome is
  // recorded (Solved/Gave up read your recent LeetCode submissions first), then
  // the next best pick is added at the bottom of the list.
  async function act(p: Pick, action: Action) {
    const list = recsRef.current.picks
    const idx = list.findIndex((x) => x.slug === p.slug)
    const rest = list.filter((x) => x.slug !== p.slug)
    recsRef.current = { ...recsRef.current, picks: rest }
    setRecs({ picks: rest })
    setFocused(rest[Math.min(idx, rest.length - 1)]?.slug ?? null)

    try {
      if (action === "hide") {
        await api.mark(p.slug, "hide")
        toast(`${p.title} is hidden for 2 weeks.`)
      } else {
        const r = await api.resolve(p.slug, action)
        const tries = r.tries ? `, ${r.tries} ${r.tries === 1 ? "try" : "tries"}` : ""
        const result = r.outcome === "solved" ? "solved" : "gave up"
        const message = r.overridden
          ? `${r.title}: LeetCode shows you ${r.outcome === "solved" ? "solved this" : "haven't solved this"}, so it's recorded as ${result}${tries}.`
          : `${r.title}: ${result} (${r.found_on_leetcode ? `found on LeetCode${tries}` : "recorded"}).`
        const show = r.overridden ? toast.warning : toast.success
        show(message, { description: r.changes.map(formatChange).join("\n") || undefined })
        refreshData()
      }
    } catch (e) {
      // Nothing was recorded: put the card back where it was.
      const now = recsRef.current.picks
      if (!now.some((x) => x.slug === p.slug)) {
        const restored = [...now.slice(0, idx), p, ...now.slice(idx)]
        recsRef.current = { ...recsRef.current, picks: restored }
        setRecs({ picks: restored })
        setFocused(p.slug)
      }
      toast.error(`${errorMessage(e)} ${p.title} is back in your list.`)
      return
    }

    try {
      const current = recsRef.current.picks
      const r = await api.ask(recsRef.current.query, current.length + 1)
      const shown = new Set([...current.map((x) => x.slug), p.slug])
      const extra = r.picks.find((x) => !shown.has(x.slug))
      if (extra) {
        const next = [...recsRef.current.picks, extra]
        recsRef.current = { ...recsRef.current, picks: next }
        setRecs({ picks: next })
      }
    } catch {
      // No replacement this time; the list is just one shorter.
    }
  }

  // Stage height (for the anchor line) and the height of a collapsed card (one step).
  React.useLayoutEffect(() => {
    const stage = stageRef.current
    if (!stage) return
    const measure = () => {
      setStageH(stage.clientHeight)
      const compact = listRef.current?.querySelector<HTMLElement>('[data-slug][data-focused="false"]')
      if (compact) setStep(compact.offsetHeight + GAP)
      const focusedEl = listRef.current?.querySelector<HTMLElement>('[data-slug][data-focused="true"]')
      if (focusedEl) setFocusH(focusedEl.offsetHeight)
    }
    measure()
    const ro = new ResizeObserver(measure)
    ro.observe(stage)
    if (listRef.current) ro.observe(listRef.current)
    return () => ro.disconnect()
  }, [recs.picks, recs.loading, focusSlug])

  // Fade/blur zones: the top one ends just above the focused card, the bottom one
  // starts just below it, so the focused card is never blurred.
  const topEnd = Math.max(0, stageH * ANCHOR - 6)
  const bottomStart = Math.min(Math.max(stageH * ANCHOR + focusH + 16, stageH * 0.6), stageH - 24)

  // The list slides so the focused card's top always lands on the same line.
  const offset = Math.round(stageH * ANCHOR - focusIndex * step)

  // Every scroll gesture over the stage moves the focus one question up or down.
  // Every scroll gesture over the stage moves the focus one question up or down,
  // with a heavy feel: a fair amount of scroll per step and a slow glide.
  const wheel = React.useRef({ acc: 0, lockedUntil: 0 })
  const latest = React.useRef({ index: focusIndex, picks: recs.picks })
  React.useEffect(() => {
    latest.current = { index: focusIndex, picks: recs.picks }
  })
  React.useEffect(() => {
    const el = stageRef.current
    if (!el) return
    function onWheel(e: WheelEvent) {
      e.preventDefault()
      const st = wheel.current
      const { index, picks } = latest.current
      const now = performance.now()
      if (now < st.lockedUntil) return
      st.acc += e.deltaY
      if (Math.abs(st.acc) < 90) return
      const next = index + Math.sign(st.acc)
      st.acc = 0
      if (next < 0 || next >= picks.length) return
      st.lockedUntil = now + 650
      setFocused(picks[next].slug)
    }
    el.addEventListener("wheel", onWheel, { passive: false })
    return () => el.removeEventListener("wheel", onWheel)
  }, [])

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="mx-auto flex w-full max-w-3xl items-start justify-between gap-6 px-4 pt-8 md:px-8">
        <div className="flex min-w-0 flex-col gap-3">
          {/* Two-line greeting: time of day, then the name. */}
          <h1 className="type-display-lg flex flex-col">
            <span>{timeGreeting()},</span>
            {status?.username && <span className="truncate text-muted-foreground">{status.username}.</span>}
          </h1>
          {filtered && (
            <div className="flex flex-col items-start gap-2">
              <p className="type-body-sm text-muted-foreground">
                {recs.source === "coach"
                  ? "Ordered and explained by the AI coach."
                  : recs.understood
                    ? `For “${recs.query}”: ${understoodLine(recs.understood)}`
                    : null}
              </p>
              <Button variant="outline" size="sm" onClick={() => loadRecs()} disabled={recs.loading}>
                <RefreshCwIcon data-icon="inline-start" />
                Reset
              </Button>
            </div>
          )}
        </div>
      </div>

      {recs.error && (
        <Alert variant="destructive" className="mx-auto mt-6 w-[calc(100%-2rem)] max-w-3xl">
          <AlertTitle>Couldn't load recommendations</AlertTitle>
          <AlertDescription>{recs.error}</AlertDescription>
        </Alert>
      )}

      {/* The stage: cards slide up and down; the top and bottom fade and blur away. */}
      <div
        ref={stageRef}
        className="relative min-h-0 flex-1 overflow-hidden"
        style={{
          maskImage: `linear-gradient(to bottom, transparent ${Math.max(0, topEnd - 66)}px, black ${topEnd}px, black ${bottomStart}px, transparent 100%)`,
        }}
      >
        {recs.loading ? (
          <div className="mx-auto flex w-full max-w-3xl flex-col gap-2 px-4 md:px-8" style={{ paddingTop: stageH * ANCHOR }}>
            <Skeleton className="h-44 rounded-xl" />
            {Array.from({ length: 4 }).map((_, i) => (
              <Skeleton key={i} className="h-12 rounded-xl" />
            ))}
          </div>
        ) : recs.picks.length === 0 && !recs.error ? (
          <div className="mx-auto w-full max-w-3xl px-4 md:px-8" style={{ paddingTop: stageH * ANCHOR }}>
            <Empty className="border">
              <EmptyHeader>
                <EmptyMedia variant="icon">
                  <SearchXIcon />
                </EmptyMedia>
                <EmptyTitle>No matching problems</EmptyTitle>
                <EmptyDescription>
                  Mark more topics as learned, or ask for another subtopic in the coach box.
                </EmptyDescription>
              </EmptyHeader>
              <EmptyContent>
                <Button variant="outline" size="sm" render={<a href={href("topics")} />} nativeButton={false}>
                  Edit my topics
                </Button>
              </EmptyContent>
            </Empty>
          </div>
        ) : (
          <div
            ref={listRef}
            className="mx-auto w-full max-w-3xl px-4 transition-transform duration-700 ease-[cubic-bezier(0.16,1,0.3,1)] md:px-8"
            style={{ transform: `translateY(${offset}px)` }}
          >
            <ItemGroup className="gap-2">
              {recs.picks.map((p, i) => (
                <PickRow
                  key={p.slug}
                  pick={p}
                  index={i}
                  open={p.slug === focusSlug}
                  onFocus={() => setFocused(p.slug)}
                  onAction={(action) => act(p, action)}
                />
              ))}
            </ItemGroup>
          </div>
        )}
        {/* Soft blur over the bottom edge so cards dissolve as they leave. */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 bottom-0 backdrop-blur-[3px] mask-[linear-gradient(to_top,black_40%,transparent)]"
          style={{ height: Math.max(0, stageH - bottomStart) }}
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 top-0 backdrop-blur-[3px] mask-[linear-gradient(to_bottom,black_60%,transparent)]"
          style={{ height: Math.max(0, stageH * ANCHOR - 6) }}
        />
      </div>
    </div>
  )
}

function PickRow({
  pick: p,
  index,
  open,
  onFocus,
  onAction,
}: {
  pick: Pick
  index: number
  open: boolean
  onFocus: () => void
  onAction: (action: Action) => void
}) {
  const { stats } = useAppState()
  const isRevision = p.kind === "revision" || p.kind === "revisit"
  // "Hot topic": a classic that shows up on several interview lists.
  const hot = p.badges.length >= 2

  return (
    <Collapsible
      data-slug={p.slug}
      data-focused={open}
      open={open}
      className="animate-in fade-in slide-in-from-bottom-3 fill-mode-both duration-500 ease-out"
      style={{ animationDelay: `${index * 60}ms` }}
    >
      <Item
        variant={isRevision ? "muted" : "outline"}
        className={cn(
          "transition-[box-shadow,background-color,padding] duration-300",
          "rounded-2xl",
          isRevision && "border-dashed border-border",
          open ? "px-5 py-4 shadow-lg" : "cursor-pointer hover:bg-accent/50"
        )}
        onClick={open ? undefined : onFocus}
      >
        {/* Title: the LeetCode link. Clicking elsewhere on a card brings it into focus. */}
        <div className="flex w-full min-w-0 items-baseline gap-3">
          <a
            href={p.url}
            target="_blank"
            rel="noreferrer"
            onClick={(e) => e.stopPropagation()}
            className={cn(
              "min-w-0 truncate underline-offset-4 transition-[font-size,color] duration-300 hover:underline",
              open
                ? "text-xl font-semibold tracking-[-0.03em] text-leetcode"
                : "text-sm font-medium text-foreground"
            )}
          >
            {p.title}
          </a>
          <span className="ml-auto shrink-0 font-mono text-xs text-mute">#{p.id}</span>
          <ProblemMenu problem={p} className="-my-1.5 -mr-2 self-center" />
        </div>

        <CollapsibleContent className="h-(--collapsible-panel-height) w-full overflow-hidden transition-[height,opacity] duration-300 ease-out data-ending-style:h-0 data-ending-style:opacity-0 data-starting-style:h-0 data-starting-style:opacity-0">
          <div className="flex flex-col gap-3 pt-2">
            <p className="font-mono text-xs tracking-wide text-muted-foreground">
              <span className="text-foreground">{p.difficulty.toUpperCase()}</span> · RATING {p.rating}
            </p>
            <div className="flex flex-col gap-2 text-[15px] leading-6">
              {whyRecommended(p, stats).map((line, i) => (
                <p key={i} className={i === 0 ? "text-foreground" : "text-muted-foreground"}>
                  {line}
                </p>
              ))}
            </div>
            {p.focus && (
              <p className="text-sm text-muted-foreground">
                <span className="font-medium text-foreground">Focus: </span>
                {p.focus}
              </p>
            )}
            {(hot || isRevision) && (
              <div className="flex flex-wrap gap-1.5">
                {hot && (
                  <Badge variant="success">
                    <FlameIcon data-icon="inline-start" />
                    Hot topic
                  </Badge>
                )}
                {isRevision && (
                  <Badge variant="outline">
                    <HistoryIcon data-icon="inline-start" />
                    {p.kind === "revisit" ? "Revisit" : "Revision"}
                  </Badge>
                )}
              </div>
            )}
            <ItemActions className="flex-wrap">
              <Button size="sm" onClick={() => onAction("solved")}>
                <CheckIcon data-icon="inline-start" />
                Solved
              </Button>
              <Button size="sm" variant="outline" onClick={() => onAction("gave_up")}>
                <FlagIcon data-icon="inline-start" />
                Gave up
              </Button>
              <Button size="sm" variant="ghost" onClick={() => onAction("hide")}>
                <EyeOffIcon data-icon="inline-start" />
                Not interested
              </Button>
            </ItemActions>
          </div>
        </CollapsibleContent>
      </Item>
    </Collapsible>
  )
}
