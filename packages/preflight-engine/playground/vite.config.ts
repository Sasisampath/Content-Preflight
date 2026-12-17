import { resolve } from "node:path";
import { defineConfig } from "vite";

// Serves the package folder so the playground can load either the source
// (default) or the built bundle in dist/ (add ?built to the URL).
export default defineConfig({
  root: resolve(import.meta.dirname, ".."),
  server: { port: 5184, strictPort: true, open: false },
});
