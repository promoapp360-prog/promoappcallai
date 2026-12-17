// Lettura centralizzata delle variabili d'ambiente. Nessun segreto nel codice.

function num(name: string, def: number, min = 1): number {
  const raw = process.env[name];
  const n = raw ? Number(raw) : def;
  return Number.isFinite(n) && n >= min ? n : def;
}

export const config = {
  isProd: process.env.NODE_ENV === "production",
  port: num("PORT", 5000),
  databaseUrl: process.env.DATABASE_URL ?? "",
  sessionSecret: process.env.SESSION_SECRET ?? "",
  claudeModel: process.env.AI_MODEL || "claude-opus-5-5",
  claudeEffort: (["low", "medium", "high"].includes(process.env.AI_EFFORT ?? "")
    ? process.env.AI_EFFORT
    : "low") as "low" | "medium" | "high",
  kapsoApiKey: process.env.KAPSO_API_KEY ?? "",
  kapsoWebhookSecret: process.env.KAPSO_WEBHOOK_SECRET ?? "",
  kapsoBaseUrl: (process.env.KAPSO_API_BASE_URL || "https://api.kapso.ai").replace(/\/+$/, ""),
  smtp: {
    host: process.env.SMTP_HOST ?? "",
    port: num("SMTP_PORT", 465),
    user: process.env.SMTP_USER ?? "",
    pass: process.env.SMTP_PASS ?? "",
    from: process.env.SMTP_FROM || "PromoApp <promoapp360@gmail.com>",
  },
  publicUrl: (process.env.PUBLIC_URL ?? "").replace(/\/+$/, ""),
  jobIntervalMinutes: num("JOB_INTERVAL_MINUTES", 60),
  retentionDays: num("MESSAGES_RETENTION_DAYS", 90),
  // Dopo che una persona scrive dall'app WhatsApp Business, l'assistente tace su quella chat per queste ore.
  humanPauseHours: num("HUMAN_PAUSE_HOURS", 12),
};

/** Controlla le variabili indispensabili all'avvio: meglio fermarsi subito che fallire più tardi. */
export function assertConfig(): void {
  const missing: string[] = [];
  if (!config.databaseUrl) missing.push("DATABASE_URL");
  if (config.sessionSecret.length < 32) missing.push("SESSION_SECRET (almeno 32 caratteri)");
  if (missing.length) {
    throw new Error(`Variabili d'ambiente mancanti: ${missing.join(", ")}`);
  }
  const optional: Array<[string, string]> = [
    ["ANTHROPIC_API_KEY", process.env.ANTHROPIC_API_KEY ?? ""],
    ["KAPSO_API_KEY", config.kapsoApiKey],
    ["KAPSO_WEBHOOK_SECRET", config.kapsoWebhookSecret],
    ["SMTP_PASS", config.smtp.pass],
  ];
  for (const [name, value] of optional) {
    if (!value) console.warn(`[config] ${name} non impostata: la funzione collegata resta disattivata.`);
  }
}
