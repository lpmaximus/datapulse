import { NextResponse, type NextRequest } from "next/server";
import { getCurrentUser } from "@/lib/session";
import { buildMemberReport, type FlowFilter } from "@/lib/member-report";
import { loadMemberReportRevisions } from "@/lib/server/member-report-service";
import { pdfResponse } from "@/lib/server/pdf-response";
import { MemberReportPdf } from "@/components/pdf/member-report";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 60;

/**
 * PDF de demandas por membro da equipe.
 * Query: `flow=open|closed|all` (padrão all), `member=<userId>` (só ADMIN e
 * MANAGER; os demais papéis recebem sempre as próprias demandas).
 */
export async function GET(request: NextRequest) {
  const user = await getCurrentUser();
  if (!user || user.mustChangePassword) {
    return new NextResponse("Não autenticado", { status: 401 });
  }

  const params = request.nextUrl.searchParams;
  const flowParam = params.get("flow");
  const flow: FlowFilter = flowParam === "open" || flowParam === "closed" ? flowParam : "all";
  const memberId = params.get("member") || undefined;

  const revisions = await loadMemberReportRevisions(user, { memberId });
  const report = buildMemberReport(revisions, new Date(), flow);

  return pdfResponse(
    <MemberReportPdf report={report} />,
    "demandas-por-membro",
    params.get("download") === "1",
  );
}
