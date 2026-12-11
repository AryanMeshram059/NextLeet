import * as React from "react"
import { ArrowRightIcon, CrosshairIcon, SparklesIcon } from "lucide-react"

import { useAppState } from "@/lib/app-state"
import { href } from "@/lib/router"
import { cn } from "@/lib/utils"

// Three stacked promo banners for NextLeet's own features. They use fixed,
// poster-like colours on purpose, like in-app promotions.

const DAY = 86400

/** Current streak (consecutive active days ending today or yesterday) and this week's attempts. */
function useStreak() {
  const { attempts } = useAppState()
  return React.useMemo(() => {
    const offset = new Date().getTimezoneOffset() * 60
    const days = new Set<number>()
    let week = 0
    const today = Math.floor((Date.now() / 1000 - offset) / DAY)
    for (const a of attempts ?? []) {
      if (!a.attempted_at) continue
      const d = Math.floor((a.attempted_at - offset) / DAY)
      days.add(d)
      if (today - d < 7) week += 1
    }
    let streak = 0
    let d = days.has(today) ? today : today - 1
    while (days.has(d)) {
      streak += 1
      d -= 1
    }
    return { streak, week }
  }, [attempts])
}

function Banner({
  className,
  children,
  ...props
}: React.ComponentProps<"a">) {
  return (
    <a
      {...props}
      className={cn(
        "group relative flex h-24 w-full overflow-hidden rounded-2xl p-4 text-left transition-transform duration-200 hover:-translate-y-0.5",
        className
      )}
    >
      {children}
    </a>
  )
}

export function PromoBanners({ onEnableAi }: { onEnableAi: () => void }) {
  const { status, stats, loadRecs } = useAppState()
  const { streak, week } = useStreak()
  const weakest = stats?.subtopics.length
    ? stats.subtopics.reduce((a, b) => (b.rating < a.rating ? b : a))
    : null

  return (
    <div className="flex w-full flex-col gap-3">
      {/* 1. Streak: dark arcade-style card. */}
      <Banner href={href("progress")} className="bg-[#0c0f0d] text-white ring-1 ring-white/10">
        <div className="relative z-10 flex flex-1 flex-col justify-between">
          <span className="font-mono text-[10px] tracking-[0.2em] text-[#6dff8f]/80 uppercase">
            Current streak
          </span>
          <div className="flex items-baseline gap-1.5">
            <span className="font-mono text-3xl leading-none font-bold text-[#6dff8f] [text-shadow:0_0_12px_#6dff8f99]">
              {streak}
            </span>
            <span className="text-xs text-white/70">day{streak === 1 ? "" : "s"}</span>
          </div>
          <span className="flex items-center gap-1 font-mono text-[10px] tracking-wider text-[#ffa116] uppercase">
            <span>▸▸</span> View progress
          </span>
        </div>
        <div className="flex flex-col items-end justify-center gap-0.5 pr-1 text-right">
          <span className="font-mono text-2xl leading-none font-bold text-white">{week}</span>
          <span className="text-[11px] text-white/60">attempts this week</span>
        </div>
      </Banner>

      {/* 2. AI coach: warm card, like a premium upsell. */}
      <Banner
        href={status?.ai ? undefined : href("settings")}
        onClick={(e) => {
          if (status?.ai) {
            e.preventDefault()
            onEnableAi()
          }
        }}
        className="cursor-pointer bg-linear-to-br from-[#fff1c7] to-[#ffd98a] text-[#5b3a06]"
      >
        <div className="relative z-10 flex flex-1 flex-col justify-between">
          <span className="text-[15px] leading-tight font-semibold">
            {status?.ai ? "Your AI coach is ready" : "Unlock the AI coach"}
          </span>
          <span className="flex items-center gap-2 text-xs">
            <span className="rounded-full bg-[#5b3a06] px-2 py-0.5 font-semibold text-[#ffd98a]">
              {status?.ai ? "Turn it on" : "Free key"}
            </span>
            <span className="opacity-75">{status?.ai ? "Explains every pick" : "via OpenRouter"}</span>
          </span>
        </div>
        <div className="flex size-11 shrink-0 items-center justify-center self-center rounded-xl bg-[#2b2b2b] text-[#ffc53d] shadow-lg transition-transform group-hover:rotate-6">
          <SparklesIcon className="size-5" />
        </div>
        <SparklesIcon className="absolute -right-3 -bottom-4 size-20 text-[#5b3a06]/10" />
      </Banner>

      {/* 3. Weak spot: deep violet card that filters the picks to it. */}
      {weakest && (
        <Banner
          href="#/"
          onClick={(e) => {
            e.preventDefault()
            loadRecs(weakest.name)
          }}
          className="cursor-pointer bg-linear-to-br from-[#1b1442] via-[#2a1a6b] to-[#4b1f8f] text-white"
        >
          <div className="relative z-10 flex min-w-0 flex-1 flex-col justify-between">
            <span className="font-mono text-[10px] tracking-[0.2em] text-[#c4b5fd] uppercase">
              Weakest spot · {weakest.rating}
            </span>
            <span className="truncate text-[15px] leading-tight font-semibold">{weakest.name}</span>
            <span className="flex items-center gap-1 text-xs text-[#c4b5fd]">
              Practise it now
              <ArrowRightIcon className="size-3 transition-transform group-hover:translate-x-0.5" />
            </span>
          </div>
          <CrosshairIcon className="absolute top-1/2 -right-4 size-24 -translate-y-1/2 text-white/10" />
        </Banner>
      )}
    </div>
  )
}
