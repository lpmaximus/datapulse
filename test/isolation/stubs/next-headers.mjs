// Substitui next/headers fora do servidor do Next: o teste define o cookie da sessão.
function jar() {
  const store = (globalThis.__TEST_COOKIES__ ??= new Map());
  return {
    get: (name) => (store.has(name) ? { name, value: store.get(name) } : undefined),
    getAll: () => [...store].map(([name, value]) => ({ name, value })),
    has: (name) => store.has(name),
    set: (name, value) => {
      if (typeof name === "object") store.set(name.name, name.value);
      else store.set(name, value);
    },
    delete: (name) => store.delete(typeof name === "object" ? name.name : name),
  };
}
export async function cookies() {
  return jar();
}
export async function headers() {
  return new Headers(globalThis.__TEST_HEADERS__ ?? { "user-agent": "isolation-test", "x-forwarded-for": "10.0.0.1" });
}
export async function draftMode() {
  return { isEnabled: false, enable() {}, disable() {} };
}
