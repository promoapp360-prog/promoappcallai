import type { BookingAdapter } from "./types.js";

// Registro degli adattatori: in fase 2 si aggiungono qui (es. registerAdapter(new GestionaleXAdapter())).
const adapters = new Map<string, BookingAdapter>();

export function registerAdapter(adapter: BookingAdapter): void {
  adapters.set(adapter.id, adapter);
}

export function getAdapter(id: string | null | undefined): BookingAdapter | null {
  return id ? (adapters.get(id) ?? null) : null;
}

export function listAdapters(): string[] {
  return [...adapters.keys()];
}
