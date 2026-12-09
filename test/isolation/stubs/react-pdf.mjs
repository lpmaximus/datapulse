// @react-pdf/renderer fora do bundle do Next não carrega no Node puro. Para o
// isolamento importa QUAIS dados a rota carrega, não o desenho do PDF.
const el = (name) => {
  const C = (props) => props?.children ?? null;
  Object.defineProperty(C, "name", { value: name });
  return C;
};
export const Document = el("Document"), Page = el("Page"), View = el("View"), Text = el("Text");
export const Svg = el("Svg"), Path = el("Path"), Rect = el("Rect"), Line = el("Line"), Circle = el("Circle");
export const Image = el("Image"), Link = el("Link");
export const StyleSheet = { create: (s) => s };
export const Font = { register() {}, registerHyphenationCallback() {} };
export async function renderToBuffer() {
  return Buffer.from("%PDF-stub");
}
