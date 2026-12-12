import { NextResponse, type NextRequest } from "next/server";
import { get } from "@vercel/blob";
import { prisma } from "@/lib/prisma";
import { getCurrentUser } from "@/lib/session";
import { projectVisibility } from "@/lib/visibility";
import { exportPdfWithMarkups, type ExportMarkup } from "@/lib/markup-export";
import type { MarkupColor, MarkupKind, MarkupLineStyle, MarkupStatus, Point } from "@/lib/markups";

export const maxDuration = 60;

/**
 * PDF da revisão com as marcações desenhadas e, por padrão, a lista de
 * pendências (ISSUES) no final. Gerado na hora; nada é gravado. Mesmas
 * checagens da rota do arquivo (sessão, organização, visibilidade).
 * ?lista=0 → só as folhas marcadas, sem a lista.
 * ?cliente=1 → só as marcações do cliente: autorrevisão e verificação são
 * internas e não vão ao cliente.
 */
export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const user = await getCurrentUser();
  if (!user || user.mustChangePassword) return new NextResponse("Não autenticado", { status: 401 });

  const { id } = await params;
  const file = await prisma.projectFile.findFirst({
    where: { id, organizationId: user.organizationId, project: projectVisibility(user), revisionRole: "ISSUE" },
    select: {
      id: true,
      pathname: true,
      fileName: true,
      sha256: true,
      project: { select: { name: true } },
      revision: { select: { name: true, document: { select: { number: true, name: true } } } },
    },
  });
  if (!file || !file.revision) return new NextResponse("Não encontrado", { status: 404 });

  const result = await get(file.pathname, { access: "private" });
  if (!result || result.statusCode !== 200) return new NextResponse("Não encontrado", { status: 404 });
  const original = new Uint8Array(await new Response(result.stream).arrayBuffer());

  const rows = await prisma.documentMarkup.findMany({
    where: {
      fileId: file.id,
      organizationId: user.organizationId,
      ...(request.nextUrl.searchParams.get("cliente") === "1" ? { origin: { in: ["CLIENT", "AI"] } } : {}),
    },
    orderBy: { number: "asc" },
    select: {
      number: true,
      page: true,
      kind: true,
      color: true,
      strokeWidth: true,
      lineStyle: true,
      geometry: true,
      comment: true,
      authorName: true,
      createdAt: true,
      status: true,
      reply: true,
      repliedByName: true,
      repliedAt: true,
    },
  });
  const markups: ExportMarkup[] = rows.map((m) => ({
    ...m,
    kind: m.kind as MarkupKind,
    color: m.color as MarkupColor,
    lineStyle: m.lineStyle as MarkupLineStyle,
    status: m.status as MarkupStatus,
    points: ((m.geometry as { points?: Point[] })?.points ?? []) as Point[],
  }));

  const includeList = request.nextUrl.searchParams.get("lista") !== "0";
  let pdf: Uint8Array;
  try {
    pdf = await exportPdfWithMarkups(original, markups, {
      documentNumber: file.revision.document.number ?? file.revision.document.name,
      documentName: file.revision.document.name,
      revisionName: file.revision.name,
      projectName: file.project.name,
      fileName: file.fileName,
      sha256: file.sha256,
      generatedBy: user.name,
      generatedAt: new Date(),
    }, { includeList });
  } catch {
    return new NextResponse("Não foi possível gerar o PDF com marcações deste arquivo.", { status: 422 });
  }

  const base = file.fileName.replace(/\.pdf$/i, "");
  const name = `${base}_${includeList ? "marcado-com-pendencias" : "marcado"}.pdf`;
  return new NextResponse(Buffer.from(pdf), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `attachment; filename*=UTF-8''${encodeURIComponent(name)}`,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
