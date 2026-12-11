import * as React from "react"
import { PolarAngleAxis, PolarGrid, PolarRadiusAxis, Radar, RadarChart } from "recharts"

import {
  ChartContainer,
  ChartTooltip,
  ChartTooltipContent,
  type ChartConfig,
} from "@/components/ui/chart"
import type { SubtopicRating } from "@/lib/api"
import { shortName } from "@/lib/format"
import { cn } from "@/lib/utils"

const chartConfig = {
  shown: { label: "Rating", color: "var(--chart-1)" },
  overallShown: { label: "Your overall", color: "var(--mute)" },
} satisfies ChartConfig

const AXES = 8
// >1 stretches the gaps: strong subtopics reach far out, weak ones pull in hard.
const CONTRAST = 1

// The subtopics interviews ask about most, in priority order. The map shows the
// first AXES of these that the user has a rating in, so it stays the same.
const INTERVIEW_CORE = [
  "hashing",
  "two-pointers",
  "sliding-window-variable",
  "binary-search-classic",
  "tree-dfs",
  "graph-grid",
  "dp-1d-basics",
  "backtracking-subsets",
  "heap-top-k",
  "intervals",
  "stack",
  "linked-list",
  "graph-bfs",
  "greedy",
  "prefix-sum",
  "topological-sort",
]

// The "web map": your rating in the most-asked interview subtopics, stretched
// between the weakest and strongest shown so differences stand out.
export function StrengthRadar({
  subtopics,
  overall,
  className,
}: {
  subtopics: SubtopicRating[]
  overall?: number
  className?: string
}) {
  const axes = React.useMemo(() => {
    const byId = new Map(subtopics.map((s) => [s.id, s]))
    return INTERVIEW_CORE.map((id) => byId.get(id))
      .filter((s): s is SubtopicRating => !!s)
      .slice(0, AXES)
  }, [subtopics])

  if (axes.length < 3) {
    return (
      <p className="px-4 text-center text-sm text-muted-foreground">
        The web map appears once you have ratings in at least 3 subtopics.
      </p>
    )
  }

  // Normalise across the shown subtopics (and the overall ring), then curve it.
  const values = axes.map((s) => s.rating).concat(overall ?? [])
  const lo = Math.min(...values)
  const hi = Math.max(...values)
  const scale = (r: number) => (hi === lo ? 60 : 8 + 92 * Math.pow((r - lo) / (hi - lo), CONTRAST))

  const data = axes.map((s) => ({
    subtopic: shortName(s.name, 14),
    name: s.name,
    rating: s.rating,
    shown: Math.round(scale(s.rating)),
    overallShown: overall !== undefined ? Math.round(scale(overall)) : null,
  }))

  return (
    <div className={cn("relative", className)}>
      <ChartContainer config={chartConfig} className="size-full">
        <RadarChart data={data} outerRadius="68%">
          <ChartTooltip
            cursor={false}
            content={
              <ChartTooltipContent
                labelFormatter={(_, payload) => payload?.[0]?.payload?.name}
                formatter={(_, name, item) => (
                  <span className="flex w-full justify-between gap-3">
                    <span className="text-muted-foreground">
                      {name === "overallShown" ? "Your overall" : "Rating"}
                    </span>
                    <span className="font-mono tabular-nums">
                      {name === "overallShown" ? overall : item.payload.rating}
                    </span>
                  </span>
                )}
              />
            }
          />
          <PolarAngleAxis dataKey="subtopic" tick={{ fontSize: 10 }} />
          <PolarGrid />
          <PolarRadiusAxis domain={[0, 100]} tick={false} axisLine={false} />
          {overall !== undefined && (
            <Radar
              dataKey="overallShown"
              stroke="var(--color-overallShown)"
              strokeDasharray="4 4"
              fill="none"
              isAnimationActive={false}
            />
          )}
          <Radar
            dataKey="shown"
            stroke="var(--color-shown)"
            strokeWidth={1.5}
            fill="var(--color-shown)"
            fillOpacity={0.08}
            dot={{ r: 2.5, fillOpacity: 1 }}
          />
        </RadarChart>
      </ChartContainer>
    </div>
  )
}
