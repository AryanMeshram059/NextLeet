import * as React from "react"
import {
  ArrowUpIcon,
  MessageCircleDashedIcon,
  MicIcon,
  RotateCwIcon,
  SparklesIcon,
} from "lucide-react"
import { toast } from "sonner"

import { Bubble, BubbleContent } from "@/components/ui/bubble"
import { Button } from "@/components/ui/button"
import { ActivityHeatmap } from "@/components/activity-heatmap"
import { PromoBanners } from "@/components/promo-banners"
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty"
import {
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupTextarea,
} from "@/components/ui/input-group"
import { Marker } from "@/components/ui/marker"
import { Message, MessageContent } from "@/components/ui/message"
import {
  MessageScroller,
  MessageScrollerButton,
  MessageScrollerContent,
  MessageScrollerItem,
  MessageScrollerProvider,
  MessageScrollerViewport,
} from "@/components/ui/message-scroller"
import { Spinner } from "@/components/ui/spinner"
import { Switch } from "@/components/ui/switch"
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip"
import { Trace, TraceIcon, TraceLine, TraceTitle } from "@/components/ui/trace"
import { api, errorMessage } from "@/lib/api"
import { useAppState } from "@/lib/app-state"
import { COMMAND_HELP, matchCommands, parseCommand, type Command } from "@/lib/commands"
import { formatChange, understoodLine } from "@/lib/format"
import { cn } from "@/lib/utils"

type Reply = { lines: string[]; marker?: string; tone?: "default" | "error" }

type ChatMessage = {
  id: string
  role: "user" | "coach"
  reply: Reply
  pending?: string
}

let nextId = 0
const newId = () => `m${++nextId}`

function greeting() {
  const h = new Date().getHours()
  return h < 12 ? "Morning" : h < 18 ? "Afternoon" : "Evening"
}

// Dictation through the browser's Web Speech API (Chrome / Edge).
type Recognition = {
  lang: string
  interimResults: boolean
  continuous: boolean
  onresult: (e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void
  onend: () => void
  onerror: () => void
  start: () => void
  stop: () => void
}

function useDictation(onText: (text: string) => void) {
  const Ctor = (window as unknown as Record<string, unknown>).SpeechRecognition ??
    (window as unknown as Record<string, unknown>).webkitSpeechRecognition
  const supported = typeof Ctor === "function"
  const [listening, setListening] = React.useState(false)
  const rec = React.useRef<Recognition | null>(null)

  function toggle() {
    if (!supported) return
    if (listening) {
      rec.current?.stop()
      return
    }
    const r = new (Ctor as new () => Recognition)()
    r.lang = "en-US"
    r.interimResults = true
    r.continuous = false
    r.onresult = (e) =>
      onText(Array.from(e.results).map((res) => res[0].transcript).join(""))
    r.onend = () => setListening(false)
    r.onerror = () => setListening(false)
    rec.current = r
    setListening(true)
    r.start()
  }

  return { supported, listening, toggle }
}

export function CoachPanel({ className }: { className?: string }) {
  const { status, recs, setRecs, loadRecs, refreshData, refreshStatus } = useAppState()

  const aiAvailable = !!status?.ai
  const [aiMode, setAiMode] = React.useState(false)
  const [input, setInput] = React.useState("")
  const [thinking, setThinking] = React.useState(false)
  const [messages, setMessages] = React.useState<ChatMessage[]>([])
  const formRef = React.useRef<HTMLFormElement>(null)
  const ai = aiMode
  const dictation = useDictation(setInput)
  // AI mode opens without a key, but nothing can be sent until one is saved.
  // Commands (/log, /learned, /help) don't need the AI, so they always go through.
  const isCommand = input.trim().startsWith("/")
  const canSend = !thinking && (!ai || aiAvailable || isCommand)
  const suggestions = thinking ? [] : matchCommands(input)

  function pickCommand(name: string) {
    setInput(`/${name} `)
    formRef.current?.querySelector("textarea")?.focus()
  }

  async function run(cmd: Command): Promise<Reply> {
    if (cmd.type === "help")
      return {
        lines: [
          "Type a request in plain words to get problems in the centre, e.g. “3 medium DP problems for interviews”.",
          ...COMMAND_HELP.map((c) => `${c.usage}: ${c.summary}. For example: ${c.example}`),
        ],
      }
    if (cmd.type === "error") return { lines: [cmd.message], tone: "error" }

    if (cmd.type === "ask") {
      setRecs({ loading: true, error: null })
      if (ai) {
        const r = await api.coach(cmd.text)
        setRecs({
          picks: r.items,
          source: r.ai ? "coach" : "plain",
          query: cmd.text,
          understood: cmd.text ? r.understood : undefined,
          loading: false,
        })
        const lines: string[] = []
        if (r.overview) lines.push(r.overview)
        if (r.note) lines.push(`${r.note}. Showing plain recommendations.`)
        if (r.understood.not_learned.length)
          lines.push(`You haven't marked ${r.understood.not_learned.join(", ")} as learned; showing them anyway.`)
        lines.push(`${r.items.length} problems are in the centre pane.`)
        return {
          lines,
          marker: cmd.text
            ? `Understood${r.via === "ai" ? " (by AI)" : ""}: ${understoodLine(r.understood)}`
            : undefined,
        }
      }
      const r = await api.ask(cmd.text)
      setRecs({ picks: r.picks, source: "plain", query: cmd.text, understood: r.understood, loading: false })
      const lines = [
        r.picks.length
          ? `${r.picks.length} problems are in the centre pane.`
          : "No matching problems. Try another subtopic or difficulty.",
      ]
      if (r.understood.not_learned.length)
        lines.unshift(`You haven't marked ${r.understood.not_learned.join(", ")} as learned; showing them anyway.`)
      if (r.note) lines.push(`(${r.note})`)
      return { lines, marker: `Understood: ${understoodLine(r.understood)}` }
    }

    if (cmd.type === "learned") {
      const r = await api.learned({ text: cmd.text })
      const lines = [
        `Added ${r.subtopics.join(", ")}${r.via === "ai" ? " (matched by AI)" : ""}. Its problems are boosted for 2 weeks.`,
      ]
      if (r.added_prereqs.length) lines.push(`Also added prerequisites: ${r.added_prereqs.join(", ")}.`)
      if (r.note) lines.push(`(${r.note})`)
      refreshData()
      if (recs.source === "plain") loadRecs(recs.query)   // the newly learned topic changes the picks
      return { lines }
    }

    const r = await api.log(cmd.problem, cmd.tries, cmd.hint, cmd.failed)
    refreshData()
    if (recs.source === "plain") loadRecs(recs.query)   // a problem you just logged shouldn't stay in the list
    return {
      lines: [`Logged ${r.title}.`, ...(r.changes.length ? r.changes.map(formatChange) : ["No rating changed."])],
    }
  }

  async function submit() {
    const text = input.trim()
    if (!canSend || !text) return
    setInput("")
    const cmd = parseCommand(text)
    const coachId = newId()

    if (ai) {
      const pending =
        cmd.type === "ask"
          ? "Ordering and explaining your picks…"
          : cmd.type === "learned"
            ? "Matching what you learned…"
            : cmd.type === "log"
              ? "Logging your attempt…"
              : undefined
      setMessages((m) => [
        ...m,
        { id: newId(), role: "user", reply: { lines: [text] } },
        { id: coachId, role: "coach", reply: { lines: [] }, pending },
      ])
    }

    setThinking(true)
    let reply: Reply
    try {
      reply = await run(cmd)
    } catch (e) {
      setRecs({ loading: false })
      if (cmd.type === "ask" && ai) refreshStatus()
      reply = { lines: [errorMessage(e)], tone: "error" }
    } finally {
      setThinking(false)
    }

    if (ai) {
      setMessages((m) => m.map((x) => (x.id === coachId ? { ...x, reply, pending: undefined } : x)))
    } else {
      // AI off: there is no thread, so replies show as toasts.
      const [first, ...rest] = reply.marker ? [reply.marker, ...reply.lines] : reply.lines
      const show = reply.tone === "error" ? toast.error : toast.success
      show(first, { description: rest.join("\n") || undefined })
    }
  }

  return (
    <div className={cn("relative flex h-full min-h-0 flex-col p-3", className)}>
      {/* Normal mode: an activity heatmap and promo banners above the input. In AI
          mode the floating chat card covers them and they fade back behind it. */}
      <div
        aria-hidden={ai}
        className={cn(
          "absolute inset-x-3 top-3 bottom-36 flex flex-col items-stretch justify-start gap-3 overflow-hidden px-4 pt-4 transition-[opacity,translate,scale] duration-400 ease-out will-change-[opacity,transform]",
          ai ? "pointer-events-none -translate-y-2 scale-[0.98] opacity-0" : "translate-y-0 scale-100 opacity-100"
        )}
      >
        <ActivityHeatmap className="w-full shrink-0" />
        {/* Only the banners scroll (no scrollbar); the heatmap stays put. */}
        <div className="no-scrollbar min-h-0 flex-1 overflow-y-auto overscroll-contain pb-8 mask-[linear-gradient(to_bottom,black_calc(100%-2.5rem),transparent)]">
          <PromoBanners onEnableAi={() => setAiMode(true)} />
        </div>
      </div>
      {/* AI on: a soft neutral blur under the floating card, peeking out at the sides. */}
      <div
        aria-hidden="true"
        className={cn(
          "pointer-events-none absolute -inset-x-1 top-1/3 bottom-1 rounded-[2rem] bg-foreground blur-2xl transition-opacity duration-500",
          ai ? "opacity-15 dark:opacity-10" : "opacity-0"
        )}
      />
      {/* AI on: the whole coach is one floating, rounded card. AI off: only the input floats. */}
      <div
        className={cn(
          "relative flex min-h-0 flex-1 flex-col rounded-[1.75rem] border border-transparent transition-[background-color,border-color,box-shadow] duration-400 ease-out",
          ai ? "overflow-hidden border-border bg-sidebar shadow-xl" : "pointer-events-none"
        )}
      >
      {ai ? (
        <MessageScrollerProvider autoScroll>
          <div className="flex min-h-0 flex-1 flex-col animate-in fade-in slide-in-from-bottom-2 duration-400 ease-out fill-mode-both">
          <div className="flex items-start justify-between gap-4 p-6 pb-4">
            <div className="flex flex-col gap-1">
              <div className="font-medium">New chat</div>
              <div className="text-sm text-muted-foreground">How can I help you today?</div>
            </div>
            <Tooltip>
              <TooltipTrigger
                render={
                  <Button
                    variant="outline"
                    size="icon"
                    className="rounded-full"
                    aria-label="Reset conversation"
                    onClick={() => setMessages([])}
                    disabled={thinking}
                  />
                }
              >
                <RotateCwIcon />
              </TooltipTrigger>
              <TooltipContent>
                <p>Reset</p>
              </TooltipContent>
            </Tooltip>
          </div>
          <div className="min-h-0 flex-1 border-t">
            {messages.length === 0 ? (
              <Empty className="h-full">
                <EmptyHeader>
                  <EmptyMedia variant="icon">
                    <MessageCircleDashedIcon />
                  </EmptyMedia>
                  <EmptyTitle>
                    {greeting()}
                    {status?.username ? `, ${status.username}` : ""}!
                  </EmptyTitle>
                  <EmptyDescription>
                    What are we practising today? Ask for problems in plain words, or try /learned, /log
                    and /help.
                  </EmptyDescription>
                </EmptyHeader>
              </Empty>
            ) : (
              <MessageScroller>
                <MessageScrollerViewport>
                  <MessageScrollerContent aria-busy={thinking} className="gap-6 px-6 py-4">
                    {messages.map((m) =>
                      m.role === "user" ? (
                        <MessageScrollerItem key={m.id} messageId={m.id} scrollAnchor>
                          <Message align="end">
                            <MessageContent>
                              <Bubble align="end" variant="muted">
                                <BubbleContent>{m.reply.lines[0]}</BubbleContent>
                              </Bubble>
                            </MessageContent>
                          </Message>
                        </MessageScrollerItem>
                      ) : (
                        <MessageScrollerItem key={m.id} messageId={m.id}>
                          <Message>
                            <MessageContent className="gap-3">
                              {m.pending ? (
                                <Trace>
                                  <TraceLine status="running">
                                    <TraceIcon>
                                      <Spinner />
                                    </TraceIcon>
                                    <TraceTitle>{m.pending}</TraceTitle>
                                  </TraceLine>
                                </Trace>
                              ) : (
                                <>
                                  {m.reply.marker && <Marker>{m.reply.marker}</Marker>}
                                  <Bubble variant={m.reply.tone === "error" ? "destructive" : "ghost"}>
                                    <BubbleContent className="flex flex-col gap-1.5">
                                      {m.reply.lines.map((l, i) => (
                                        <p key={i}>{l}</p>
                                      ))}
                                    </BubbleContent>
                                  </Bubble>
                                </>
                              )}
                            </MessageContent>
                          </Message>
                        </MessageScrollerItem>
                      )
                    )}
                  </MessageScrollerContent>
                </MessageScrollerViewport>
                <MessageScrollerButton />
              </MessageScroller>
            )}
          </div>
          </div>
        </MessageScrollerProvider>
      ) : (
        <div className="flex-1" />
      )}

      <div className="pointer-events-auto p-4 pt-2">
        <form
          ref={formRef}
          className="w-full"
          onSubmit={(e) => {
            e.preventDefault()
            submit()
          }}
        >
          <div className="relative">
          {/* Typing "/" lists the commands; click one, or press Tab for the first. */}
          {suggestions.length > 0 && (
            <div
              role="listbox"
              aria-label="Commands"
              className="absolute inset-x-0 bottom-full z-10 mb-2 flex flex-col overflow-hidden rounded-xl border bg-popover p-1 text-popover-foreground shadow-lg"
            >
              {suggestions.map((c) => (
                <button
                  key={c.name}
                  type="button"
                  role="option"
                  aria-selected={false}
                  className="flex w-full flex-col items-start gap-0.5 rounded-lg px-3 py-2 text-left outline-none hover:bg-accent focus-visible:bg-accent"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => pickCommand(c.name)}
                >
                  <span className="font-mono text-sm">{c.usage}</span>
                  <span className="text-xs text-muted-foreground">{c.summary}</span>
                </button>
              ))}
            </div>
          )}
          <InputGroup className="relative rounded-2xl border-border bg-card shadow-lg focus-within:border-border! focus-within:ring-0! dark:bg-sidebar-accent">
            <InputGroupTextarea
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Tab" && suggestions.length > 0) {
                  e.preventDefault()
                  pickCommand(suggestions[0].name)
                  return
                }
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault()
                  formRef.current?.requestSubmit()
                }
              }}
              placeholder={
                ai
                  ? aiAvailable
                    ? "Ask the AI coach…"
                    : "Add your OpenRouter key in Settings to chat with the AI coach"
                  : "Ask for problems, or /learned, /log, /help"
              }
              aria-label="Coach request"
              className="min-h-14"
              disabled={thinking}
            />
            <InputGroupAddon align="block-end" className="gap-2 pt-1">
              <Tooltip>
                <TooltipTrigger
                  render={<label className="flex h-8 cursor-pointer items-center gap-1.5 pl-1" />}
                >
                  <SparklesIcon
                    className={cn("size-4 transition-colors", ai ? "text-link" : "text-muted-foreground")}
                  />
                  <Switch
                    checked={ai}
                    onCheckedChange={setAiMode}
                    aria-label="AI mode"
                    className="data-checked:bg-link"
                  />
                </TooltipTrigger>
                <TooltipContent>
                  {ai
                    ? aiAvailable
                      ? "AI mode is on"
                      : "AI mode needs an OpenRouter key (Settings) before you can send"
                    : "Turn on AI mode"}
                </TooltipContent>
              </Tooltip>

              <Tooltip>
                <TooltipTrigger
                  render={
                    <InputGroupButton
                      type="button"
                      size="icon-sm"
                      variant="outline"
                      className={cn("rounded-full", dictation.listening && "border-link/40 text-link")}
                      aria-label={dictation.listening ? "Stop dictation" : "Dictate"}
                      aria-pressed={dictation.listening}
                      disabled={!dictation.supported || thinking}
                      onClick={dictation.toggle}
                    />
                  }
                >
                  <MicIcon className={dictation.listening ? "animate-pulse" : undefined} />
                </TooltipTrigger>
                <TooltipContent>
                  {!dictation.supported
                    ? "Voice input needs Chrome or Edge."
                    : dictation.listening
                      ? "Listening… click to stop"
                      : "Speak your request"}
                </TooltipContent>
              </Tooltip>

              <InputGroupButton
                type="submit"
                size="icon-sm"
                disabled={!canSend}
                className="ml-auto rounded-full bg-link text-white hover:bg-link/90"
              >
                {thinking ? <Spinner /> : <ArrowUpIcon />}
                <span className="sr-only">Send</span>
              </InputGroupButton>
            </InputGroupAddon>
          </InputGroup>
          </div>
        </form>
      </div>
      </div>
    </div>
  )
}
