"use client";

import { useActionState } from "react";
import { useFormStatus } from "react-dom";
import { createWorkspace, type WorkspaceFormState } from "@/app/actions/workspaces";
import { Button, Field, inputClass } from "@/components/ui";

function SubmitButton() {
  const { pending } = useFormStatus();
  return (
    <Button type="submit" disabled={pending} className="w-full">
      {pending ? "Criando…" : "Criar workspace"}
    </Button>
  );
}

/** Quem cria vira administrador do workspace e entra nele em seguida. */
export function WorkspaceCreateForm() {
  const [state, formAction] = useActionState<WorkspaceFormState, FormData>(createWorkspace, {});

  return (
    <form action={formAction} className="space-y-3">
      <Field label="Nome do workspace">
        <input name="name" required maxLength={60} className={inputClass} placeholder="IDG Engenharia" />
      </Field>
      <p className="text-xs text-ink-soft">
        Você será o administrador deste workspace e poderá cadastrar a equipe em Usuários.
      </p>

      {state.error ? (
        <p className="rounded-md border border-st-stuck/25 bg-st-stuck-bg px-3 py-2 text-[13px] text-st-stuck-fg">
          {state.error}
        </p>
      ) : null}

      <SubmitButton />
    </form>
  );
}
