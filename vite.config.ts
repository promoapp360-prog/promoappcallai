import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));

export default defineConfig({
  root: path.join(here, "client"),
  plugins: [react(), tailwindcss()],
  resolve: { alias: { "@shared": path.join(here, "shared") } },
  build: { outDir: path.join(here, "dist/public"), emptyOutDir: true },
});
