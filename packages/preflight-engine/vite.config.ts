import { copyFileSync } from "node:fs";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { defineConfig } from "vite";

const require = createRequire(import.meta.url);

/**
 * Builds the browser bundle: dist/preflight-engine.js (ES module) with PDF.js
 * split into a chunk that is only fetched when a PDF is ingested, and
 * pdf.worker.min.mjs copied next to it.
 */
export default defineConfig({
  build: {
    target: "es2022",
    outDir: "dist",
    emptyOutDir: true,
    sourcemap: true,
    lib: { entry: resolve(import.meta.dirname, "src/index.ts"), formats: ["es"], fileName: () => "preflight-engine.js" },
    rollupOptions: { output: { chunkFileNames: "preflight-[name].js" } },
  },
  plugins: [
    {
      name: "copy-pdf-worker",
      closeBundle() {
        copyFileSync(require.resolve("pdfjs-dist/legacy/build/pdf.worker.min.mjs"), resolve(import.meta.dirname, "dist/pdf.worker.min.mjs"));
      },
    },
  ],
});
