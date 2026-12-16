import ExcelJS from "exceljs";
import { requireRole } from "@/lib/authz";
import { prisma } from "@/lib/prisma";
import { SHEET_FORMATS } from "@/lib/documents";

export const dynamic = "force-dynamic";

/** Modelo da lista de documentos padronizada, com disciplinas da organização. */
export async function GET() {
  const user = await requireRole(["ADMIN", "MANAGER"]);
  const disciplines = await prisma.discipline.findMany({
    where: { organizationId: user.organizationId, isActive: true },
    orderBy: { tag: "asc" },
    select: { tag: true, name: true },
  });

  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("Lista de documentos");
  ws.columns = [
    { header: "Nº do cliente", width: 30 },
    { header: "Nº da projetista", width: 26 },
    { header: "Descrição", width: 55 },
    { header: "Disciplina", width: 14 },
    { header: "Tipo", width: 20 },
    { header: "Formato", width: 10 },
    { header: "Folhas", width: 9 },
    { header: "Rev.", width: 8 },
    { header: "Prazo", width: 13 },
    { header: "Observações", width: 35 },
  ];
  const head = ws.getRow(1);
  head.font = { bold: true, color: { argb: "FFFFFFFF" } };
  head.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF2F5BEA" } };
  ws.views = [{ state: "frozen", ySplit: 1 }];
  ws.addRow(["CLI-EXEMPLO-001", "PRJ-EXEMPLO-001", "Planta de formas — pavimento térreo", disciplines[0]?.tag ?? "CIV", "Projeto executivo", "A1", 1, "A", null, null]);

  const rows = 500;
  for (let r = 2; r <= rows; r++) {
    ws.getCell(r, 6).dataValidation = {
      type: "list",
      allowBlank: true,
      formulae: [`"${SHEET_FORMATS.join(",")}"`],
    };
    ws.getCell(r, 9).numFmt = "dd/mm/yyyy";
  }
  if (disciplines.length > 0) {
    const ref = wb.addWorksheet("Disciplinas");
    ref.addRow(["Sigla", "Nome"]).font = { bold: true };
    for (const d of disciplines) ref.addRow([d.tag, d.name]);
    ref.columns = [{ width: 12 }, { width: 40 }];
    for (let r = 2; r <= rows; r++) {
      ws.getCell(r, 4).dataValidation = {
        type: "list",
        allowBlank: true,
        formulae: [`Disciplinas!$A$2:$A$${disciplines.length + 1}`],
      };
    }
  }

  const buf = await wb.xlsx.writeBuffer();
  return new Response(buf as ArrayBuffer, {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": 'attachment; filename="modelo-lista-de-documentos.xlsx"',
    },
  });
}
