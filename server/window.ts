// Finestra di servizio WhatsApp: si risponde solo entro 24 ore dall'ultimo messaggio del cliente.
export const WINDOW_MS = 24 * 60 * 60 * 1000;

export function isWithinWindow(lastInboundAt: Date | null | undefined, now: Date = new Date()): boolean {
  if (!lastInboundAt) return false;
  const diff = now.getTime() - lastInboundAt.getTime();
  return diff >= 0 && diff < WINDOW_MS;
}
