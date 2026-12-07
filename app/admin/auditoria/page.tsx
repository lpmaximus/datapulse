import Link from "next/link";
import { prisma } from "@/lib/prisma";
import { requirePlatformAdmin } from "@/lib/authz";
import { PageHeader, Table, Td, stamp } from "@/components/admin/admin-ui";
import { inputClass } from "@/components/ui";

export const dynamic = "force-dynamic";

const GROUPS: [string, string][] = [
  ["", "Tudo"],
  ["user.", "Usuários"],
  ["access.", "Acessos"],
  ["workspace.", "Workspaces"],
  ["session.", "Sessões"],
  ["login.", "Login"],
  ["password.", "Senhas"],
  ["maintenance.", "Manutenção"],
  ["notice.", "Avisos"],
];

export default async function AdminAuditPage({
  searchParams,
}: {
  searchParams: Promise<{ grupo?: string; q?: string }>;
}) {
  await requirePlatformAdmin();
  const { grupo = "", q = "" } = await searchParams;
  const term = q.trim();

  const rows = await prisma.auditLog.findMany({
    where: {
      ...(grupo ? { action: { startsWith: grupo } } : {}),
      ...(term
        ? {
            OR: [
              { summary: { contains: term, mode: "insensitive" } },
              { actorEmail: { contains: term, mode: "insensitive" } },
            ],
          }
        : {}),
    },
    orderBy: { createdAt: "desc" },
    take: 300,
  });

  const qs = new URLSearchParams({ ...(grupo ? { grupo } : {}), ...(term ? { q: term } : {}) }).toString();

  return (
    <div className="space-y-6">
      <PageHeader
        title="Auditoria"
        description="Registro permanente das ações do administrador e dos eventos de segurança. Não pode ser editado nem apagado."
      />
      <div className="flex flex-wrap items-center gap-2">
        {GROUPS.map(([value, label]) => (
          <Link
            key={value}
            href={`/admin/auditoria${value ? `?grupo=${value}` : ""}`}
            className={
              grupo === value
                ? "rounded-md bg-accent-soft px-3 py-1.5 text-sm font-medium text-ink"
                : "rounded-md px-3 py-1.5 text-sm text-ink-soft hover:bg-canvas"
            }
          >
            {label}
          </Link>
        ))}
        <form className="ml-auto flex gap-2">
          {grupo ? <input type="hidden" name="grupo" value={grupo} /> : null}
          <input name="q" defaultValue={term} placeholder="Buscar" className={`${inputClass} w-56`} />
        </form>
        <a
          href={`/admin/auditoria/csv${qs ? `?${qs}` : ""}`}
          className="rounded-md border border-line px-3 py-1.5 text-sm text-ink hover:bg-canvas"
        >
          Exportar CSV
        </a>
      </div>

      <Table head={["Quando", "Quem", "Ação", "O que aconteceu", "IP"]}>
        {rows.map((r) => (
          <tr key={r.id}>
            <Td className="whitespace-nowrap">{stamp(r.createdAt)}</Td>
            <Td className="text-xs">{r.actorEmail}</Td>
            <Td className="font-mono text-xs text-ink-soft">{r.action}</Td>
            <Td>{r.summary}</Td>
            <Td className="font-mono text-xs text-ink-soft">{r.ip ?? "—"}</Td>
          </tr>
        ))}
      </Table>
      {rows.length === 0 ? <p className="text-sm text-ink-soft">Nenhum registro.</p> : null}
    </div>
  );
}
