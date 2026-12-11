import * as React from "react"

// A tiny hash router: #/ (home), #/progress, #/topics, #/settings, #/cookie-help.
export type Route = "home" | "progress" | "topics" | "settings" | "cookie-help"

const ROUTES: Route[] = ["home", "progress", "topics", "settings", "cookie-help"]

function parse(): Route {
  const r = window.location.hash.replace(/^#\/?/, "").split("?")[0]
  return (ROUTES as string[]).includes(r) ? (r as Route) : "home"
}

export function useRoute() {
  const [route, setRoute] = React.useState<Route>(parse)
  React.useEffect(() => {
    const onChange = () => setRoute(parse())
    window.addEventListener("hashchange", onChange)
    return () => window.removeEventListener("hashchange", onChange)
  }, [])
  return route
}

export function href(route: Route) {
  return route === "home" ? "#/" : `#/${route}`
}

export function navigate(route: Route) {
  window.location.hash = href(route)
}
