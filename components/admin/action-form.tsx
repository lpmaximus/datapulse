"use client";

import { useActionState } from "react";
import { useFormStatus } from "react-dom";
import clsx from "clsx";
import type { AdminActionState } from "@/app/actions/platform-admin";
import { Button } from "@/components/ui";

type Action = (prev: AdminActionState, fd: FormData) => Promise<AdminActionState>;

function Submit({
  label,
  pendingLabel,
  variant,
}: {
  label: string;
  pendingLabel?: string;
  variant: "primary" | "outline" | "ghost";
}) {
  const { pending } = useFormStatus();
  return (
    <Button type="submit" variant={variant} disabled={pending}>
      {pending ? (pendingLabel ?? "Aguarde…") : label}
    </Button>
  );
}

/**
 * Formulário de ação do administrador da plataforma: envia, mostra erro,
 * sucesso, segredo de exibição única (senha provisória) e detalhes.
 * `confirm` pede confirmação antes de enviar (ações que derrubam acesso).
 */
export function AdminActionForm({
  action,
  label,
  pendingLabel,
  variant = "primary",
  confirm,
  hidden,
  children,
  className,
  inline = false,
}: {
  action: Action;
  label: string;
  pendingLabel?: string;
  variant?: "primary" | "outline" | "ghost";
  confirm?: string;
  hidden?: Record<string, string>;
  children?: React.ReactNode;
  className?: string;
  inline?: boolean;
}) {
  const [state, formAction] = useActionState<AdminActionState, FormData>(action, {});

  return (
    <div className={clsx(inline ? "inline-block" : "space-y-2", className)}>
      <form
        action={formAction}
        onSubmit={(e) => {
          if (confirm && !window.confirm(confirm)) e.preventDefault();
        }}
        className={clsx(inline ? "inline-flex items-center gap-2" : "space-y-3")}
      >
        {hidden
          ? Object.entries(hidden).map(([k, v]) => <input key={k} type="hidden" name={k} value={v} />)
          : null}
        {children}
        <Submit label={label} pendingLabel={pendingLabel} variant={variant} />
      </form>

      {state.error ? (
        <p className="rounded-md border border-st-stuck/25 bg-st-stuck-bg px-3 py-2 text-[13px] text-st-stuck-fg">{state.error}</p>
      ) : null}
      {state.ok ? (
        <div className="rounded-md border border-green-200 bg-green-50 px-3 py-2 text-sm text-green-800">
          <p>{state.ok}</p>
          {state.secret ? (
            <p className="mt-1">
              Senha provisória:{" "}
              <code className="select-all rounded bg-white px-1.5 py-0.5 font-mono">{state.secret}</code>
            </p>
          ) : null}
          {state.details?.length ? (
            <ul className="mt-2 max-h-64 list-disc space-y-0.5 overflow-auto pl-5 text-xs">
              {state.details.map((d) => (
                <li key={d}>{d}</li>
              ))}
            </ul>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
