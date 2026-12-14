import * as React from "react"
import {
  CheckIcon,
  ChevronRightIcon,
  ChevronsUpDownIcon,
  CircleCheckIcon,
  CircleXIcon,
  ExternalLinkIcon,
  LightbulbIcon,
  ListChecksIcon,
  ListIcon,
  RefreshCwIcon,
  SettingsIcon,
  TagsIcon,
  UserIcon,
} from "lucide-react"
import { toast } from "sonner"

import { Avatar, AvatarFallback } from "@/components/ui/avatar"
import { Checkbox } from "@/components/ui/checkbox"
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuShortcut,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarMenuSkeleton,
  SidebarMenuSub,
  SidebarMenuSubButton,
  SidebarMenuSubItem,
} from "@/components/ui/sidebar"
import { SubtopicSheet } from "@/components/problem-menu"
import { api, errorMessage, type Attempt } from "@/lib/api"
import { useAppState } from "@/lib/app-state"
import { attemptStatus, daysAgo, formatChange, relativeDay, syncLabel } from "@/lib/format"
import { href } from "@/lib/router"

type Filter = "all" | "solved" | "gave-up"

const FILTERS: { value: Filter; label: string; icon: React.ComponentType<{ className?: string }> }[] = [
  { value: "all", label: "All attempts", icon: ListIcon },
  { value: "solved", label: "Solved", icon: CircleCheckIcon },
  { value: "gave-up", label: "Gave up", icon: CircleXIcon },
]

const BUCKETS: { label: string; test: (d: number | null) => boolean }[] = [
  { label: "Today", test: (d) => d === 0 },
  { label: "This week", test: (d) => d !== null && d >= 1 && d < 7 }, // the 6 days before today
  { label: "Earlier", test: (d) => d !== null && d >= 7 },
  { label: "Date unknown", test: (d) => d === null },
]

// Switcher header (filter), collapsible groups of attempts, user footer.
export function DoneSidebar(props: React.ComponentProps<typeof Sidebar>) {
  const { attempts } = useAppState()
  const [filter, setFilter] = React.useState<Filter>("all")

  const counts = React.useMemo(() => {
    const solved = attempts?.filter((a) => a.solved).length ?? 0
    return { all: attempts?.length ?? 0, solved, "gave-up": (attempts?.length ?? 0) - solved }
  }, [attempts])

  const groups = React.useMemo(() => {
    if (!attempts) return null
    const shown = attempts.filter((a) =>
      filter === "solved" ? a.solved : filter === "gave-up" ? !a.solved : true
    )
    return BUCKETS.map((b) => ({
      label: b.label,
      items: shown.filter((a) => b.test(daysAgo(a.attempted_at))),
    })).filter((g) => g.items.length > 0)
  }, [attempts, filter])

  return (
    <Sidebar {...props}>
      <SidebarHeader className="p-3">
        <FilterSwitcher filter={filter} counts={counts} onChange={setFilter} loading={!attempts} />
      </SidebarHeader>

      <SidebarContent>
        {groups === null ? (
          <SidebarGroup className="px-3 py-2">
            <SidebarMenu className="gap-1.5">
              {Array.from({ length: 10 }).map((_, i) => (
                <SidebarMenuItem key={i}>
                  <SidebarMenuSkeleton showIcon />
                </SidebarMenuItem>
              ))}
            </SidebarMenu>
          </SidebarGroup>
        ) : groups.length === 0 ? (
          <SidebarGroup>
            <SidebarGroupLabel>Nothing yet</SidebarGroupLabel>
            <p className="px-2 text-xs text-muted-foreground">
              Problems you solve or attempt on LeetCode show up here after a sync.
            </p>
          </SidebarGroup>
        ) : (
          groups.map((g) => (
            <SidebarGroup key={g.label} className="px-3 py-3">
              <SidebarGroupLabel className="mb-1">{g.label}</SidebarGroupLabel>
              <SidebarMenu className="gap-1.5">
                {g.items.map((a) => (
                  <AttemptItem key={a.slug} attempt={a} />
                ))}
              </SidebarMenu>
            </SidebarGroup>
          ))
        )}
      </SidebarContent>

      <SidebarFooter className="p-3">
        <UserMenu />
      </SidebarFooter>
    </Sidebar>
  )
}

function FilterSwitcher({
  filter,
  counts,
  onChange,
  loading,
}: {
  filter: Filter
  counts: Record<Filter, number>
  onChange: (f: Filter) => void
  loading: boolean
}) {
  const current = FILTERS.find((f) => f.value === filter)!
  return (
    <SidebarMenu>
      <SidebarMenuItem>
        <DropdownMenu>
          <DropdownMenuTrigger
            render={
              <SidebarMenuButton
                size="lg"
                className="data-popup-open:bg-sidebar-accent data-popup-open:text-sidebar-accent-foreground"
              />
            }
          >
            <div className="flex aspect-square size-8 items-center justify-center rounded-lg bg-sidebar-primary text-sidebar-primary-foreground">
              <ListChecksIcon className="size-4" />
            </div>
            <div className="grid flex-1 text-left text-sm leading-tight">
              <span className="truncate font-medium">Problems you've done</span>
              <span className="truncate text-xs">
                {loading ? "Loading…" : `${current.label} · ${counts[filter]}`}
              </span>
            </div>
            <ChevronsUpDownIcon className="ml-auto" />
          </DropdownMenuTrigger>
          <DropdownMenuContent className="min-w-56" align="start" side="bottom" sideOffset={4}>
            <DropdownMenuGroup>
              <DropdownMenuLabel className="text-xs text-muted-foreground">Show</DropdownMenuLabel>
              {FILTERS.map((f) => (
                <DropdownMenuItem key={f.value} onClick={() => onChange(f.value)} className="gap-2 p-2">
                  <div className="flex size-6 items-center justify-center rounded-md border">
                    <f.icon className={f.value === "gave-up" ? "size-3.5 text-destructive" : "size-3.5"} />
                  </div>
                  {f.label}
                  <DropdownMenuShortcut>
                    {filter === f.value ? <CheckIcon /> : counts[f.value]}
                  </DropdownMenuShortcut>
                </DropdownMenuItem>
              ))}
            </DropdownMenuGroup>
          </DropdownMenuContent>
        </DropdownMenu>
      </SidebarMenuItem>
    </SidebarMenu>
  )
}

function AttemptItem({ attempt: a }: { attempt: Attempt }) {
  const { refreshData } = useAppState()
  const [hint, setHint] = React.useState(a.used_hint)
  const [busy, setBusy] = React.useState(false)
  const [editing, setEditing] = React.useState(false)
  const Icon = a.solved ? CircleCheckIcon : CircleXIcon

  async function toggleHint(used: boolean) {
    setHint(used)
    setBusy(true)
    try {
      const r = await api.hint(a.id, used)
      toast.success(
        `${r.title}: ${used ? "marked as solved with a hint" : "hint removed"}.`,
        { description: r.changes.map(formatChange).join("\n") || undefined }
      )
      refreshData()
    } catch (e) {
      setHint(!used)
      toast.error(errorMessage(e))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Collapsible className="group/collapsible" render={<SidebarMenuItem />}>
      <CollapsibleTrigger render={<SidebarMenuButton tooltip={a.title} className="h-9" />}>
        <Icon className={a.solved ? undefined : "text-destructive"} />
        <span className="min-w-0 flex-1 truncate">
          {a.number ? `${a.number}. ` : ""}
          {a.title}
        </span>
        <ChevronRightIcon className="ml-auto transition-transform duration-200 group-data-open/collapsible:rotate-90" />
      </CollapsibleTrigger>
      <CollapsibleContent>
        <SidebarMenuSub className="gap-1 py-1.5">
          <SidebarMenuSubItem>
            <SidebarMenuSubButton render={<div />}>
              <span className="truncate">
                {attemptStatus(a)} · {relativeDay(a.attempted_at)}
              </span>
            </SidebarMenuSubButton>
          </SidebarMenuSubItem>
          {(a.difficulty || a.rating) && (
            <SidebarMenuSubItem>
              <SidebarMenuSubButton render={<div />}>
                <span>{[a.difficulty, a.rating].filter(Boolean).join(" · ")}</span>
              </SidebarMenuSubButton>
            </SidebarMenuSubItem>
          )}
          {a.subtopics.map((s) => (
            <SidebarMenuSubItem key={s}>
              <SidebarMenuSubButton render={<div />} title={s}>
                <span className="truncate">{s}</span>
              </SidebarMenuSubButton>
            </SidebarMenuSubItem>
          ))}
          {a.solved && a.source !== "marked" && (
            <SidebarMenuSubItem>
              <SidebarMenuSubButton render={<label />}>
                <LightbulbIcon />
                <span>Needed a hint</span>
                <Checkbox
                  className="ml-auto"
                  checked={hint}
                  disabled={busy}
                  onCheckedChange={(v) => toggleHint(!!v)}
                />
              </SidebarMenuSubButton>
            </SidebarMenuSubItem>
          )}
          <SidebarMenuSubItem>
            <SidebarMenuSubButton render={<button type="button" />} onClick={() => setEditing(true)}>
              <TagsIcon />
              <span>Edit subtopics</span>
            </SidebarMenuSubButton>
            {editing && <SubtopicSheet problem={a} onClose={() => setEditing(false)} />}
          </SidebarMenuSubItem>
          <SidebarMenuSubItem>
            <SidebarMenuSubButton render={<a href={a.url} target="_blank" rel="noreferrer" />}>
              <ExternalLinkIcon />
              <span>Open on LeetCode</span>
            </SidebarMenuSubButton>
          </SidebarMenuSubItem>
        </SidebarMenuSub>
      </CollapsibleContent>
    </Collapsible>
  )
}

function UserMenu() {
  const { status, syncing, sync } = useAppState()
  if (!status?.username) return null
  const subtitle = syncing ? "Syncing…" : syncLabel(status.last_synced)

  const identity = (
    <>
      <Avatar className="size-8 rounded-lg">
        <AvatarFallback className="rounded-lg">
          <UserIcon className="size-4" />
        </AvatarFallback>
      </Avatar>
      <div className="grid flex-1 text-left text-sm leading-tight">
        <span className="truncate font-medium">{status.username}</span>
        <span className="truncate text-xs">{subtitle}</span>
      </div>
    </>
  )

  return (
    <SidebarMenu>
      <SidebarMenuItem>
        <DropdownMenu>
          <DropdownMenuTrigger
            render={
              <SidebarMenuButton
                size="lg"
                className="data-popup-open:bg-sidebar-accent data-popup-open:text-sidebar-accent-foreground"
              />
            }
          >
            {identity}
            <ChevronsUpDownIcon className="ml-auto size-4" />
          </DropdownMenuTrigger>
          <DropdownMenuContent className="min-w-56" side="top" align="start" sideOffset={4}>
            <DropdownMenuGroup>
              <DropdownMenuLabel className="p-0 font-normal">
                <div className="flex items-center gap-2 px-1 py-1.5 text-left text-sm">{identity}</div>
              </DropdownMenuLabel>
            </DropdownMenuGroup>
            <DropdownMenuSeparator />
            <DropdownMenuGroup>
              <DropdownMenuItem onClick={() => sync()} disabled={syncing}>
                <RefreshCwIcon />
                Sync with LeetCode
              </DropdownMenuItem>
              <DropdownMenuItem
                render={
                  <a href={`https://leetcode.com/u/${status.username}/`} target="_blank" rel="noreferrer" />
                }
              >
                <ExternalLinkIcon />
                LeetCode profile
              </DropdownMenuItem>
              <DropdownMenuItem render={<a href={href("settings")} />}>
                <SettingsIcon />
                Settings
              </DropdownMenuItem>
            </DropdownMenuGroup>
          </DropdownMenuContent>
        </DropdownMenu>
      </SidebarMenuItem>
    </SidebarMenu>
  )
}
