// Commands typed in the coach box. Anything else is a recommendation request.

export type Command =
  | { type: "learned"; text: string }
  | { type: "log"; problem: string; tries: number | null; hint: boolean; failed: boolean }
  | { type: "help" }
  | { type: "ask"; text: string }
  | { type: "error"; message: string }

export const COMMAND_HELP = [
  {
    name: "learned",
    usage: "/learned <what you learned>",
    summary: "Mark a topic as learned (boosts it for 2 weeks)",
    example: "/learned video on monotonic stacks",
  },
  {
    name: "log",
    usage: "/log <problem> [tries N] [hint] [gave up]",
    summary: "Record an attempt by number or title",
    example: "/log 739 tries 3 hint",
  },
  { name: "help", usage: "/help", summary: "Show what you can type here", example: "/help" },
]

/** Commands whose name starts with what's typed after the slash ("/le" -> learned). */
export function matchCommands(input: string) {
  const m = input.match(/^\/(\S*)$/)
  if (!m) return []
  return COMMAND_HELP.filter((c) => c.name.startsWith(m[1].toLowerCase()))
}

export function parseCommand(input: string): Command {
  const text = input.trim()
  if (!text.startsWith("/")) return { type: "ask", text }

  const [head, ...rest] = text.slice(1).split(/\s+/)
  const body = rest.join(" ").trim()
  switch (head.toLowerCase()) {
    case "learned":
    case "learn":
      if (!body) return { type: "error", message: "Type what you learned first, e.g. /learned dijkstra." }
      return { type: "learned", text: body }
    case "log": {
      let problem = body.replace(/["“”'‘’]/g, "")   // /log "two sum" works too
      let tries: number | null = null
      const t = problem.match(/(?:--)?tries\s*=?\s*(\S+)/i)
      if (t) {
        const n = Number(t[1])
        if (!Number.isInteger(n) || n < 1)
          return { type: "error", message: "Tries must be a whole number of 1 or more." }
        tries = n
        problem = problem.replace(t[0], " ")
      }
      const hint = /(?:--)?\bhint\b/i.test(problem)
      problem = problem.replace(/(?:--)?\bhint\b/gi, " ")
      const failed = /(?:--)?\b(gave up|give up|failed|fail)\b/i.test(problem)
      problem = problem.replace(/(?:--)?\b(gave up|give up|failed|fail)\b/gi, " ")
      problem = problem.replace(/\s+/g, " ").trim()
      if (!problem) return { type: "error", message: "Enter a problem number or title first, e.g. /log 739." }
      return { type: "log", problem, tries, hint, failed }
    }
    case "help":
    case "?":
      return { type: "help" }
    default:
      return { type: "error", message: `Unknown command /${head}. Try /help.` }
  }
}
