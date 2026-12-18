import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// Standalone ES module for non-React hosts: `npm run build:lib` → dist-lib/pip-mascot.js
// React, Three.js and GSAP are bundled in so the host page needs nothing else.
export default defineConfig({
  plugins: [react()],
  define: { "process.env.NODE_ENV": JSON.stringify("production") },
  build: {
    outDir: "dist-lib",
    lib: {
      entry: "src/mascot/embed.tsx",
      formats: ["es"],
      fileName: "pip-mascot",
    },
  },
});
