export class TestRedirect extends Error {
  constructor(url) {
    super(`NEXT_REDIRECT:${url}`);
    this.url = url;
  }
}
export function redirect(url) {
  throw new TestRedirect(url);
}
export function permanentRedirect(url) {
  throw new TestRedirect(url);
}
export function notFound() {
  throw new Error("NEXT_NOT_FOUND");
}
export const RedirectType = { push: "push", replace: "replace" };
