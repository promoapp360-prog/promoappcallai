/** Margine per non scambiare le risposte dell'assistente per risposte di una persona (orologi e ritardi). */
const TOLLERANZA_MS = 2 * 60_000;

/**
 * Una persona dell'attività sta seguendo la chat? Se sì, l'assistente non risponde.
 * - lastHumanAt: ultimo messaggio scritto a mano dall'app WhatsApp Business, registrato da noi.
 * - kapsoLastOutboundAt: ultimo messaggio in uscita secondo Kapso (copre anche i messaggi
 *   scritti dall'app che non ci sono arrivati come evento).
 * - lastBotOutAt: ultimo messaggio inviato dal servizio (assistente o risposta dal pannello).
 */
export function isHumanActive(p: {
  now: Date;
  pauseMs: number;
  lastHumanAt: Date | null;
  kapsoLastOutboundAt: Date | null;
  lastBotOutAt: Date | null;
}): boolean {
  const recente = (d: Date | null) => !!d && p.now.getTime() - d.getTime() < p.pauseMs;
  if (recente(p.lastHumanAt)) return true;
  if (!recente(p.kapsoLastOutboundAt)) return false;
  // Kapso ha visto un messaggio in uscita recente che non è nostro: l'ha scritto una persona.
  return !p.lastBotOutAt || p.kapsoLastOutboundAt!.getTime() > p.lastBotOutAt.getTime() + TOLLERANZA_MS;
}
