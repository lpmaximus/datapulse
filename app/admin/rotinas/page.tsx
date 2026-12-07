import { requirePlatformAdmin } from "@/lib/authz";
import {
  adminCreateBackup,
  adminDeleteBackup,
  adminDeleteOrphanBlobs,
  adminPurgeExpired,
  adminScanOrphans,
  listBackups,
} from "@/app/actions/platform-admin";
import { AdminActionForm } from "@/components/admin/action-form";
import { PageHeader, Table, Td, stamp } from "@/components/admin/admin-ui";
import { Card, SectionTitle } from "@/components/ui";

export const dynamic = "force-dynamic";

export default async function AdminRoutinesPage() {
  await requirePlatformAdmin();
  const { backups, error: backupError } = await listBackups();

  return (
    <div className="space-y-6">
      <PageHeader
        title="Rotinas"
        description="Limpezas e backup. Toda rotina mostra o que vai afetar antes, e fica registrada na auditoria."
      />

      <Card>
        <SectionTitle>Backup do banco</SectionTitle>
        <p className="mb-3 text-sm text-ink-soft">
          Cria uma cópia instantânea do banco inteiro como uma branch <code>backup-…</code> no Neon. Para restaurar, use o
          console do Neon (restaurar a branch principal a partir do backup).
        </p>
        {backups === null ? (
          <p className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-800">
            Backup não configurado. Defina <code>NEON_API_KEY</code> e <code>NEON_PROJECT_ID</code> nas variáveis de
            ambiente da Vercel (opcional: <code>NEON_PARENT_BRANCH_ID</code>, se a principal não for a padrão).
          </p>
        ) : (
          <div className="space-y-3">
            {backupError ? <p className="text-sm text-red-700">{backupError}</p> : null}
            <AdminActionForm action={adminCreateBackup} label="Fazer backup agora" pendingLabel="Criando backup…" />
            {backups.length === 0 ? (
              <p className="text-sm text-ink-soft">Nenhum backup ainda.</p>
            ) : (
              <Table head={["Backup", "Criado em", ""]}>
                {backups.map((b) => (
                  <tr key={b.id}>
                    <Td className="font-mono text-xs">{b.name}</Td>
                    <Td className="whitespace-nowrap">{stamp(b.createdAt)}</Td>
                    <Td className="text-right">
                      <AdminActionForm
                        inline
                        action={adminDeleteBackup}
                        hidden={{ branchId: b.id }}
                        label="Apagar"
                        variant="ghost"
                        confirm={`Apagar o backup ${b.name}? Não tem volta.`}
                      />
                    </Td>
                  </tr>
                ))}
              </Table>
            )}
            <p className="text-xs text-ink-faint">
              O plano gratuito do Neon limita o número de branches; apague backups antigos para abrir espaço.
            </p>
          </div>
        )}
      </Card>

      <Card>
        <SectionTitle>Arquivos órfãos</SectionTitle>
        <p className="mb-3 text-sm text-ink-soft">
          Cruza o armazenamento com o banco. <strong>Arquivo sem registro</strong> (upload interrompido) só ocupa cota e
          pode ser apagado. <strong>Registro sem arquivo</strong> é só informado — o download quebra, mas o registro é
          dado do workspace e não é apagado daqui. Envios da última hora ficam de fora.
        </p>
        <div className="flex flex-wrap items-start gap-3">
          <AdminActionForm action={adminScanOrphans} label="Verificar" variant="outline" pendingLabel="Verificando…" />
          <AdminActionForm
            action={adminDeleteOrphanBlobs}
            label="Apagar arquivos sem registro"
            variant="outline"
            pendingLabel="Apagando…"
            confirm="Apagar do armazenamento os arquivos que não têm registro no banco? A lista é refeita na hora."
          />
        </div>
      </Card>

      <Card>
        <SectionTitle>Limpeza de sessões e tentativas</SectionTitle>
        <p className="mb-3 text-sm text-ink-soft">
          Remove sessões já expiradas e tentativas de login com mais de 90 dias. A auditoria nunca é apagada.
        </p>
        <AdminActionForm action={adminPurgeExpired} label="Limpar" variant="outline" />
      </Card>
    </div>
  );
}
