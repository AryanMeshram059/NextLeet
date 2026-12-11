# NextLeet: design and layout

This file describes how the NextLeet frontend looks and is laid out. What the
app shows and does (every element, message and API call) is in
[`APP_DESCRIPTION.md`](APP_DESCRIPTION.md); this file decides where those
things go.

---

## 1. Design system

- **shadcn/ui only.** Every visual element comes from the shadcn registry
  (`@shadcn`). No other design system, no custom visual language.
- **Theme:** shadcn's default theme and CSS variables (`--background`,
  `--card`, `--primary`, `--muted`, `--border`, ...). Colours, radius,
  typography, spacing and shadows are whatever shadcn defines; we don't override
  them with our own palette.
- **Light and dark mode:** both, following the system setting (shadcn's
  `.dark` class).
- **Stack:** React + Tailwind CSS, with components added through the shadcn
  CLI / MCP server.
- **Icons:** the icon library shadcn is configured with (lucide).

---

## 2. Page layout

The home page is a full-height screen with a **top bar** and **three panes**
below it.

```
┌──────────────────────────────────────────────────────────────────────┐
│ TOP BAR: navigation links only                                       │
├────────────────┬───────────────────────────────────┬─────────────────┤
│ LEFT PANE      │ CENTRE PANE                       │ RIGHT PANE      │
│                │                                   │                 │
│ Problems you   │ Problems recommended by NextLeet  │ AI off: radar   │
│ have already   │ (the core of the app)             │ chart (web map) │
│ done           │                                   │ AI on: gradient │
│                │ click a problem → its stats open  │ orb, output     │
│ click one →    │ in a dropdown below it            │ below it        │
│ its stats open │                                   │                 │
│ in a dropdown  │                                   │ ┌─────────────┐ │
│                │                                   │ │ text box [⏻]│ │
│                │                                   │ └─────────────┘ │
└────────────────┴───────────────────────────────────┴─────────────────┘
```

- Each pane scrolls on its own; the top bar and the right pane's text box
  stay in place.
- Pane widths: left and right are narrower side panes, the centre takes the
  remaining space.

### 2.1 Top bar

- Contains **navigation links only**. No search bar and no text inputs.
- Sits at the top of the screen, full width.

### 2.2 Left pane: problems you've done

- A list of the problems the user has already solved or attempted (gave up).
- Each row shows the problem and its status at a glance.
- **Clicking a row expands it in place (dropdown)** to show more stats about
  that problem, for example difficulty and rating, the subtopics it trains,
  the user's attempts (tries, hint, gave up, date) and the hint toggle.
- Clicking again collapses it.

### 2.3 Centre pane: recommended problems (the core of the app)

- Shows **only the problems NextLeet recommends** (the "What to solve next"
  list, `/api/ask` or `/api/coach`). This is the main feature of the app.
- No full problem catalogue, no search box, no text input here.
- Each row shows the recommendation summary (position, number and title,
  difficulty and rating, reason, badges).
- **Clicking a row expands it in place (dropdown)**, the same way as the left
  pane, showing the full details: reason or AI "why", "Focus:" line, kind tag
  (Just learned / Revision / Revisit), interview badges, subtopic tags, and
  the actions (open on LeetCode, Already solved, Not interested).
- Revision and Revisit picks stay at the end of the list and look different
  from normal picks.
- When the user asks for problems in the right pane's text box, the results
  replace the list here.

### 2.4 Right pane: the coach

The right pane has **two modes**, switched by the toggle in its text box.

**Text box (bottom of the pane)**
- The **only place in the app where the user types** on the home page.
- Contains the text input and an **AI mode toggle switch**. Nothing else (no
  send button); Enter submits.

**AI off (normal mode)**
- The area above the text box shows the **web map**: a radar chart of the
  user's subtopic strengths.
- Typing a request and pressing Enter gets plain recommendations
  (`/api/ask`); the problems appear in the **centre pane**.

**AI on**
- The web map is replaced by a **gradient orb**, similar to Claude's voice
  assistant, which animates while the coach is thinking.
- The AI's **output is shown below the orb** (for example the overview and
  how the request was understood).
- The recommended problems still appear in the **centre pane** only, never in
  the right pane.
- If no OpenRouter key is set, the toggle can't be turned on and explains how
  to add a key in Settings.

---

## 3. shadcn components by area

| Area | Components |
|---|---|
| Top bar | `navigation-menu` (or `button` links), `badge`, `tooltip`, `avatar` |
| Pane layout | `resizable` or `sidebar`, `scroll-area`, `separator` |
| Left and centre rows with dropdown details | `item`, `collapsible` (or `accordion`), `badge` |
| Recommendation actions | `button`, `alert-dialog` (confirm "Not interested") |
| Web map | `chart` (radar) |
| Right pane text box | `input-group`, `switch` |
| AI output | `message`, `bubble`, `message-scroller` |
| Loading and feedback | `spinner`, `skeleton`, `sonner`, `alert` |
| Empty lists | `empty` |
| Sign-up, settings, topic picker | `field`, `input`, `label`, `checkbox`, `card`, `button` |

The gradient orb is not part of the `@shadcn` registry (see open questions).

---

## 4. Open questions

1. **Navigation links:** which pages does the top bar link to (e.g. Home,
   Topics, Progress, Settings)?
2. **Other dashboard panels:** where do Overall level, Subtopic strengths
   (with rating breakdowns), Progress chart, Learn next, "Learned something
   new?" and "Log an attempt" go? If all typing happens in the right pane's
   text box, do "learned something new" and "log an attempt" become commands
   typed there?
3. **Gradient orb:** use a component from another shadcn-compatible registry
   (e.g. `@react-bits` Orb), or build it with Tailwind from shadcn tokens?
4. **AI output:** keep a chat-style history, or show only the latest answer?
5. **Sign-up, topic picker and Settings:** full separate pages, or dialogs /
   sheets over the home page?

---

## 5. Decisions (implemented in `frontend/`)

1. **Navigation:** top bar links to **Home · Progress · Topics · Settings**
   (hash routes `#/`, `#/progress`, `#/topics`, `#/settings`).
2. **Other panels:** Progress page = overall level, progress line, "Log an
   attempt", subtopic strengths with breakdowns, web map. Topics page =
   "Learned something new?", Learn next, topic picker.
3. **Typing:** both. The coach box accepts `/learned <text>`, `/log <problem>
   [tries N] [hint] [gave up]` and `/help`; the same actions also exist as
   forms on Progress and Topics.
4. **Orb:** `@react-bits/Orb-TS-TW` (no extra dependencies). Large while the
   thread is empty, small once messages arrive, faster while thinking.
5. **AI output:** the AI Elements Chat pattern (`message-scroller`, `message`,
   `bubble`, `marker`, `trace`), a history that resets on reload.
6. **Left pane** is a shadcn `Sidebar` (collapsible, Ctrl+B); the right pane is
   a second `Sidebar side="right"`, shown from the `xl` breakpoint and in a
   `Sheet` (Coach button) below it.
7. **Sign-up and the topic picker** are full pages; Settings is a page.
