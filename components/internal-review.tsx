"use client";

import { useActionState } from "react";
import { useFormStatus } from "react-dom";
import {
  giveVerifierOpinion,
  sendToVerification,
  startSelfReview,
  waiveInternalCycle,
  type CycleState,
} from "@/app/actions/internal-review";
import { Button, Field, inputClass } from "@/components/ui";

function Submit({ label, pending: pendingLabel, variant }: { label: string; pending: string; variant?: "danger" }) {
  const { pending } = useFormStatus();
  return (
    <Button
      type="submit"
      disabled={pending}
      className={variant === "danger" ? "bg-white! text-st-stuck-fg! ring-1 ring-st-stuck/40 hover:bg-st-stuck-bg!" : undefined}
    >
      {pending ? pendingLabel : label}
    </Button>
  );
}

function Feedback({ state }: { state: CycleState }) {
  if (!state.error) return null;
  return (
    <p className="rounded-md border border-st-stuck/25 bg-st-stuck-bg px-3 py-2 text-[13px] text-st-stuck-fg">{state.error}</p>
  );
}

export function StartSelfReviewForm({ revisionId, hasFile }: { revisionId: string; hasFile: boolean }) {
  const [state, action] = useActionState<CycleState, FormData>(startSelfReview, {});
  return (
    <form action={action} className="space-y-2">
      <input type="hidden" name="revisionId" value={revisionId} />
      {hasFile ? (
        <Submit label="Iniciar autorrevisão" pending="Iniciando…" />
      ) : (
        <p className="text-sm text-ink-soft">Anexe o PDF da revisão (lista de revisões) para iniciar a autorrevisão.</p>
      )}
      <Feedback state={state} />
    </form>
  );
}

export function SendToVerificationForm({
  revisionId,
  checklist,
  verifiers,
  blockers,
  needsNewFile,
}: {
  revisionId: string;
  checklist: string[];
  verifiers: { id: string; name: string }[];
  blockers: number;
  needsNewFile: boolean;
}) {
  const [state, action] = useActionState<CycleState, FormData>(sendToVerification, {});
  return (
    <form action={action} className="space-y-3">
      <input type="hidden" name="revisionId" value={revisionId} />
      {checklist.length > 0 ? (
        <fieldset className="space-y-1.5">
          <legend className="mb-1 text-xs font-medium text-ink-soft">Checklist da autorrevisão</legend>
          {checklist.map((item, i) => (
            <label key={i} className="flex items-start gap-2 text-sm text-ink-body">
              <input type="checkbox" name="checklist" value={i} className="mt-0.5" /> {item}
            </label>
          ))}
        </fieldset>
      ) : (
        <p className="text-xs text-ink-faint">
          Sem checklist cadastrado para este tipo de documento (Cadastros → Checklist da autorrevisão).
        </p>
      )}
      <label className="flex items-start gap-2 text-sm text-ink">
        <input type="checkbox" name="confirm" className="mt-0.5" />
        Fiz a autorrevisão completa deste PDF e corrigi o que marquei.
      </label>
      <Field label="Verificador (P2)" hint="Outra pessoa: quem emitiu não verifica.">
        <select name="verifierId" required defaultValue="" className={inputClass}>
          <option value="" disabled>
            Escolha quem verifica
          </option>
          {verifiers.map((u) => (
            <option key={u.id} value={u.id}>
              {u.name}
            </option>
          ))}
        </select>
      </Field>
      <Field label="Observação (opcional)">
        <textarea name="comment" rows={2} className={inputClass} />
      </Field>
      {needsNewFile ? (
        <p className="text-[13px] text-st-stuck-fg">A verificação reprovou esta versão: anexe o PDF corrigido antes de reenviar.</p>
      ) : null}
      {blockers > 0 ? (
        <p className="text-[13px] text-st-stuck-fg">
          {blockers} pendência(s) travam o envio: responda as pendências e encerre as da autorrevisão no PDF.
        </p>
      ) : null}
      <Submit label="Enviar para verificação" pending="Enviando…" />
      <Feedback state={state} />
    </form>
  );
}

export function VerifierOpinionForm({ revisionId, blockers }: { revisionId: string; blockers: number }) {
  const [state, action] = useActionState<CycleState, FormData>(giveVerifierOpinion, {});
  return (
    <form action={action} className="space-y-3">
      <input type="hidden" name="revisionId" value={revisionId} />
      <Field label="Comentário" hint="Obrigatório para reprovar.">
        <textarea name="comment" rows={2} className={inputClass} />
      </Field>
      {blockers > 0 ? (
        <p className="text-[13px] text-ink-soft">
          {blockers} pendência(s) interna(s) não resolvida(s): para aprovar, encerre (ou aceite como desvio) no PDF. Para devolver ao
          projetista, reprove.
        </p>
      ) : null}
      <div className="flex flex-wrap gap-2">
        <button
          type="submit"
          name="decision"
          value="APPROVE"
          disabled={blockers > 0}
          className="rounded-md bg-accent px-3 py-1.5 text-sm font-medium text-white disabled:opacity-40"
        >
          Aprovar (pronta para o cliente)
        </button>
        <button
          type="submit"
          name="decision"
          value="REJECT"
          className="rounded-md px-3 py-1.5 text-sm font-medium text-st-stuck-fg ring-1 ring-st-stuck/40 hover:bg-st-stuck-bg"
        >
          Reprovar (volta ao projetista)
        </button>
      </div>
      <Feedback state={state} />
    </form>
  );
}

export function WaiveCycleForm({ revisionId }: { revisionId: string }) {
  const [state, action] = useActionState<CycleState, FormData>(waiveInternalCycle, {});
  return (
    <form action={action} className="space-y-2 border-t border-line pt-3">
      <input type="hidden" name="revisionId" value={revisionId} />
      <Field
        label="Dispensar ciclo interno (gerente)"
        hint="A revisão segue sem autorrevisão e sem verificação e pode ser enviada ao cliente. O motivo fica no histórico."
      >
        <textarea name="reason" rows={2} required className={inputClass} placeholder="Ex.: projeto já em andamento ao ser lançado no sistema." />
      </Field>
      <Field label="Data da dispensa" hint="Vazio = hoje. Pode ser uma data passada, para projeto já em andamento.">
        <input type="date" name="occurredAt" className={inputClass} />
      </Field>
      <Submit label="Dispensar ciclo interno" pending="Dispensando…" variant="danger" />
      <Feedback state={state} />
    </form>
  );
}
