// Typed client for the NextLeet FastAPI server (see docs/APP_DESCRIPTION.md §10).

export type Status = {
  username: string | null
  onboarded: boolean
  synced: boolean
  ai: boolean
  cookie: boolean
  cookie_expired?: boolean
  last_synced?: number | null
}

export type Breakdown = {
  solved?: number
  tracked?: number
  estimated?: boolean
  volume?: number
  difficulty?: number
  level?: number
  bands?: { Easy?: number; Medium?: number; Hard?: number }
  need?: { Easy?: number; Medium?: number; Hard?: number }
  credit?: { Easy?: number; Medium?: number; Hard?: number }
  quality?: number
  signals?: number
  climb?: number
}

export type SubtopicRating = {
  id: string
  name: string
  category: string
  rating: number
  rust: number
  /** Rating points gained (or lost) since the start of today. */
  today: number
  solved: number
  last_practiced: number | null
  breakdown: Breakdown
}

export type RecentAttempt = {
  id: number
  slug: string
  title: string
  solved: number | boolean
  tries: number | null
  used_hint: number | boolean
  source: string
  attempted_at: number
}

export type Stats = {
  username: string
  overall: number
  known_count: number
  tracked_solved: number
  subtopics: SubtopicRating[]
  history: { day: string; overall: number }[]
  learned: { id: string; name: string }[]
  recent: RecentAttempt[]
}

export type Attempt = {
  id: number
  slug: string
  title: string
  number: string | null
  difficulty: Difficulty | null
  rating: number | null
  badges: string[]
  solved: boolean
  tries: number | null
  used_hint: boolean
  source: string
  attempted_at: number
  subtopics: string[]
  subtopic_ids: string[]
  url: string
}

export type Difficulty = "Easy" | "Medium" | "Hard"
export type PickKind = "practice" | "learned" | "revision" | "revisit"

export type Pick = {
  slug: string
  id: string
  title: string
  difficulty: Difficulty
  rating: number
  kind: PickKind
  reason: string
  subtopic: string
  subtopics: string[]
  subtopic_ids: string[]
  badges: string[]
  url: string
  why?: string
  focus?: string
}

export type Understood = {
  subtopics: string[]
  difficulties: string[]
  interview_only: boolean
  count: number
  not_learned: string[]
}

export type AskResult = {
  overall: number
  picks: Pick[]
  understood: Understood
  via: "ai" | "plain"
  note: string | null
}

export type CoachResult = {
  ai: boolean
  overview: string
  items: Pick[]
  understood: Understood
  via: "ai" | "plain"
  note?: string
}

export type TopicGroup = {
  category: string
  subtopics: {
    id: string
    name: string
    known: boolean
    always: boolean
    prereqs: string[]
    problems: number
  }[]
}

export type LearnNextItem = {
  id: string
  name: string
  category: string
  prereqs: string[]
  interview_problems: number
}

export type RatingChange = { topic: string; before: number; after: number }

export class ApiError extends Error {
  status: number
  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  let res: Response
  try {
    res = await fetch(path, {
      ...init,
      headers: { "Content-Type": "application/json", ...init?.headers },
    })
  } catch {
    throw new ApiError(0, "Couldn't reach the NextLeet server. Is it running?")
  }
  const body = await res.json().catch(() => null)
  if (!res.ok) {
    const detail =
      body && typeof body.detail === "string"
        ? body.detail
        : `Request failed (${res.status}).`
    throw new ApiError(res.status, detail)
  }
  return body as T
}

const post = <T>(path: string, data?: unknown) =>
  request<T>(path, { method: "POST", body: JSON.stringify(data ?? {}) })

const qs = (params: Record<string, string | number | undefined>) => {
  const p = new URLSearchParams()
  for (const [k, v] of Object.entries(params))
    if (v !== undefined && v !== "") p.set(k, String(v))
  const s = p.toString()
  return s ? `?${s}` : ""
}

export const api = {
  status: () => request<Status>("/api/status"),
  init: (username: string, cookie: string) =>
    post<{ message: string }>("/api/init", { username, cookie }),
  sync: () => post<{ ok: boolean }>("/api/sync"),
  topics: () => request<TopicGroup[]>("/api/topics"),
  saveTopics: (known: string[]) =>
    post<{ known: number; added_prereqs: string[] }>("/api/topics", { known }),
  learned: (body: { text?: string; ids?: string[] }) =>
    post<{
      subtopics: string[]
      via: "ai" | "text" | "id"
      note: string | null
      added_prereqs: string[]
    }>("/api/learned", body),
  learnNext: () => request<LearnNextItem[]>("/api/learn-next"),
  stats: () => request<Stats>("/api/stats"),
  attempts: () => request<Attempt[]>("/api/attempts"),
  ask: (q = "", n?: number) => request<AskResult>(`/api/ask${qs({ q, n })}`),
  coach: (q = "", n?: number) =>
    request<CoachResult>(`/api/coach${qs({ q, n })}`),
  log: (problem: string, tries: number | null, hint: boolean, failed: boolean) =>
    post<{ title: string; changes: RatingChange[] }>("/api/log", {
      problem,
      tries,
      hint,
      failed,
    }),
  resolve: (problem: string, outcome: "solved" | "gave_up") =>
    post<{
      title: string
      /** What was recorded: LeetCode's answer when it has one, else what was pressed. */
      outcome: "solved" | "gave_up"
      pressed: "solved" | "gave_up"
      /** LeetCode disagreed with the button, so LeetCode won. */
      overridden: boolean
      found_on_leetcode: boolean
      tries: number | null
      changes: RatingChange[]
    }>("/api/resolve", { problem, outcome }),
  setSubtopics: (problem: string, subtopics: string[]) =>
    post<{
      title: string
      subtopics: string[]
      custom: boolean
      changes: RatingChange[]
    }>("/api/problem/subtopics", { problem, subtopics }),
  mark: (problem: string, action: "solved" | "hide") =>
    post<{ title: string; action: string }>("/api/mark", { problem, action }),
  hint: (attemptId: number, used: boolean) =>
    post<{ title: string; used_hint: boolean; changes: RatingChange[] }>(
      `/api/attempts/${attemptId}/hint`,
      { used }
    ),
  deleteUser: () =>
    request<{ deleted: boolean; message: string }>("/api/user", { method: "DELETE" }),
  setOpenRouter: (value: string) =>
    post<{ saved: boolean; message: string }>("/api/settings/openrouter", {
      value,
    }),
  setLeetCode: (value: string) =>
    post<{ saved: boolean; message: string }>("/api/settings/leetcode", {
      value,
    }),
}

export const errorMessage = (e: unknown) =>
  e instanceof Error ? e.message : String(e)
