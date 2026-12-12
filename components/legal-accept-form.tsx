"use client";

import { useActionState } from "react";
import { useFormStatus } from "react-dom";
import { acceptLegalTerms, type LegalFormState } from "@/app/actions/legal";
import { Button } from "@/components/ui";

function Submit() {
  const { pending } = useFormStatus();
  return (
    <Button type="submit" disabled={pending}>
      {pending ? "Registrando…" : "Aceitar e continuar"}
    </Button>
  );
}

export function LegalAcceptForm({ next }: { next: string }) {
  const [state, action] = useActionState<LegalFormState, FormData>(acceptLegalTerms, {});
  return (
    <form action={action} className="space-y-4">
      <input type="hidden" name="next" value={next} />
      <label className="flex items-start gap-2.5 text-sm text-ink">
        <input type="checkbox" name="aceite" required className="mt-0.5 h-4 w-4" />
        <span>
          Li e aceito os{" "}
          <a href="/termos" target="_blank" rel="noopener" className="underline">Termos de Uso</a> e estou ciente da{" "}
          <a href="/privacidade" target="_blank" rel="noopener" className="underline">Política de Privacidade</a>.
        </span>
      </label>
      {state.error ? (
        <p className="rounded-md border border-st-stuck/25 bg-st-stuck-bg px-3 py-2 text-[13px] text-st-stuck-fg">
          {state.error}
        </p>
      ) : null}
      <Submit />
    </form>
  );
}
