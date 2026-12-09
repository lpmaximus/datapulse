// Blob em memória: conteúdo = "conteudo:<pathname>". Registra exclusões para o teste conferir.
const deleted = (globalThis.__TEST_BLOB_DELETED__ ??= []);
const body = (p) => new TextEncoder().encode(`conteudo:${p}`);
export async function get(pathname) {
  const bytes = body(pathname);
  return {
    statusCode: 200,
    blob: { etag: `"${pathname}"`, size: bytes.length, contentType: "application/pdf", pathname },
    stream: new ReadableStream({ start(c) { c.enqueue(bytes); c.close(); } }),
  };
}
export async function head(pathname) {
  return { size: body(pathname).length, contentType: "application/pdf", pathname };
}
export async function del(pathname) {
  deleted.push(...[].concat(pathname));
}
export async function put(pathname) {
  return { pathname, url: `https://blob.test/${pathname}` };
}
export async function list() {
  return { blobs: [], hasMore: false };
}
// @vercel/blob/client: só a autorização (onBeforeGenerateToken) importa para o teste.
export async function handleUpload({ body, onBeforeGenerateToken }) {
  const p = body?.payload ?? {};
  const opts = await onBeforeGenerateToken(p.pathname, p.clientPayload ?? null, p.multipart ?? false);
  return { type: "blob.generate-client-token", clientToken: "token-de-teste", opts };
}
