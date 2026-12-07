import { requirePlatformAdmin } from "@/lib/authz";
import { getSystemSettings } from "@/lib/server/system-settings";
import { adminClearNotice, adminSetMaintenance, adminSetNotice } from "@/app/actions/platform-admin";
import { AdminActionForm } from "@/components/admin/action-form";
import { PageHeader, StatusPill, stamp, toLocalInput } from "@/components/admin/admin-ui";
import { isNoticeActive } from "@/lib/platform";
import { Card, Field, SectionTitle, inputClass } from "@/components/ui";

export const dynamic = "force-dynamic";

export default async function AdminCommunicationPage() {
  await requirePlatformAdmin();
  const s = await getSystemSettings();
  const now = new Date();
  const noticeOn = isNoticeActive(s, now);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Aviso e manutenção"
        description="Fale com todos os usuários de uma vez, ou feche o sistema para uma manutenção."
      />

      <Card>
        <SectionTitle>Aviso geral</SectionTitle>
        <p className="mb-3 text-sm text-ink-soft">
          Faixa no topo de todas as telas, para todos os usuários, dentro do período escolhido (horário de Brasília).
          Sem início, vale já; sem fim, fica até ser retirado.
        </p>
        {s?.noticeText ? (
          <p className="mb-3 flex flex-wrap items-center gap-2 text-sm">
            {noticeOn ? (
              <StatusPill tone="ok">no ar</StatusPill>
            ) : (
              <StatusPill tone="neutral">fora do período</StatusPill>
            )}
            <span className="text-ink">{s.noticeText}</span>
            <span className="text-xs text-ink-faint">
              {stamp(s.noticeStartsAt)} → {stamp(s.noticeEndsAt)}
            </span>
          </p>
        ) : null}
        <AdminActionForm action={adminSetNotice} label="Publicar aviso">
          <Field label="Texto" hint="Até 300 caracteres.">
            <input
              name="noticeText"
              required
              maxLength={300}
              defaultValue={s?.noticeText ?? ""}
              className={inputClass}
              placeholder="Manutenção programada sábado, 10/01, das 8h às 10h."
            />
          </Field>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Início">
              <input
                type="datetime-local"
                name="noticeStartsAt"
                defaultValue={toLocalInput(s?.noticeStartsAt)}
                className={inputClass}
              />
            </Field>
            <Field label="Fim">
              <input
                type="datetime-local"
                name="noticeEndsAt"
                defaultValue={toLocalInput(s?.noticeEndsAt)}
                className={inputClass}
              />
            </Field>
          </div>
        </AdminActionForm>
        {s?.noticeText ? (
          <AdminActionForm className="mt-3" action={adminClearNotice} label="Retirar aviso" variant="outline" />
        ) : null}
      </Card>

      <Card>
        <SectionTitle>Modo manutenção</SectionTitle>
        <p className="mb-3 text-sm text-ink-soft">
          Ligado, só você entra. Os demais veem a página de manutenção; as sessões deles voltam a valer quando
          desligar, sem precisar entrar de novo. As rotinas agendadas (ACC e DRI) continuam rodando.
        </p>
        {s?.maintenanceMode ? (
          <div className="space-y-3">
            <p className="flex items-center gap-2 text-sm">
              <StatusPill tone="warn">Ligado</StatusPill>
              <span className="text-ink-soft">{s.maintenanceMessage ?? "Sem mensagem."}</span>
            </p>
            <AdminActionForm action={adminSetMaintenance} hidden={{ on: "0" }} label="Desligar manutenção" />
          </div>
        ) : (
          <AdminActionForm
            action={adminSetMaintenance}
            hidden={{ on: "1" }}
            label="Ligar manutenção"
            variant="outline"
            confirm="Ligar o modo manutenção? Todos, menos você, perdem o acesso até desligar."
          >
            <Field label="Mensagem aos usuários" hint="Opcional.">
              <input
                name="maintenanceMessage"
                maxLength={300}
                className={inputClass}
                placeholder="Atualização em andamento. Previsão de retorno: 10h."
              />
            </Field>
          </AdminActionForm>
        )}
      </Card>
    </div>
  );
}
