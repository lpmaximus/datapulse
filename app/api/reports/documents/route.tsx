import { NextResponse, type NextRequest } from "next/server";
import { getCurrentUser } from "@/lib/session";
import { loadReportDocumentList } from "@/lib/server/report-service";
import { pdfResponse } from "@/lib/server/pdf-response";
import { DocumentListReportPdf } from "@/components/pdf/document-list-report";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 60;

/**
 * PDF com a lista dos documentos selecionados à mão no quadro de Documentos
 * ("Imprimir lista" na barra de seleção em massa). `ids` vem como lista
 * separada por vírgula na query string; cada id é reconsultado pelo
 * servidor (nunca os dados que o navegador já tinha) e filtrado pela mesma
 * visibilidade das telas — fora do que o usuário enxerga, simplesmente não
 * aparece na lista impressa.
 */
export async function GET(request: NextRequest) {
  const user = await getCurrentUser();
  if (!user || user.mustChangePassword) {
    return new NextResponse("Não autenticado", { status: 401 });
  }

  const idsParam = request.nextUrl.searchParams.get("ids") ?? "";
  const ids = [...new Set(idsParam.split(",").map((v) => v.trim()).filter(Boolean))].slice(0, 500);
  if (ids.length === 0) {
    return new NextResponse("Nenhum documento selecionado", { status: 400 });
  }

  const documents = await loadReportDocumentList(user, ids);
  const missingCount = ids.length - documents.length;

  return pdfResponse(
    <DocumentListReportPdf documents={documents} missingCount={missingCount} generatedAt={new Date()} />,
    "lista-de-documentos",
    request.nextUrl.searchParams.get("download") === "1",
  );
}
