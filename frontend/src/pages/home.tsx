import { CoachPanel } from "@/components/coach-panel"
import { Recommendations } from "@/components/recommendations"

// Home's main area (inside AppShell): recommendations with the coach beside them.
export function HomePage() {
  return (
    <>
      <div className="min-w-0 flex-1">
        <Recommendations />
      </div>
      <CoachPanel className="h-full w-[clamp(20rem,36%,30rem)] shrink-0" />
    </>
  )
}
