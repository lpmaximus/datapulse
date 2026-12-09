import clsx from "clsx";
import { Empty } from "@/components/ui";
import { ClickableRow } from "@/components/clickable-row";
import { ResizableTable, Th, Td } from "@/components/table-ui";
import { formatDate } from "@/lib/format";
import { meetingState, MEETING_STATE_LABEL, MEETING_STATE_COLOR } from "@/lib/meetings";
import type { MeetingRow } from "@/types/models";

function StateCell({ state }: { state: ReturnType<typeof meetingState> }) {
  return (
    <span className={clsx("inline-flex items-center gap-1.5 text-xs font-medium text-ink")}>
      <span className={clsx("h-2 w-2 rounded-full", MEETING_STATE_COLOR[state])} />
      {MEETING_STATE_LABEL[state]}
    </span>
  );
}

/**
 * Lista de reuniões — do projeto (mais recentes primeiro) ou, com
 * `showProject`, da carteira inteira (`/meetings`), com a coluna Projeto e
 * o link de cada linha apontando para o projeto dela em vez de `projectId`.
 */
export function MeetingTable({
  meetings,
  now,
  projectId,
  showProject = false,
}: {
  meetings: MeetingRow[];
  now: Date;
  /** Obrigatório quando `showProject` é falso (lista dentro de um projeto). */
  projectId?: string;
  showProject?: boolean;
}) {
  if (meetings.length === 0) {
    return <Empty>Nenhuma reunião registrada. Cadastre a primeira em "Nova reunião".</Empty>;
  }
  return (
    <div className="dp-scroll dp-box dp-box-canvas max-h-[30rem] rounded-xl border border-line bg-surface shadow-xs">
      <ResizableTable id={showProject ? "meetings-table-portfolio" : "meetings-table"} className="w-full border-collapse">
        <thead className="bg-canvas">
          <tr>
            <Th className="min-w-[240px] pl-4">Reunião</Th>
            {showProject ? <Th className="min-w-[160px]">Projeto</Th> : null}
            <Th className="w-[130px]">Data</Th>
            <Th className="w-[170px]">Estado</Th>
            <Th>Marco</Th>
            <Th align="right" className="w-[130px]">Pendências</Th>
          </tr>
        </thead>
        <tbody>
          {meetings.map((m) => {
            const state = meetingState(m.date, m._count.topics, now);
            const href = showProject && m.project
              ? `/projects/${m.project.id}/meetings/${m.id}`
              : `/projects/${projectId}/meetings/${m.id}`;
            return (
              <ClickableRow
                key={m.id}
                href={href}
                className="border-t border-line hover:bg-canvas/60"
              >
                <Td className="max-w-[360px] pl-4">
                  <p className="truncate text-ink">{m.title || m.subject || "Reunião"}</p>
                  {m.number != null ? <p className="truncate text-xs text-ink-faint">Ata nº {m.number}</p> : null}
                </Td>
                {showProject ? (
                  <Td className="truncate text-ink-soft">{m.project?.name ?? "—"}</Td>
                ) : null}
                <Td className="tabular-nums text-ink-soft">{formatDate(m.date)}</Td>
                <td className="h-px border-l border-line p-0 px-3">
                  <StateCell state={state} />
                </td>
                <Td className="text-ink-soft">{m.milestone?.name ?? "—"}</Td>
                <Td align="right">{m._count.requests > 0 ? m._count.requests : "—"}</Td>
              </ClickableRow>
            );
          })}
        </tbody>
      </ResizableTable>
    </div>
  );
}
