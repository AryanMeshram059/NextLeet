// Minimal scrollbars that only show while something is scrolling.
// Any element that scrolls gets the `is-scrolling` class for a moment;
// index.css hides scrollbar thumbs everywhere except on that class.

const timers = new WeakMap<Element, number>()

export function installScrollingClass(hideAfterMs = 800) {
  document.addEventListener(
    "scroll",
    (e) => {
      const el = e.target === document ? document.documentElement : (e.target as Element)
      if (!(el instanceof Element)) return
      el.classList.add("is-scrolling")
      window.clearTimeout(timers.get(el))
      timers.set(
        el,
        window.setTimeout(() => el.classList.remove("is-scrolling"), hideAfterMs)
      )
    },
    { capture: true, passive: true }
  )
}
