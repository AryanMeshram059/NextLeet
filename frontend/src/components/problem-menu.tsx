import * as React from "react"
import { MoreHorizontalIcon, TagsIcon } from "lucide-react"
import { toast } from "sonner"

import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { Input } from "@/components/ui/input"
import { ScrollArea } from "@/components/ui/scroll-area"
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet"
import { Skeleton } from "@/components/ui/skeleton"
import { api, errorMessage, type TopicGroup } from "@/lib/api"
import { useAppState } from "@/lib/app-state"
import { formatChange } from "@/lib/format"
import { cn } from "@/lib/utils"

export type MenuProblem = { slug: string; title: string; subtopic_ids: string[] }

// The subtopic catalogue is the same for every problem: load it once.
let topicsCache: Promise<TopicGroup[]> | null = null
function loadTopics() {
  topicsCache ??= api.topics().catch((e) => {
    topicsCache = null
    throw e
  })
  return topicsCache
}

/**
 * The "⋯" button on a question. Today it has one action: fix which subtopics
 * the question belongs to (the automatic rules sometimes get it wrong).
 */
export function ProblemMenu({
  problem,
  className,
  render,
}: {
  problem: MenuProblem
  className?: string
  /** Custom trigger element (the sidebar uses its own menu-action button). */
  render?: React.ReactElement
}) {
  const [editing, setEditing] = React.useState(false)
  return (
    // Clicks here must not also focus/expand the card or row underneath.
    <span className="contents" onClick={(e) => e.stopPropagation()}>
      <DropdownMenu>
        <DropdownMenuTrigger
          aria-label={`Options for ${problem.title}`}
          render={
            render ?? (
              <Button variant="ghost" size="icon-sm" className={cn("shrink-0", className)} />
            )
          }
        >
          <MoreHorizontalIcon />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="min-w-44">
          <DropdownMenuItem onClick={() => setEditing(true)}>
            <TagsIcon />
            Edit subtopics
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      {editing && <SubtopicSheet problem={problem} onClose={() => setEditing(false)} />}
    </span>
  )
}

export function SubtopicSheet({ problem, onClose }: { problem: MenuProblem; onClose: () => void }) {
  const { refreshData, loadRecs, recs } = useAppState()
  const [groups, setGroups] = React.useState<TopicGroup[] | null>(null)
  const [error, setError] = React.useState<string | null>(null)
  const [selected, setSelected] = React.useState(() => new Set(problem.subtopic_ids))
  const [query, setQuery] = React.useState("")
  const [saving, setSaving] = React.useState(false)

  React.useEffect(() => {
    loadTopics().then(setGroups, (e) => setError(errorMessage(e)))
  }, [])

  const shown = React.useMemo(() => {
    const q = query.trim().toLowerCase()
    return (groups ?? [])
      .map((g) => ({
        ...g,
        subtopics: g.subtopics.filter(
          (s) => !q || s.name.toLowerCase().includes(q) || g.category.toLowerCase().includes(q)
        ),
      }))
      .filter((g) => g.subtopics.length > 0)
  }, [groups, query])

  const toggle = (id: string, on: boolean) =>
    setSelected((cur) => {
      const next = new Set(cur)
      if (on) next.add(id)
      else next.delete(id)
      return next
    })

  async function save(ids: string[]) {
    setSaving(true)
    try {
      const r = await api.setSubtopics(problem.slug, ids)
      toast.success(
        r.custom ? `${r.title}: subtopics updated.` : `${r.title}: back to the automatic subtopics.`,
        { description: r.changes.map(formatChange).join("\n") || "Ratings are unchanged." }
      )
      onClose()
      await Promise.all([refreshData(), loadRecs(recs.source === "plain" ? recs.query : "")])
    } catch (e) {
      toast.error(errorMessage(e))
      setSaving(false)
    }
  }

  const unchanged =
    selected.size === problem.subtopic_ids.length && problem.subtopic_ids.every((id) => selected.has(id))

  return (
    <Sheet open onOpenChange={(open) => !open && !saving && onClose()}>
      <SheetContent className="w-full gap-0 sm:max-w-md">
        <SheetHeader className="border-b">
          <SheetTitle className="truncate pr-8">{problem.title}</SheetTitle>
          <SheetDescription>
            Pick the subtopics this question really trains. Your ratings are recalculated when you save.
            A subtopic you haven't learned yet keeps the question out of your picks until you do.
          </SheetDescription>
          <Input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search subtopics"
            aria-label="Search subtopics"
          />
        </SheetHeader>

        <ScrollArea className="min-h-0 flex-1">
          <div className="flex flex-col gap-4 p-4">
            {error ? (
              <p className="text-sm text-destructive">{error}</p>
            ) : !groups ? (
              Array.from({ length: 8 }).map((_, i) => <Skeleton key={i} className="h-6 w-full" />)
            ) : shown.length === 0 ? (
              <p className="text-sm text-muted-foreground">No subtopic matches “{query}”.</p>
            ) : (
              shown.map((g) => (
                <fieldset key={g.category} className="flex flex-col gap-1.5">
                  <legend className="type-caption-mono mb-1 text-mute">{g.category}</legend>
                  {g.subtopics.map((s) => (
                    <label key={s.id} className="flex cursor-pointer items-center gap-2.5 rounded-md px-1 py-1 text-sm hover:bg-muted">
                      <Checkbox checked={selected.has(s.id)} onCheckedChange={(v) => toggle(s.id, !!v)} />
                      <span className="min-w-0 flex-1 truncate">{s.name}</span>
                      {!s.known && <span className="text-xs text-muted-foreground">not learned</span>}
                    </label>
                  ))}
                </fieldset>
              ))
            )}
          </div>
        </ScrollArea>

        <SheetFooter className="flex-row justify-between border-t">
          <Button variant="ghost" disabled={saving} onClick={() => save([])}>
            Use automatic
          </Button>
          <div className="flex gap-2">
            <Button variant="outline" disabled={saving} onClick={onClose}>
              Cancel
            </Button>
            <Button disabled={saving || selected.size === 0 || unchanged} onClick={() => save([...selected])}>
              Save
            </Button>
          </div>
        </SheetFooter>
      </SheetContent>
    </Sheet>
  )
}
