import * as React from "react"
import { Trash2Icon } from "lucide-react"
import { toast } from "sonner"

import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card"
import { Field, FieldDescription, FieldError, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Spinner } from "@/components/ui/spinner"
import { errorMessage } from "@/lib/api"
import { api } from "@/lib/api"
import { useAppState } from "@/lib/app-state"
import { href, navigate } from "@/lib/router"
import { PageHeader } from "@/components/page-header"

export function SettingsPage() {
  const { status } = useAppState()
  const cookieRef = React.useRef<HTMLInputElement>(null)

  React.useEffect(() => {
    if (window.location.hash.includes("focus=cookie")) cookieRef.current?.focus()
  }, [])

  return (
    <div className="mx-auto flex w-full max-w-2xl flex-col gap-4 px-4 py-8 md:px-6">
      <PageHeader
        className="mb-2"
        eyebrow="Settings"
        title="Keys, cookies and topics."
        description="Secrets are stored only in this app's local database and are never shown again after saving."
      />

      <Card>
        <CardHeader>
          <CardTitle>Topics</CardTitle>
          <CardDescription>Choose the subtopics you've learned.</CardDescription>
          <CardAction>
            <Button variant="outline" render={<a href={href("topics")} />} nativeButton={false}>
              Edit the topics I know
            </Button>
          </CardAction>
        </CardHeader>
      </Card>

      <SecretCard
        title="AI coach (OpenRouter)"
        description={
          <>
            Optional. Create a free key at{" "}
            <a href="https://openrouter.ai/keys" target="_blank" rel="noreferrer" className="text-link underline-offset-4 hover:underline">
              openrouter.ai/keys
            </a>{" "}
            and paste it here. It's checked with OpenRouter, then stored only in
            this app's local database.
          </>
        }
        active={!!status?.ai}
        activeLabel="AI coach on"
        label="OpenRouter key"
        placeholder="sk-or-..."
        saveLabel="Save key"
        emptyError="Paste your OpenRouter key first."
        save={api.setOpenRouter}
      />

      <SecretCard
        inputRef={cookieRef}
        title="Full solved list (LeetCode cookie)"
        description={
          <a href={href("cookie-help")} target="_blank" rel="noreferrer" className="text-link hover:underline">
            How do I find my cookie?
          </a>
        }
        active={!!status?.cookie}
        activeLabel={status?.cookie_expired ? "Expired" : "Connected"}
        expired={!!status?.cookie_expired}
        label="LeetCode cookie"
        placeholder="LEETCODE_SESSION value"
        saveLabel="Save & import"
        emptyError="Paste your LeetCode cookie first."
        save={api.setLeetCode}
      />

      <DeleteDataCard />
    </div>
  )
}

// Danger zone: wipes the account and everything stored for it, after the user
// types their username to confirm. The app then returns to sign-up.
function DeleteDataCard() {
  const { status, refreshStatus } = useAppState()
  const [confirm, setConfirm] = React.useState("")
  const [busy, setBusy] = React.useState(false)
  const username = status?.username ?? ""
  const matches = confirm.trim().toLowerCase() === username.toLowerCase() && !!username

  async function remove() {
    setBusy(true)
    try {
      const r = await api.deleteUser()
      toast.success(r.message)
      navigate("home")
      await refreshStatus()
    } catch (e) {
      toast.error(errorMessage(e))
      setBusy(false)
    }
  }

  return (
    <Card className="border-destructive/40 ring-destructive/20">
      <CardHeader>
        <CardTitle className="text-destructive">Delete all my data</CardTitle>
        <CardDescription>
          Removes your account, ratings, attempts, known topics, hidden problems,
          progress history, OpenRouter key and LeetCode cookie from this app. This
          can't be undone. Your LeetCode account isn't touched.
        </CardDescription>
      </CardHeader>
      <CardFooter>
        <AlertDialog onOpenChange={(open) => !open && setConfirm("")}>
          <AlertDialogTrigger render={<Button variant="destructive" />}>
            <Trash2Icon data-icon="inline-start" />
            Delete all my data
          </AlertDialogTrigger>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Delete everything for “{username}”?</AlertDialogTitle>
              <AlertDialogDescription>
                All your NextLeet data is permanently deleted and you'll start again at
                sign-up. Type your username to confirm.
              </AlertDialogDescription>
            </AlertDialogHeader>
            <Field>
              <FieldLabel htmlFor="confirm-delete" className="sr-only">
                Your username
              </FieldLabel>
              <Input
                id="confirm-delete"
                autoComplete="off"
                value={confirm}
                placeholder={username}
                onChange={(e) => setConfirm(e.target.value)}
              />
            </Field>
            <AlertDialogFooter>
              <AlertDialogCancel disabled={busy}>Cancel</AlertDialogCancel>
              <Button variant="destructive" disabled={!matches || busy} onClick={remove}>
                {busy && <Spinner data-icon="inline-start" />}
                Delete permanently
              </Button>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </CardFooter>
    </Card>
  )
}

function SecretCard({
  title,
  description,
  active,
  activeLabel,
  expired,
  label,
  placeholder,
  saveLabel,
  emptyError,
  save,
  inputRef,
}: {
  title: string
  description: React.ReactNode
  active: boolean
  activeLabel: string
  expired?: boolean
  label: string
  placeholder: string
  saveLabel: string
  emptyError: string
  save: (value: string) => Promise<{ saved: boolean; message: string }>
  inputRef?: React.Ref<HTMLInputElement>
}) {
  const { refreshStatus, refreshData, loadRecs } = useAppState()
  const [value, setValue] = React.useState("")
  const [busy, setBusy] = React.useState<"save" | "remove" | null>(null)
  const [error, setError] = React.useState<string | null>(null)
  const [done, setDone] = React.useState<string | null>(null)
  const id = React.useId()

  async function run(kind: "save" | "remove") {
    if (kind === "save" && !value.trim()) {
      setError(emptyError)
      return
    }
    setBusy(kind)
    setError(null)
    setDone(null)
    try {
      const r = await save(kind === "save" ? value.trim() : "")
      setValue("")
      setDone(r.message)
      toast.success(r.message)
      await refreshStatus()
      refreshData()
      loadRecs()
    } catch (e) {
      setError(errorMessage(e))
    } finally {
      setBusy(null)
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>{title}</CardTitle>
        <CardDescription>{description}</CardDescription>
        <CardAction>
          {active ? (
            <Badge variant={expired ? "destructive" : "secondary"}>{activeLabel}</Badge>
          ) : (
            <Badge variant="outline">Not set</Badge>
          )}
        </CardAction>
      </CardHeader>
      <CardContent>
        <Field data-invalid={!!error || undefined}>
          <FieldLabel htmlFor={id}>{label}</FieldLabel>
          <Input
            ref={inputRef}
            id={id}
            type="password"
            autoComplete="off"
            value={value}
            placeholder={placeholder}
            aria-invalid={!!error || undefined}
            onChange={(e) => {
              setValue(e.target.value)
              setError(null)
              setDone(null)
            }}
            onKeyDown={(e) => e.key === "Enter" && run("save")}
          />
          {error ? <FieldError>{error}</FieldError> : done ? <FieldDescription>{done}</FieldDescription> : null}
        </Field>
      </CardContent>
      <CardFooter className="gap-2">
        <Button onClick={() => run("save")} disabled={busy !== null}>
          {busy === "save" && <Spinner data-icon="inline-start" />}
          {busy === "save" ? "Checking…" : saveLabel}
        </Button>
        {active && (
          <Button variant="outline" onClick={() => run("remove")} disabled={busy !== null}>
            {busy === "remove" && <Spinner data-icon="inline-start" />}
            {busy === "remove" ? "Removing…" : "Remove"}
          </Button>
        )}
      </CardFooter>
    </Card>
  )
}
