import { test } from "node:test";
import assert from "node:assert/strict";
import {
  resolveWorkspaceRole,
  defaultWorkspaceId,
  linkedWorkspaceIds,
  loginDestination,
  safeNext,
} from "../lib/workspaces.ts";

const base = {
  homeOrganizationId: "mrs",
  homeRole: "MANAGER",
  isPlatformAdmin: false,
  memberships: [],
};

test("origem: papel do próprio usuário; sem acesso a outras organizações", () => {
  assert.equal(resolveWorkspaceRole(base, "mrs"), "MANAGER");
  assert.equal(resolveWorkspaceRole(base, "idg"), null);
});

test("membership dá o papel daquele workspace", () => {
  const a = { ...base, memberships: [{ organizationId: "idg", role: "EXECUTIVE" }] };
  assert.equal(resolveWorkspaceRole(a, "idg"), "EXECUTIVE");
  assert.equal(resolveWorkspaceRole(a, "mrs"), "MANAGER");
});

test("administrador da plataforma não entra em workspace nenhum", () => {
  const a = { homeOrganizationId: null, homeRole: "SPECIALIST", isPlatformAdmin: true, memberships: [] };
  assert.equal(resolveWorkspaceRole(a, "mrs"), null);
  assert.deepEqual(linkedWorkspaceIds(a), []);
  assert.equal(defaultWorkspaceId(a), null);
  // Mesmo se um vínculo aparecesse por engano, continua sem acesso.
  const b = { ...a, homeOrganizationId: "mrs", memberships: [{ organizationId: "idg", role: "ADMIN" }] };
  assert.equal(resolveWorkspaceRole(b, "mrs"), null);
  assert.equal(resolveWorkspaceRole(b, "idg"), null);
});

test("usuário sem organização de origem só acessa onde é membro", () => {
  const a = { ...base, homeOrganizationId: null, memberships: [{ organizationId: "idg", role: "ADMIN" }] };
  assert.equal(resolveWorkspaceRole(a, "idg"), "ADMIN");
  assert.equal(resolveWorkspaceRole(a, "mrs"), null);
  assert.deepEqual(linkedWorkspaceIds(a), ["idg"]);
  assert.equal(defaultWorkspaceId(a), "idg");
});

test("default: um único acesso segue direto; vários ou nenhum passam pela tela", () => {
  assert.equal(defaultWorkspaceId(base), "mrs");
  assert.equal(
    defaultWorkspaceId({ ...base, memberships: [{ organizationId: "idg", role: "ADMIN" }] }),
    null,
  );
  assert.equal(defaultWorkspaceId({ ...base, homeOrganizationId: null }), null);
});

test("destino do login", () => {
  assert.deepEqual(
    loginDestination({ isPlatformAdmin: true, canCreateWorkspace: false, accessibleIds: [] }),
    { kind: "admin" },
  );
  assert.deepEqual(
    loginDestination({ isPlatformAdmin: false, canCreateWorkspace: true, accessibleIds: ["mrs"] }),
    { kind: "direct", organizationId: "mrs" },
  );
  assert.deepEqual(
    loginDestination({ isPlatformAdmin: false, canCreateWorkspace: false, accessibleIds: ["a", "b"] }),
    { kind: "choose" },
  );
  assert.deepEqual(
    loginDestination({ isPlatformAdmin: false, canCreateWorkspace: true, accessibleIds: [] }),
    { kind: "choose" },
  );
  assert.deepEqual(
    loginDestination({ isPlatformAdmin: false, canCreateWorkspace: false, accessibleIds: [] }),
    { kind: "denied" },
  );
});

test("safeNext bloqueia destinos externos", () => {
  assert.equal(safeNext("/projects"), "/projects");
  assert.equal(safeNext("//evil.com"), "/");
  assert.equal(safeNext("https://evil.com"), "/");
  assert.equal(safeNext(null), "/");
});
