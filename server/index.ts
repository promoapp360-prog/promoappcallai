import express from "express";
import session from "express-session";
import connectPg from "connect-pg-simple";
import path from "node:path";
import fs from "node:fs";
import { fileURLToPath } from "node:url";
import { z } from "zod";
import { assertConfig, config } from "./config.js";
import { pool } from "./db.js";
import { webhookRouter } from "./routes/webhook.js";
import { adminRouter } from "./routes/admin.js";
import { startJobs } from "./jobs.js";
import { resumePendingReplies } from "./conversation.js";

process.env.TZ ??= "Europe/Rome";
z.config(z.locales.it()); // messaggi di validazione in italiano
assertConfig();

const app = express();
app.set("trust proxy", 1);
app.disable("x-powered-by");

app.get("/api/health", (_req, res) => {
  res.json({ ok: true });
});

// Il webhook legge il corpo grezzo: va registrato prima di qualsiasi parser JSON.
app.use(webhookRouter);

const PgStore = connectPg(session);
app.use(
  "/api",
  session({
    store: new PgStore({ pool, tableName: "admin_sessions", createTableIfMissing: true, pruneSessionInterval: false }),
    name: "pa_admin",
    secret: config.sessionSecret,
    resave: false,
    saveUninitialized: false,
    cookie: { httpOnly: true, sameSite: "lax", secure: config.isProd, maxAge: 7 * 24 * 60 * 60 * 1000 },
  }),
  adminRouter,
);

const here = path.dirname(fileURLToPath(import.meta.url));

async function start() {
  if (config.isProd) {
    const publicDir = path.join(here, "public");
    app.use(express.static(publicDir, { index: false, maxAge: "1h" }));
    app.get(/^\/(?!api\/|webhook\/).*/, (_req, res) => res.sendFile(path.join(publicDir, "index.html")));
  } else {
    const { createServer } = await import("vite");
    const vite = await createServer({
      configFile: path.join(here, "..", "vite.config.ts"),
      // allowedHosts: l'anteprima di Replit usa un dominio casuale (*.replit.dev). Solo in sviluppo.
      server: { middlewareMode: true, allowedHosts: true },
      appType: "custom",
    });
    app.use(vite.middlewares);
    app.get(/^\/(?!api\/|webhook\/).*/, async (req, res, next) => {
      try {
        const file = path.join(here, "..", "client", "index.html");
        const html = await vite.transformIndexHtml(req.originalUrl, fs.readFileSync(file, "utf8"));
        res.status(200).set({ "Content-Type": "text/html" }).end(html);
      } catch (e) {
        next(e);
      }
    });
  }

  // Colonne aggiunte dopo il primo rilascio: idempotente, vale anche per il database di produzione.
  await pool.query("ALTER TABLE tenants ADD COLUMN IF NOT EXISTS kapso_webhook_secret text");
  await pool.query("ALTER TABLE handoffs ADD COLUMN IF NOT EXISTS analizzato_at timestamptz");
  await pool.query(`CREATE TABLE IF NOT EXISTS proposte (
    id serial PRIMARY KEY,
    tenant_id integer NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    handoff_id integer REFERENCES handoffs(id) ON DELETE SET NULL,
    domanda text NOT NULL,
    risposta text NOT NULL,
    nota text NOT NULL DEFAULT '',
    esempio text NOT NULL DEFAULT '',
    stato text NOT NULL DEFAULT 'proposta',
    created_at timestamptz NOT NULL DEFAULT now()
  )`);

  startJobs();
  app.listen(config.port, "0.0.0.0", () => {
    console.log(`PromoApp AI Call in ascolto sulla porta ${config.port}`);
    resumePendingReplies().catch((e) => console.error("[ripresa] errore:", String(e).slice(0, 300)));
  });
}

start().catch((e) => {
  console.error(e);
  process.exit(1);
});
