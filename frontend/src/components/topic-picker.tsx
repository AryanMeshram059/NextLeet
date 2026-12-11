import * as React from "react"
import { CheckIcon } from "lucide-react"

import { Button } from "@/components/ui/button"
import { Skeleton } from "@/components/ui/skeleton"
import { Spinner } from "@/components/ui/spinner"
import { Toggle } from "@/components/ui/toggle"
import { api, errorMessage, type TopicGroup } from "@/lib/api"
import { cn } from "@/lib/utils"
import { toast } from "sonner"

type Props = {
  mode: "onboarding" | "edit"
  /** Onboarding only: resolves when the first LeetCode download finishes. */
  download?: Promise<unknown> | null
  onSaved: () => void
  onCancel?: () => void
}

// One row per category: a horizontally scrolling strip of subtopic pills, with
// a pinned "select row" pill floating over its right end.
export function TopicPicker({ mode, download, onSaved, onCancel }: Props) {
  const [groups, setGroups] = React.useState<TopicGroup[] | null>(null)
  const [selected, setSelected] = React.useState<Set<string>>(new Set())
  const [message, setMessage] = React.useState<{ text: string; error?: boolean } | null>(
    download ? { text: "Downloading LeetCode problems in the background…" } : null
  )
  const [downloadDone, setDownloadDone] = React.useState(!download)
  const [saving, setSaving] = React.useState(false)

  const load = React.useCallback(async (keepSelection: boolean) => {
    try {
      const g = await api.topics()
      setGroups(g)
      if (!keepSelection)
        setSelected(new Set(g.flatMap((c) => c.subtopics.filter((s) => s.known || s.always).map((s) => s.id))))
    } catch (e) {
      setMessage({ text: errorMessage(e), error: true })
    }
  }, [])

  React.useEffect(() => {
    load(false)
  }, [load])

  React.useEffect(() => {
    if (!download) return
    download
      .then(() => {
        setMessage({ text: "Download finished." })
        load(true)
      })
      .catch((e) => setMessage({ text: errorMessage(e), error: true }))
      .finally(() => setDownloadDone(true))
  }, [download, load])

  const subs = React.useMemo(() => groups?.flatMap((g) => g.subtopics) ?? [], [groups])
  const byId = React.useMemo(() => new Map(subs.map((s) => [s.id, s])), [subs])



  // A pill toggles only itself. Prerequisites are added on save (server side),
  // so picking an advanced subtopic no longer lights up the rest of its row.
  function toggle(id: string, on: boolean) {
    setMessage(null)
    setSelected((prev) => {
      const next = new Set(prev)
      if (on) next.add(id)
      else next.delete(id)
      return next
    })
  }

  function toggleGroup(g: TopicGroup) {
    setMessage(null)
    const ids = g.subtopics.filter((s) => !s.always).map((s) => s.id)
    const allOn = ids.every((id) => selected.has(id))
    setSelected((prev) => {
      const next = new Set(prev)
      for (const id of ids) {
        if (allOn) next.delete(id)
        else next.add(id)
      }
      return next
    })
  }

  const chosen = [...selected].filter((id) => !byId.get(id)?.always)

  async function save() {
    if (chosen.length === 0) {
      setMessage({ text: "Pick at least one topic you've learned.", error: true })
      return
    }
    setSaving(true)
    try {
      if (download && !downloadDone) {
        setMessage({ text: "Almost done downloading from LeetCode…" })
        await download
      }
      const r = await api.saveTopics([...selected])
      if (r.added_prereqs.length)
        toast(`Also added prerequisites: ${r.added_prereqs.join(", ")}.`)
      onSaved()
    } catch (e) {
      setMessage({ text: errorMessage(e), error: true })
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="flex flex-col">
      <div className="flex w-full flex-col gap-2 px-4 pt-8 pb-4 md:px-8">
        <span className="type-caption-mono text-mute">
          {mode === "onboarding" ? "Step 2 of 2" : "Topic picker"}
        </span>
        <h1 className={mode === "onboarding" ? "type-display-lg" : "type-display-md"}>
          {mode === "onboarding" ? "Which topics have you learned?" : "The topics you know."}
        </h1>
      </div>

      <div className="flex w-full flex-col px-4 md:px-8">
        {groups === null
          ? Array.from({ length: 8 }).map((_, i) => (
              <div key={i} className="flex items-center gap-4 border-b py-4">
                <Skeleton className="h-4 w-32" />
                <Skeleton className="h-8 flex-1 rounded-full" />
              </div>
            ))
          : groups.map((g) => (
              <CategoryRow
                key={g.category}
                group={g}
                selected={selected}
                onToggle={toggle}
                onToggleAll={() => toggleGroup(g)}
              />
            ))}
      </div>

      <div className="flex w-full flex-wrap items-center gap-3 px-4 py-6 md:px-8">
        <Button onClick={save} disabled={saving || groups === null}>
          {saving && <Spinner data-icon="inline-start" />}
          {mode === "onboarding" ? "Start practising" : "Save topics"}
        </Button>
        {onCancel && (
          <Button variant="outline" onClick={onCancel} disabled={saving}>
            Cancel
          </Button>
        )}
        <span className="font-mono text-xs text-mute tabular-nums">{chosen.length} selected</span>
        {message && (
          <span className={cn("text-sm", message.error ? "text-destructive" : "text-muted-foreground")}>
            {message.text}
          </span>
        )}
      </div>
    </div>
  )
}

function CategoryRow({
  group: g,
  selected,
  onToggle,
  onToggleAll,
}: {
  group: TopicGroup
  selected: Set<string>
  onToggle: (id: string, on: boolean) => void
  onToggleAll: () => void
}) {
  const stripRef = React.useRef<HTMLDivElement>(null)
  const pickable = g.subtopics.filter((s) => !s.always)
  const picked = pickable.filter((s) => selected.has(s.id)).length
  const allOn = pickable.length > 0 && picked === pickable.length

  // Vertical wheel scrolls the strip sideways while it can still move; at either
  // end the page scrolls as usual.
  // Wheel steps are eased toward their target every frame instead of jumping.
  // A "gesture" is a run of wheel events less than GESTURE_GAP apart. If a gesture
  // starts while the row can still scroll, the row owns that whole gesture: it
  // keeps the page still even after the row hits its end. Only a new gesture,
  // started at the end, scrolls the page.
  const GESTURE_GAP = 600
  const glide = React.useRef({ target: 0, raf: 0, lastEvent: 0, owned: false })
  React.useEffect(() => {
    const el = stripRef.current
    if (!el) return
    const g = glide.current
    function frame() {
      if (!el) return
      const diff = g.target - el.scrollLeft
      if (Math.abs(diff) < 0.5) {
        el.scrollLeft = g.target
        g.raf = 0
        return
      }
      el.scrollLeft += diff * 0.22
      g.raf = requestAnimationFrame(frame)
    }
    function onWheel(e: WheelEvent) {
      if (!el || Math.abs(e.deltaX) > Math.abs(e.deltaY)) return
      const max = el.scrollWidth - el.clientWidth
      if (max <= 0) return
      // Line-based wheels (Firefox) report small deltas; scale them to pixels.
      const dy = e.deltaMode === 1 ? e.deltaY * 40 : e.deltaY
      const from = g.raf ? g.target : el.scrollLeft
      const canMove = dy > 0 ? from < max - 1 : from > 0.5
      const now = performance.now()
      if (now - g.lastEvent > GESTURE_GAP) g.owned = canMove // a new gesture
      g.lastEvent = now
      if (!g.owned) return // started at the end: let the page scroll
      e.preventDefault()
      if (!canMove) return
      g.target = Math.min(max, Math.max(0, from + dy))
      if (!g.raf) g.raf = requestAnimationFrame(frame)
    }
    el.addEventListener("wheel", onWheel, { passive: false })
    return () => {
      el.removeEventListener("wheel", onWheel)
      cancelAnimationFrame(g.raf)
      g.raf = 0
    }
  }, [])

  // Hold and pull: press anywhere on the strip and drag sideways to scroll it.
  // A drag of more than a few pixels swallows the click so no pill toggles.
  const drag = React.useRef({ down: false, moved: false, x: 0, left: 0 })
  const [dragging, setDragging] = React.useState(false)
  function onPointerDown(e: React.PointerEvent<HTMLDivElement>) {
    if (e.pointerType !== "mouse" || e.button !== 0) return // touch already scrolls natively
    const el = stripRef.current!
    cancelAnimationFrame(glide.current.raf)
    glide.current.raf = 0
    drag.current = { down: true, moved: false, x: e.clientX, left: el.scrollLeft }
  }
  function onPointerMove(e: React.PointerEvent<HTMLDivElement>) {
    const d = drag.current
    if (!d.down) return
    const dx = e.clientX - d.x
    if (!d.moved && Math.abs(dx) > 5) {
      d.moved = true
      setDragging(true)
      stripRef.current!.setPointerCapture(e.pointerId)
    }
    if (d.moved) stripRef.current!.scrollLeft = d.left - dx
  }
  function onPointerUp(e: React.PointerEvent<HTMLDivElement>) {
    const d = drag.current
    d.down = false
    if (d.moved) {
      stripRef.current!.releasePointerCapture(e.pointerId)
      setDragging(false)
    }
  }
  function onClickCapture(e: React.MouseEvent) {
    if (drag.current.moved) {
      e.preventDefault()
      e.stopPropagation()
      drag.current.moved = false
    }
  }

  return (
    <div className="flex items-center gap-6 border-b py-5">
      <div className="flex w-52 shrink-0 flex-col gap-1">
        <span className="truncate text-sm font-medium">{g.category}</span>
        <span className={cn("font-mono text-xs tabular-nums", picked > 0 ? "text-leetcode" : "text-mute")}>
          {picked}/{pickable.length || g.subtopics.length}
        </span>
      </div>

      <div className="relative min-w-0 flex-1">
        <div
          ref={stripRef}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={onPointerUp}
          onClickCapture={onClickCapture}
          className={cn(
            "no-scrollbar flex cursor-grab gap-2.5 overflow-x-auto overscroll-x-contain py-1 select-none",
            dragging && "cursor-grabbing *:pointer-events-none"
          )}
        >
          {g.subtopics.map((s) => {
            const on = selected.has(s.id)
            return (
              <Toggle
                key={s.id}
                variant="outline"
                pressed={on}
                disabled={s.always}
                onPressedChange={(v) => onToggle(s.id, v)}
                title={s.name}
                className="h-9 shrink-0 gap-1.5 rounded-full px-4 font-normal aria-pressed:border-transparent aria-pressed:bg-foreground aria-pressed:font-medium aria-pressed:text-background aria-pressed:hover:bg-foreground/90 disabled:opacity-60"
              >
                {on && <CheckIcon />}
                {s.name}
                {s.problems > 0 && (
                  <span className="font-mono text-[11px] tabular-nums opacity-70">{s.problems}</span>
                )}
              </Toggle>
            )
          })}
          {/* Room for the pinned "Select row" pill, so the last pill can scroll clear of it. */}
          <div aria-hidden="true" className="w-40 shrink-0" />
        </div>

        {/* Pinned over the row's end: select / clear the whole row. */}
        {pickable.length > 0 && (
          <div className="pointer-events-none absolute inset-y-0 right-0 flex items-center bg-linear-to-l from-background from-55% to-transparent pl-12">
            <Toggle
              variant="outline"
              pressed={allOn}
              onPressedChange={onToggleAll}
              className="pointer-events-auto h-9 rounded-full border-leetcode bg-background px-4 font-medium text-leetcode shadow-sm hover:bg-background hover:text-leetcode aria-pressed:border-transparent aria-pressed:bg-leetcode aria-pressed:text-background aria-pressed:hover:bg-leetcode/90"
            >
              {allOn ? "Clear row" : "Select row"}
            </Toggle>
          </div>
        )}
      </div>
    </div>
  )
}
