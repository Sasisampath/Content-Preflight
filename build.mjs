import { build } from "esbuild";
import { cp, mkdir, rm, access } from "node:fs/promises";
import { resolve } from "node:path";
const engineDir = resolve("packages/preflight-engine");
const present = await access(engineDir).then(
  () => true,
  () => false,
);
if ((process.env.REQUIRE_ENGINE === "1" || process.env.VERCEL_ENV === "production") && !present)
  throw Error("Missing packages/preflight-engine");
await rm("public-build", { recursive: true, force: true });
await cp("dist", "public-build", { recursive: true });
await mkdir("public-build/vendor", { recursive: true });
for (const name of [
  "build/pdf.mjs",
  "build/pdf.worker.mjs",
  "standard_fonts",
  "cmaps",
  "wasm",
  "LICENSE",
]) {
  await cp("node_modules/pdfjs-dist/" + name, "public-build/vendor/" + name, {
    recursive: true,
  });
}
await build({
  entryPoints: ["frontend/workspace.js"],
  bundle: true,
  format: "esm",
  outfile: "public-build/js/workspace.js",
  target: "es2022",
  plugins: [
    {
      name: "engine",
      setup(b) {
        b.onResolve({ filter: /^preflight-engine$/ }, () =>
          present
            ? b.resolve(engineDir, {
                resolveDir: process.cwd(),
                kind: "import-statement",
              })
            : { path: "missing", namespace: "engine" },
        );
        b.onLoad({ filter: /.*/, namespace: "engine" }, () => ({
          contents:
            "throw new Error('The document intelligence engine is awaiting integration. Your files have stayed in this browser.');",
        }));
      },
    },
  ],
});
