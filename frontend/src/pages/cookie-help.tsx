import * as React from "react"

import { Kbd } from "@/components/ui/kbd"
import cookiesShot from "@/assets/help/step-cookies.png"
import devtoolsShot from "@/assets/help/step-devtools.png"
import sessionShot from "@/assets/help/step-session.png"

// How to find the LEETCODE_SESSION cookie. A standalone page (no app chrome),
// opened in its own tab from the sign-up form. The screenshots are real Chrome
// DevTools captures with every cookie value blurred out.

function Shot({ src, alt }: { src: string; alt: string }) {
  return (
    <img
      src={src}
      alt={alt}
      loading="lazy"
      className="w-full rounded-xl border bg-card shadow-sm"
    />
  )
}

const STEPS: { title: string; text: React.ReactNode; figure?: React.ReactNode }[] = [
  {
    title: "Sign in to LeetCode",
    text: "Open leetcode.com in Chrome or Edge and log in.",
  },
  {
    title: "Open DevTools, then the Application tab",
    text: (
      <>
        Press <Kbd>F12</Kbd> (or <Kbd>Ctrl</Kbd> <Kbd>Shift</Kbd> <Kbd>I</Kbd>). Not seeing
        Application? Click » at the end of the tabs.
      </>
    ),
    figure: <Shot src={devtoolsShot} alt="Chrome DevTools with the Application tab highlighted" />,
  },
  {
    title: "Open LeetCode's cookies",
    text: "In the left panel: Storage → Cookies → https://leetcode.com.",
    figure: <Shot src={cookiesShot} alt="Application tab, Cookies, https://leetcode.com selected" />,
  },
  {
    title: "Copy LEETCODE_SESSION",
    text: (
      <>
        Click the LEETCODE_SESSION row. Its full value appears below: click it, press{" "}
        <Kbd>Ctrl</Kbd> <Kbd>A</Kbd> then <Kbd>Ctrl</Kbd> <Kbd>C</Kbd>.
      </>
    ),
    figure: <Shot src={sessionShot} alt="The LEETCODE_SESSION row and its value panel (value blurred)" />,
  },
  {
    title: "Paste it into NextLeet",
    text: "Back on the sign-up tab, paste it into the cookie field and continue.",
  },
]

export function CookieHelpPage() {
  return (
    <div className="mx-auto flex w-full max-w-4xl flex-col gap-10 px-4 py-12 md:px-8">
      <div className="flex flex-col gap-3">
        <span className="type-caption-mono text-mute">NextLeet · Help</span>
        <h1 className="type-display-lg">Find your LeetCode cookie.</h1>
      </div>

      <ol className="flex flex-col gap-12">
        {STEPS.map((s, i) => (
          <li key={s.title} className="flex flex-col gap-4">
            <div className="flex items-baseline gap-3">
              <span className="font-mono text-sm text-leetcode tabular-nums">
                {String(i + 1).padStart(2, "0")}
              </span>
              <div className="flex flex-col gap-1">
                <h2 className="type-display-sm">{s.title}</h2>
                <p className="text-sm text-muted-foreground">{s.text}</p>
              </div>
            </div>
            {s.figure}
          </li>
        ))}
      </ol>

      <p className="border-t pt-6 text-sm text-muted-foreground">
        Treat the cookie like a password and don't share it. It stops working when you log out of
        LeetCode.
      </p>
    </div>
  )
}
