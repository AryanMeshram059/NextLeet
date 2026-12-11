import { zodResolver } from "@hookform/resolvers/zod"
import { Controller, useForm } from "react-hook-form"
import { z } from "zod"

import { Button } from "@/components/ui/button"
import {
  Field,
  FieldDescription,
  FieldError,
  FieldGroup,
  FieldLabel,
} from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Spinner } from "@/components/ui/spinner"
import { api, errorMessage } from "@/lib/api"
import { href } from "@/lib/router"

// shadcn's form pattern: react-hook-form + zod, rendered with Field components.
const schema = z
  .object({
    username: z
      .string()
      .trim()
      .max(40, "That's longer than any LeetCode username.")
      .regex(/^[A-Za-z0-9_-]*$/, "Usernames only use letters, numbers, - and _."),
    cookie: z.string().trim(),
  })
  .refine((v) => v.username || v.cookie, {
    message: "Enter your LeetCode username, or paste your cookie.",
    path: ["username"],
  })

type Values = z.infer<typeof schema>

export function SignupPage({ onDone }: { onDone: () => void }) {
  const form = useForm<Values>({
    resolver: zodResolver(schema),
    defaultValues: { username: "", cookie: "" },
  })
  const busy = form.formState.isSubmitting

  async function onSubmit(values: Values) {
    try {
      await api.init(values.username, values.cookie)
      onDone()
    } catch (err) {
      // Put the server's message on the field it's about.
      const msg = errorMessage(err)
      const field = /cookie/i.test(msg) ? "cookie" : /user/i.test(msg) ? "username" : "root"
      form.setError(field, { message: msg })
    }
  }

  return (
    <div className="flex flex-1 items-start justify-center px-4 pt-24 pb-16">
      <div className="flex w-full max-w-sm flex-col gap-8">
        <div className="flex flex-col gap-2">
          <h1 className="type-display-md">Connect your LeetCode account.</h1>
          <p className="type-body-sm text-muted-foreground">
            Your problems download while you pick your topics.
          </p>
        </div>

        <form id="signup" onSubmit={form.handleSubmit(onSubmit)} noValidate>
          <FieldGroup>
            <Controller
              name="username"
              control={form.control}
              render={({ field, fieldState }) => (
                <Field data-invalid={fieldState.invalid || undefined}>
                  <FieldLabel htmlFor="username">LeetCode username</FieldLabel>
                  <Input
                    {...field}
                    id="username"
                    autoFocus
                    autoComplete="off"
                    placeholder="your_handle"
                    aria-invalid={fieldState.invalid || undefined}
                  />
                  {fieldState.invalid && <FieldError errors={[fieldState.error]} />}
                </Field>
              )}
            />
            <Controller
              name="cookie"
              control={form.control}
              render={({ field, fieldState }) => (
                <Field data-invalid={fieldState.invalid || undefined}>
                  <FieldLabel htmlFor="cookie">
                    LeetCode cookie <span className="font-normal text-muted-foreground">(optional)</span>
                  </FieldLabel>
                  <Input
                    {...field}
                    id="cookie"
                    type="password"
                    autoComplete="off"
                    className="font-mono"
                    placeholder="LEETCODE_SESSION"
                    aria-invalid={fieldState.invalid || undefined}
                  />
                  {fieldState.invalid ? (
                    <FieldError errors={[fieldState.error]} />
                  ) : (
                    <FieldDescription>
                      <a href={href("cookie-help")} target="_blank" rel="noreferrer" className="text-link hover:underline">
                        How do I find my cookie?
                      </a>
                    </FieldDescription>
                  )}
                </Field>
              )}
            />
            <Field>
              <Button type="submit" form="signup" disabled={busy}>
                {busy && <Spinner data-icon="inline-start" />}
                {busy ? "Checking…" : "Continue"}
              </Button>
              {form.formState.errors.root && (
                <FieldError errors={[form.formState.errors.root]} />
              )}
            </Field>
          </FieldGroup>
        </form>
      </div>
    </div>
  )
}
