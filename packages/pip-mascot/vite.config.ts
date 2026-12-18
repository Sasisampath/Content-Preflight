import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// Playground app. `npm run dev` serves it on http://localhost:5183.
export default defineConfig({
  plugins: [react()],
  server: { port: 5183, strictPort: true },
  preview: { port: 5183, strictPort: true },
});
