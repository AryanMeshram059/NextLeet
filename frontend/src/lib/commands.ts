// Commands typed in the coach box. Anything else is a recommendation request.

export type Command =
  | { type: "learned"; text: string }
  | { type: "log"; problem: string; tries: number | null; hint: boolean; failed: boolean }
  | { type: "help" }
  | { type: "ask"; text: string }
  | { type: "error"; message: string }

export const COMMAND_HELP = [
  { usage: "/learned <what you learned>", example: "/learned video on monotonic stacks" },
  { usage: "/log <problem> [tries N] [hint] [gave up]", example: "/log 739 tries 3 hint" },
  { usage: "/help", example: "/help" },
]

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
      let problem = body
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
