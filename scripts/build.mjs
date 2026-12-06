import { build } from "vite";
import { cpSync, mkdirSync, rmSync, existsSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const rootDir = resolve(__dirname, "..");
const distDir = resolve(rootDir, "dist");

rmSync(distDir, { recursive: true, force: true });
mkdirSync(distDir, { recursive: true });

// 1. Popup (HTML + CSS + JS)
await build({
  root: resolve(rootDir, "src/popup"),
  base: "./",
  logLevel: "warn",
  build: {
    outDir: resolve(distDir, "popup"),
    emptyOutDir: true,
    sourcemap: false,
    rollupOptions: {
      input: resolve(rootDir, "src/popup/index.html"),
    },
  },
});

// 2. Self-contained IIFE bundles required by Chrome MV3 content scripts & service worker
const scriptEntries = [
  {
    name: "XSignalInterceptor",
    entry: resolve(rootDir, "src/content/interceptor.ts"),
    fileName: "interceptor.js",
  },
  {
    name: "XSignalContent",
    entry: resolve(rootDir, "src/content/index.ts"),
    fileName: "content.js",
  },
  {
    name: "XSignalServiceWorker",
    entry: resolve(rootDir, "src/background/service-worker.ts"),
    fileName: "service-worker.js",
  },
];

for (const item of scriptEntries) {
  await build({
    root: rootDir,
    configFile: false,
    logLevel: "warn",
    build: {
      outDir: distDir,
      emptyOutDir: false,
      sourcemap: false,
      lib: {
        entry: item.entry,
        name: item.name,
        formats: ["iife"],
        fileName: () => item.fileName,
      },
      rollupOptions: {
        output: {
          extend: true,
        },
      },
    },
  });
}

// 3. Copy static extension assets (manifest, content CSS, icons)
cpSync(resolve(rootDir, "public/manifest.json"), resolve(distDir, "manifest.json"));
cpSync(resolve(rootDir, "src/content/styles.css"), resolve(distDir, "content.css"));

const iconsSrc = resolve(rootDir, "public/icons");
if (existsSync(iconsSrc)) {
  cpSync(iconsSrc, resolve(distDir, "icons"), { recursive: true });
}

console.log("[x-signal-filter] Extension built cleanly into dist/");
