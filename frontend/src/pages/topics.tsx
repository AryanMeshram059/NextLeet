import * as React from "react"
import { GraduationCapIcon, PartyPopperIcon, PlusIcon, SparklesIcon } from "lucide-react"
import { toast } from "sonner"

import { PageHeader } from "@/components/page-header"
import { TopicPicker } from "@/components/topic-picker"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import {
  Combobox,
  ComboboxContent,
  ComboboxEmpty,
  ComboboxInput,
  ComboboxItem,
  ComboboxList,
} from "@/components/ui/combobox"
import { Empty, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty"
import {
  Item,
  ItemActions,
  ItemContent,
  ItemDescription,
  ItemGroup,
  ItemMedia,
  ItemTitle,
} from "@/components/ui/item"
import { Skeleton } from "@/components/ui/skeleton"
import { Spinner } from "@/components/ui/spinner"
import { api, errorMessage, type LearnNextItem } from "@/lib/api"
import { useAppState } from "@/lib/app-state"
import { navigate } from "@/lib/router"

type Option = { value: string; label: string; category: string }

export function TopicsPage() {
  const { refreshData, loadRecs } = useAppState()
  const [pickerKey, setPickerKey] = React.useState(0)
  const [next, setNext] = React.useState<LearnNextItem[] | null>(null)
  const [unknown, setUnknown] = React.useState<Option[] | null>(null)

  const loadLists = React.useCallback(() => {
    api.learnNext().then(setNext).catch(() => setNext([]))
    api
      .topics()
      .then((groups) =>
        setUnknown(
          groups.flatMap((g) =>
            g.subtopics
              .filter((s) => !s.known && !s.always)
              .map((s) => ({ value: s.id, label: s.name, category: g.category }))
          )
        )
      )
      .catch(() => setUnknown([]))
  }, [])
  React.useEffect(loadLists, [loadLists])

  // Something was learned: refresh everything that depends on known topics.
  const afterLearned = React.useCallback(() => {
    loadLists()
    setPickerKey((k) => k + 1)
    refreshData()
    loadRecs()
  }, [loadLists, refreshData, loadRecs])

  return (
    <div className="flex flex-col">
      <div className="mx-auto grid w-full max-w-6xl items-stretch gap-4 px-4 pt-8 md:grid-cols-2 md:px-6">
        <PageHeader
          className="mb-2 md:col-span-2"
          eyebrow="Topics"
          title="What you know, and what to learn next."
        />
        <LearnedCard options={unknown} onLearned={afterLearned} />
        <LearnNextCard items={next} onLearned={afterLearned} />
      </div>
      <TopicPicker
        key={pickerKey}
        mode="edit"
        onSaved={() => {
          toast.success("Topics saved.")
          refreshData()
          loadRecs()
          navigate("home")
        }}
      />
    </div>
  )
}

function LearnedCard({
  options,
  onLearned,
}: {
  options: Option[] | null
  onLearned: () => void
}) {
  const { stats } = useAppState()
  const [value, setValue] = React.useState<Option | null>(null)
  const [busy, setBusy] = React.useState(false)

  async function add() {
    if (!value) return
    setBusy(true)
    try {
      const r = await api.learned({ ids: [value.value] })
      let msg = `Added ${r.subtopics.join(", ")}.`
      if (r.added_prereqs.length) msg += ` Also added ${r.added_prereqs.join(", ")}.`
      toast.success(msg)
      setValue(null)
      onLearned()
    } catch (e) {
      toast.error(errorMessage(e))
    } finally {
      setBusy(false)
    }
  }

  const recent = stats?.learned ?? []

  return (
    <Card className="h-full">
      <CardHeader>
        <CardTitle>Learned something new?</CardTitle>
      </CardHeader>
      <CardContent className="flex flex-1 flex-col gap-5">
        <div className="flex gap-2">
          <Combobox
            items={options ?? []}
            value={value}
            onValueChange={(v) => setValue(v as Option | null)}
            itemToStringLabel={(o) => (o as Option).label}
            isItemEqualToValue={(a, b) => (a as Option).value === (b as Option).value}
          >
            <ComboboxInput
              className="flex-1"
              placeholder={options === null ? "Loading subtopics…" : "Pick a subtopic"}
              disabled={options === null || busy}
            />
            <ComboboxContent>
              <ComboboxEmpty>No subtopics left to learn.</ComboboxEmpty>
              <ComboboxList>
                {(o: Option) => (
                  <ComboboxItem key={o.value} value={o}>
                    <span className="truncate">{o.label}</span>
                    <span className="ml-auto shrink-0 text-xs text-muted-foreground">{o.category}</span>
                  </ComboboxItem>
                )}
              </ComboboxList>
            </ComboboxContent>
          </Combobox>
          <Button onClick={add} disabled={!value || busy}>
            {busy ? <Spinner data-icon="inline-start" /> : <PlusIcon data-icon="inline-start" />}
            Add
          </Button>
        </div>

        {/* Fills the rest of the card: what was added recently. */}
        <div className="flex flex-1 flex-col gap-2 rounded-xl border p-3">
          <span className="type-caption-mono text-mute">Recently learned</span>
          {recent.length === 0 ? (
            <p className="text-sm text-muted-foreground">Nothing in the last two weeks.</p>
          ) : (
            <div className="flex flex-wrap gap-1.5">
              {recent.map((l) => (
                <Badge key={l.id} variant="success">
                  <SparklesIcon data-icon="inline-start" />
                  {l.name}
                </Badge>
              ))}
            </div>
          )}
        </div>
      </CardContent>
    </Card>
  )
}

function LearnNextCard({
  items,
  onLearned,
}: {
  items: LearnNextItem[] | null
  onLearned: () => void
}) {
  const [busy, setBusy] = React.useState<string | null>(null)

  async function learn(item: LearnNextItem) {
    setBusy(item.id)
    try {
      await api.learned({ ids: [item.id] })
      toast.success(`Added ${item.name}.`)
      onLearned()
    } catch (e) {
      toast.error(errorMessage(e))
    } finally {
      setBusy(null)
    }
  }

  return (
    <Card className="h-full">
      <CardHeader>
        <CardTitle>Learn next</CardTitle>
      </CardHeader>
      <CardContent className="flex flex-1 flex-col">
        {items === null ? (
          <div className="flex flex-col gap-2">
            {Array.from({ length: 4 }).map((_, i) => (
              <Skeleton key={i} className="h-12" />
            ))}
          </div>
        ) : items.length === 0 ? (
          <Empty className="flex-1 p-4">
            <EmptyHeader>
              <EmptyMedia variant="icon">
                <PartyPopperIcon />
              </EmptyMedia>
              <EmptyTitle>You know every subtopic. Impressive!</EmptyTitle>
            </EmptyHeader>
          </Empty>
        ) : (
          <ItemGroup className="gap-1.5">
            {items.map((i) => (
              <Item key={i.id} variant="outline" size="sm" className="rounded-xl">
                <ItemMedia variant="icon">
                  <GraduationCapIcon />
                </ItemMedia>
                <ItemContent>
                  <ItemTitle>{i.name}</ItemTitle>
                  <ItemDescription>
                    {i.category}
                    {i.interview_problems > 0 &&
                      ` · ${i.interview_problems} interview problem${i.interview_problems === 1 ? "" : "s"}`}
                  </ItemDescription>
                </ItemContent>
                <ItemActions>
                  <Button variant="outline" size="xs" disabled={busy !== null} onClick={() => learn(i)}>
                    {busy === i.id && <Spinner data-icon="inline-start" />}
                    I learned this
                  </Button>
                </ItemActions>
              </Item>
            ))}
          </ItemGroup>
        )}
      </CardContent>
    </Card>
  )
}
