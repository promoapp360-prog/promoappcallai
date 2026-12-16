// Fase 2 – collegamento ai gestionali. Solo l'interfaccia: nessuna implementazione in fase 1.

export interface SlotQuery {
  servizio: string;
  inizio: Date; // fuso orario Europe/Rome
  durataMinuti?: number;
  operatore?: string;
}

export interface SlotResult {
  libero: boolean;
  alternative?: Date[];
}

export interface BookingRequest extends SlotQuery {
  clienteNome: string;
  clienteTelefono: string;
  note?: string;
}

export interface BookingResult {
  ok: boolean;
  idPrenotazione?: string;
  errore?: string;
}

/** Un adattatore per ogni gestionale. Si sceglie con tenants.booking_adapter. */
export interface BookingAdapter {
  readonly id: string;
  isSlotFree(tenantId: number, query: SlotQuery): Promise<SlotResult>;
  createBooking(tenantId: number, request: BookingRequest): Promise<BookingResult>;
}
