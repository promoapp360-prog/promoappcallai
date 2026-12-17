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
  // L'anteprima di Replit usa un dominio casuale (*.replit.dev): in sviluppo si accetta qualsiasi host.
  server: { allowedHosts: true },
  build: { outDir: path.join(here, "dist/public"), emptyOutDir: true },
});
