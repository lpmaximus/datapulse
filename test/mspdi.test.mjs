import { test } from "node:test";
import assert from "node:assert/strict";
import { buildImportPlan, exportMspdi, isoDurationHours, parseMspdi } from "../lib/mspdi.ts";

const xml = `<?xml version="1.0"?><Project xmlns="http://schemas.microsoft.com/project"><Title>Obra X</Title><MinutesPerDay>480</MinutesPerDay>
<Calendars><Calendar><Name>Padrão</Name></Calendar></Calendars>
<Tasks>
<Task><UID>0</UID><Name>Obra X</Name><OutlineLevel>0</OutlineLevel><Summary>1</Summary></Task>
<Task><UID>1</UID><Name>Engenharia</Name><OutlineLevel>1</OutlineLevel><Summary>1</Summary><Start>2026-01-05T08:00:00</Start><Finish>2026-01-16T17:00:00</Finish></Task>
<Task><UID>2</UID><Name>Projeto básico &amp; memorial</Name><OutlineLevel>2</OutlineLevel><Summary>0</Summary><Start>2026-01-05T08:00:00</Start><Finish>2026-01-09T17:00:00</Finish><Duration>PT40H0M0S</Duration><Work>PT80H0M0S</Work><Manual>0</Manual><ConstraintType>0</ConstraintType>
<Baseline><Number>0</Number><Start>2026-01-05T08:00:00</Start><Finish>2026-01-08T17:00:00</Finish><Work>PT64H0M0S</Work></Baseline></Task>
<Task><UID>3</UID><Name>Projeto executivo</Name><OutlineLevel>2</OutlineLevel><Summary>0</Summary><Start>2026-01-12T08:00:00</Start><Finish>2026-01-16T17:00:00</Finish><Duration>PT40H0M0S</Duration><ConstraintType>7</ConstraintType>
<PredecessorLink><PredecessorUID>2</PredecessorUID><Type>1</Type><LinkLag>9600</LinkLag></PredecessorLink>
<PredecessorLink><PredecessorUID>99</PredecessorUID><Type>1</Type></PredecessorLink></Task>
<Task><UID>4</UID><Name>Entrega</Name><OutlineLevel>1</OutlineLevel><Milestone>1</Milestone><Start>2026-01-16T17:00:00</Start><Finish>2026-01-16T17:00:00</Finish><Duration>PT0H0M0S</Duration></Task>
</Tasks></Project>`;

test("duração ISO", () => {
  assert.equal(isoDurationHours("PT40H0M0S"), 40);
  assert.equal(isoDurationHours("PT7H30M0S"), 7.5);
});

test("lê EDT, duração, trabalho, predecessoras (tipo e defasagem), linha de base", () => {
  const p = parseMspdi(xml);
  assert.equal(p.name, "Obra X");
  assert.equal(p.tasks.length, 4);
  const t2 = p.tasks.find((t) => t.uid === 2);
  assert.equal(t2.name, "Projeto básico & memorial");
  assert.equal(t2.durationHours, 40);
  assert.equal(t2.workHours, 80);
  assert.equal(t2.baselineFinish, "2026-01-08");
  const t3 = p.tasks.find((t) => t.uid === 3);
  assert.deepEqual(t3.predecessors[0], { uid: 2, type: "FS", lagDays: 2 });
  assert.equal(t3.constraintIgnored, "Não terminar depois de");
});

test("plano: casa por UID e por nome único, cria o resto, lista os que saíram", () => {
  const plan = buildImportPlan(parseMspdi(xml), [
    { id: "a", externalId: "2", name: "Outro nome", start: null, finish: new Date("2026-01-08T00:00:00Z") },
    { id: "b", externalId: null, name: "projeto  EXECUTIVO", start: null, finish: null },
    { id: "c", externalId: "50", name: "Saiu do Project", start: null, finish: null },
  ]);
  const byUid = new Map(plan.items.map((i) => [i.uid, i]));
  assert.equal(byUid.get(2).matchId, "a");
  assert.equal(byUid.get(2).finishChanged, true);
  assert.equal(byUid.get(3).matchId, "b");
  assert.equal(byUid.get(3).matchedBy, "name");
  assert.equal(byUid.get(1).kind, "MILESTONE"); // resumo de 1º nível = marco agrupador
  assert.equal(byUid.get(2).parentUid, 1);
  assert.equal(byUid.get(4).kind, "MILESTONE");
  assert.equal(byUid.get(4).durationDays, 0);
  assert.equal(byUid.get(3).predecessors.length, 1); // a de UID 99 não está no arquivo
  assert.equal(plan.created, 2);
  assert.deepEqual(plan.missing, [{ id: "c", name: "Saiu do Project" }]);
  assert.ok(plan.hasBaseline);
});

test("raiz única com tudo dentro vira o nome do projeto", () => {
  const x = `<Project><Tasks><Task><UID>1</UID><Name>Raiz</Name><OutlineLevel>1</OutlineLevel><Summary>1</Summary></Task><Task><UID>2</UID><Name>A</Name><OutlineLevel>2</OutlineLevel></Task></Tasks></Project>`;
  const p = parseMspdi(x);
  assert.equal(p.tasks.length, 1);
  assert.equal(p.tasks[0].level, 1);
});

test("exporta e relê o mesmo cronograma", () => {
  const D = (s) => new Date(s + "T00:00:00Z");
  const out = exportMspdi({
    projectName: "Obra <X>",
    projectStart: D("2026-01-05"),
    holidays: ["2026-01-07"],
    tasks: [
      { uid: 1, name: "Grupo", wbs: "1", level: 1, summary: true, milestone: false, manual: false, start: D("2026-01-05"), finish: D("2026-01-12"), durationDays: 5, workHours: 80, percent: 50, constraint: "ASAP", constraintDate: null, actualStart: null, actualFinish: null, baseline: null, predecessors: [] },
      { uid: 2, name: "A & B", wbs: "1.1", level: 2, summary: false, milestone: false, manual: false, start: D("2026-01-05"), finish: D("2026-01-09"), durationDays: 4, workHours: 80, percent: 55, constraint: "SNET", constraintDate: D("2026-01-05"), actualStart: D("2026-01-05"), actualFinish: null, baseline: { start: D("2026-01-05"), finish: D("2026-01-08"), workHours: 64 }, predecessors: [] },
      { uid: 3, name: "C", wbs: "1.2", level: 2, summary: false, milestone: false, manual: true, start: D("2026-01-12"), finish: D("2026-01-12"), durationDays: 1, workHours: 8, percent: 0, constraint: "ASAP", constraintDate: null, actualStart: null, actualFinish: null, baseline: null, predecessors: [{ uid: 2, type: "SS", lagDays: 1 }] },
    ],
  });
  assert.ok(out.includes("<Title>Obra &lt;X&gt;</Title>"));
  const back = parseMspdi(out);
  assert.equal(back.tasks.length, 3);
  const c = back.tasks.find((t) => t.uid === 3);
  assert.equal(c.manual, true);
  assert.deepEqual(c.predecessors, [{ uid: 2, type: "SS", lagDays: 1 }]);
  const a = back.tasks.find((t) => t.uid === 2);
  assert.equal(a.name, "A & B");
  assert.equal(a.baselineFinish, "2026-01-08");
  assert.equal(a.constraint, "SNET");
});

test("lê o realizado do Project: % concluído e datas reais", () => {
  const x = xml.replace(
    "<ConstraintType>0</ConstraintType>",
    "<ConstraintType>0</ConstraintType><PercentComplete>100</PercentComplete><ActualStart>2026-01-05T08:00:00</ActualStart><ActualFinish>2026-01-09T17:00:00</ActualFinish>",
  );
  const p = parseMspdi(x);
  const t2 = p.tasks.find((t) => t.uid === 2);
  assert.equal(t2.percent, 100);
  assert.equal(t2.actualStart, "2026-01-05");
  assert.equal(t2.actualFinish, "2026-01-09");
  const t3 = p.tasks.find((t) => t.uid === 3);
  assert.equal(t3.percent, 0);
  assert.equal(t3.actualStart, null);
  const plan = buildImportPlan(p, []);
  const i2 = plan.items.find((i) => i.uid === 2);
  assert.equal(i2.actualFinish.toISOString().slice(0, 10), "2026-01-09");
  assert.equal(plan.items.find((i) => i.uid === 3).actualFinish, null);
});

test("ligação com resumo vira ligação com as atividades dentro dele", () => {
  const x = `<?xml version="1.0"?><Project><Tasks>
<Task><UID>0</UID><Name>P</Name><OutlineLevel>0</OutlineLevel><Summary>1</Summary></Task>
<Task><UID>10</UID><Name>Dados</Name><OutlineLevel>1</OutlineLevel><Summary>1</Summary></Task>
<Task><UID>11</UID><Name>Receber</Name><OutlineLevel>2</OutlineLevel><Duration>PT8H0M0S</Duration></Task>
<Task><UID>12</UID><Name>Analisar</Name><OutlineLevel>2</OutlineLevel><Duration>PT8H0M0S</Duration></Task>
<Task><UID>20</UID><Name>Projeto</Name><OutlineLevel>1</OutlineLevel><Summary>1</Summary><PredecessorLink><PredecessorUID>10</PredecessorUID><Type>1</Type></PredecessorLink></Task>
<Task><UID>21</UID><Name>Desenvolver</Name><OutlineLevel>2</OutlineLevel><Duration>PT8H0M0S</Duration><PredecessorLink><PredecessorUID>10</PredecessorUID><Type>1</Type></PredecessorLink></Task>
</Tasks></Project>`;
  const plan = buildImportPlan(parseMspdi(x), []);
  const by = (uid) => plan.items.find((i) => i.uid === uid);
  assert.deepEqual(by(21).predecessors.map((p) => p.uid).sort(), [11, 12]);
  assert.deepEqual(by(20).predecessors, []);
});
