// Carregado com --import depois do tsx: troca módulos do Next, do Blob e do
// react-pdf por stubs — tanto em import quanto em require (o tsx compila os .ts
// do app como CommonJS), por isso registerHooks (síncrono) e não register.
import { registerHooks } from "node:module";

const STUBS = {
  "next/headers": "./stubs/next-headers.mjs",
  "next/cache": "./stubs/next-cache.mjs",
  "next/navigation": "./stubs/next-navigation.mjs",
  "@vercel/blob": "./stubs/vercel-blob.mjs",
  "@vercel/blob/client": "./stubs/vercel-blob.mjs",
  "@react-pdf/renderer": "./stubs/react-pdf.mjs",
  "server-only": "./stubs/next-cache.mjs",
};

registerHooks({
  resolve(specifier, context, next) {
    if (Object.hasOwn(STUBS, specifier)) {
      return { url: new URL(STUBS[specifier], import.meta.url).href, format: "module", shortCircuit: true };
    }
    return next(specifier, context);
  },
});
