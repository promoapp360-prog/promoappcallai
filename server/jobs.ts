import { lt, sql } from "drizzle-orm";
import { db } from "./db.js";
import { messages } from "../shared/schema.js";
import { config } from "./config.js";
import { processHandoffs } from "./learning.js";

/** Pulizia del registro: cancella i messaggi più vecchi del periodo di conservazione. */
export async function runMaintenance(): Promise<void> {
  const cutoff = new Date(Date.now() - config.retentionDays * 24 * 60 * 60 * 1000);
  const deleted = await db.delete(messages).where(lt(messages.createdAt, cutoff)).returning({ id: messages.id });
  // Sessioni del pannello scadute
  await db.execute(sql`delete from admin_sessions where expire < now()`).catch(() => undefined);
  if (deleted.length) console.log(`[jobs] cancellati ${deleted.length} messaggi oltre ${config.retentionDays} giorni`);
}

/** Un solo timer, ogni JOB_INTERVAL_MINUTES (predefinito 60). Non tiene vivo il processo da solo. */
export function startJobs(): void {
  const ms = config.jobIntervalMinutes * 60 * 1000;
  const timer = setInterval(() => {
    runMaintenance().catch((e) => console.error("[jobs] errore:", String(e).slice(0, 200)));
    processHandoffs().catch((e) => console.error("[imparare] errore:", String(e).slice(0, 200)));
  }, ms);
  timer.unref();
}
