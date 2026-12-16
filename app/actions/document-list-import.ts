"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { requireRole } from "@/lib/authz";
import { isProjectWritable, READONLY_MESSAGE } from "@/lib/tasks";
import { firstWorksheet, readWorkbook, sheetToGrid, XLSX_FILE_PATTERN } from "@/lib/xlsx-read";
import { parseDocumentList } from "@/lib/parse-document-list";
import { normalizeName } from "@/lib/parse-master";
import { FIRST_REVISION_NAME } from "@/lib/revision-lifecycle";

export interface DocumentListImportState {
  ok?: boolean;
  error?: string;
  created?: number;
  skippedExisting?: number;
  warnings?: string[];
  detectedColumns?: Record<string, string | null>;
  at?: number;
}

const MAX_ROWS = 1000;

/**
 * Cadastra de uma vez os documentos de uma lista padronizada (XLSX).
 *
 * Cada linha vira um documento com a revisão inicial e o evento CREATED, igual
 * ao cadastro rápido. Documento já existente no projeto (mesmo nº + nome) é
 * pulado (mesmo nome e um dos códigos igual) — reimportar a lista depois de
 * ela crescer só acrescenta o que falta.
 */
export async function importDocumentList(
  _prev: DocumentListImportState,
  formData: FormData,
): Promise<DocumentListImportState> {
  const user = await requireRole(["ADMIN", "MANAGER"]);
  const projectId = String(formData.get("projectId") ?? "");
  const file = formData.get("file");

  if (!projectId) return { error: "Projeto não identificado." };
  if (!(file instanceof File) || file.size === 0) return { error: "Selecione a planilha .xlsx." };
  if (!XLSX_FILE_PATTERN.test(file.name)) {
    return { error: "Formato não aceito. Salve a lista como .xlsx (o .xls antigo não é lido)." };
  }
  if (file.size > 8 * 1024 * 1024) return { error: "Arquivo acima de 8 MB." };

  const project = await prisma.project.findFirst({
    where: { id: projectId, organizationId: user.organizationId },
    select: { id: true, status: true, internalReview: true },
  });
  if (!project) return { error: "Projeto não encontrado." };
  if (!isProjectWritable(project.status)) return { error: READONLY_MESSAGE };

  let parsed;
  try {
    const wb = await readWorkbook(Buffer.from(await file.arrayBuffer()));
    parsed = parseDocumentList(sheetToGrid(firstWorksheet(wb)));
  } catch {
    return { error: "Não consegui ler o arquivo. Confirme que é um .xlsx válido." };
  }
  if (parsed.rows.length === 0) {
    return {
      error: parsed.errors[0]?.message ?? "Nenhum documento encontrado na planilha.",
      detectedColumns: parsed.detectedColumns,
    };
  }
  if (parsed.rows.length > MAX_ROWS) {
    return { error: `A lista tem ${parsed.rows.length} documentos; o limite por importação é ${MAX_ROWS}.` };
  }

  const [disciplines, existing] = await Promise.all([
    prisma.discipline.findMany({
      where: { organizationId: user.organizationId, isActive: true },
      select: { id: true, tag: true, name: true },
    }),
    prisma.document.findMany({
      where: { projectId },
      select: { number: true, clientNumber: true, name: true },
    }),
  ]);
  const discByKey = new Map<string, string>();
  for (const d of disciplines as { id: string; tag: string; name: string }[]) {
    discByKey.set(normalizeName(d.tag), d.id);
    discByKey.set(normalizeName(d.name), d.id);
  }
  // Já existe se o nome bate e ao menos um dos códigos informados também.
  const existingKeys = new Set<string>();
  for (const d of existing as { number: string | null; clientNumber: string | null; name: string }[]) {
    const n = d.name.toLowerCase();
    if (d.number) existingKeys.add(`p:${d.number.toLowerCase()}|${n}`);
    if (d.clientNumber) existingKeys.add(`c:${d.clientNumber.toLowerCase()}|${n}`);
  }
  const alreadyThere = (row: { number: string | null; clientNumber: string | null; name: string }) => {
    const n = row.name.toLowerCase();
    return (
      (!!row.number && existingKeys.has(`p:${row.number.toLowerCase()}|${n}`)) ||
      (!!row.clientNumber && existingKeys.has(`c:${row.clientNumber.toLowerCase()}|${n}`))
    );
  };

  const warnings = parsed.errors.map((e) => `Linha ${e.line}: ${e.message}`);
  let skippedExisting = 0;
  const toCreate = [];
  for (const row of parsed.rows) {
    if (alreadyThere(row)) {
      skippedExisting += 1;
      continue;
    }
    let disciplineId: string | null = null;
    if (row.discipline) {
      disciplineId = discByKey.get(normalizeName(row.discipline)) ?? null;
      if (!disciplineId) {
        warnings.push(`Linha ${row.line}: disciplina "${row.discipline}" não cadastrada — importado sem disciplina.`);
      }
    }
    toCreate.push({ row, disciplineId });
  }

  // Tudo ou nada: uma falha no meio não deixa a lista pela metade.
  await prisma.$transaction(
    toCreate.map(({ row, disciplineId }) =>
      prisma.document.create({
        data: {
          projectId,
          name: row.name,
          number: row.number,
          clientNumber: row.clientNumber,
          type: row.type,
          sheetFormat: row.sheetFormat,
          sheetCount: row.sheetCount,
          disciplineId,
          notes: row.notes,
          revisions: {
            create: {
              name: row.revisionName ?? FIRST_REVISION_NAME,
              internalReview: project.internalReview,
              sequence: 0,
              status: "DRAFT",
              round: 0,
              dueAt: row.dueAt,
              transitions: {
                create: {
                  action: "CREATED",
                  fromStatus: null,
                  toStatus: "DRAFT",
                  round: 0,
                  actorId: user.id,
                  actorName: user.name,
                  comment: "Importado da lista de documentos",
                  dueAt: row.dueAt,
                },
              },
            },
          },
        },
        select: { id: true },
      }),
    ),
  );

  revalidatePath(`/projects/${projectId}/documents`);
  revalidatePath(`/projects/${projectId}`);
  revalidatePath("/documents");

  return {
    ok: true,
    created: toCreate.length,
    skippedExisting,
    warnings,
    detectedColumns: parsed.detectedColumns,
    at: Date.now(),
  };
}
