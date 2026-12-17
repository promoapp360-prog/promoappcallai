import {
  pgTable,
  serial,
  integer,
  text,
  boolean,
  timestamp,
  jsonb,
  uniqueIndex,
  index,
} from "drizzle-orm/pg-core";
import { z } from "zod";

// ---------- Scheda attività (configurabile dal pannello) ----------

export const servizioSchema = z.object({
  nome: z.string().trim().min(1),
  prezzo: z.string().trim().default(""), // testo libero: "25 €", "da 40 €", "su preventivo"
  durata: z.string().trim().default(""),
  note: z.string().trim().default(""),
});

export const faqSchema = z.object({
  domanda: z.string().trim().min(1),
  risposta: z.string().trim().min(1),
});

export const schedaSchema = z.object({
  descrizione: z.string().default(""),
  servizi: z.array(servizioSchema).default([]),
  orari: z.string().default(""),
  indirizzo: z.string().default(""),
  tono: z.string().default("cordiale, diretto, dai del tu solo se il cliente lo fa per primo"),
  faq: z.array(faqSchema).default([]),
  regole: z.array(z.string().trim().min(1)).default([]),
  contattoUmano: z.string().default(""), // mostrato al cliente quando passa a una persona
  allergeni: z.string().default(""), // solo ristoranti: informazioni fornite dal titolare
  firma: z.string().default("PromoApp"),
  // "subito": numero usato solo dall'assistente. "dopo_staff": numero usato anche dallo staff con l'app
  // WhatsApp Business: l'assistente aspetta attesaSecondi e non interviene se lo staff ha risposto
  // o se sta seguendo quella chat (ha scritto negli ultimi 30 minuti).
  modalitaRisposta: z.enum(["subito", "dopo_staff"]).default("subito"),
  attesaSecondi: z.coerce.number().int().min(0).max(600).default(10),
});
export type Scheda = z.infer<typeof schedaSchema>;

export const CATEGORIE_BASE = ["salone", "ristorante", "negozio", "studio", "generico"] as const;

// ---------- Tabelle ----------

export const settings = pgTable("settings", {
  key: text("key").primaryKey(),
  value: jsonb("value").notNull(),
});

export const categoryTemplates = pgTable("category_templates", {
  key: text("key").primaryKey(),
  nome: text("nome").notNull(),
  schedaBase: jsonb("scheda_base").$type<Scheda>().notNull(),
  istruzioni: text("istruzioni").notNull().default(""),
});

export const tenants = pgTable("tenants", {
  id: serial("id").primaryKey(),
  slug: text("slug").notNull().unique(),
  nome: text("nome").notNull(),
  categoria: text("categoria").notNull().default("generico"),
  attivo: boolean("attivo").notNull().default(true),
  kapsoPhoneNumberId: text("kapso_phone_number_id").unique(),
  // Secret del webhook Kapso di questo numero (ogni webhook ha il suo). Mai restituito dal pannello.
  kapsoWebhookSecret: text("kapso_webhook_secret"),
  notifyEmail: text("notify_email").notNull().default(""),
  bookingAdapter: text("booking_adapter"), // fase 2
  scheda: jsonb("scheda").$type<Scheda>().notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const contacts = pgTable(
  "contacts",
  {
    id: serial("id").primaryKey(),
    tenantId: integer("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    waPhone: text("wa_phone").notNull(),
    nome: text("nome").notNull().default(""),
    lastInboundAt: timestamp("last_inbound_at", { withTimezone: true }),
    botPaused: boolean("bot_paused").notNull().default(false),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("contacts_tenant_phone").on(t.tenantId, t.waPhone)],
);

export const messages = pgTable(
  "messages",
  {
    id: serial("id").primaryKey(),
    tenantId: integer("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    contactId: integer("contact_id")
      .notNull()
      .references(() => contacts.id, { onDelete: "cascade" }),
    direction: text("direction", { enum: ["in", "out"] }).notNull(),
    body: text("body").notNull(),
    kapsoMessageId: text("kapso_message_id").unique(),
    meta: jsonb("meta").$type<Record<string, unknown>>().notNull().default({}),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("messages_contact_created").on(t.contactId, t.createdAt)],
);

export const leads = pgTable("leads", {
  id: serial("id").primaryKey(),
  tenantId: integer("tenant_id")
    .notNull()
    .references(() => tenants.id, { onDelete: "cascade" }),
  contactId: integer("contact_id").references(() => contacts.id, { onDelete: "set null" }),
  nome: text("nome").notNull().default(""),
  attivita: text("attivita").notNull().default(""),
  telefono: text("telefono").notNull().default(""),
  note: text("note").notNull().default(""),
  stato: text("stato", { enum: ["nuovo", "contattato", "chiuso"] }).notNull().default("nuovo"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const handoffs = pgTable("handoffs", {
  id: serial("id").primaryKey(),
  tenantId: integer("tenant_id")
    .notNull()
    .references(() => tenants.id, { onDelete: "cascade" }),
  contactId: integer("contact_id")
    .notNull()
    .references(() => contacts.id, { onDelete: "cascade" }),
  motivo: text("motivo").notNull().default(""),
  stato: text("stato", { enum: ["aperto", "chiuso"] }).notNull().default("aperto"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  closedAt: timestamp("closed_at", { withTimezone: true }),
  // Quando il sistema ha già letto le risposte dello staff a questo passaggio per proporre nuove risposte.
  analizzatoAt: timestamp("analizzato_at", { withTimezone: true }),
});

/**
 * Risposte imparate dallo staff: l'assistente le propone, il titolare le approva (diventano domande
 * frequenti della scheda), le modifica o le scarta. Nulla entra nella scheda senza approvazione.
 */
export const proposte = pgTable("proposte", {
  id: serial("id").primaryKey(),
  tenantId: integer("tenant_id")
    .notNull()
    .references(() => tenants.id, { onDelete: "cascade" }),
  handoffId: integer("handoff_id").references(() => handoffs.id, { onDelete: "set null" }),
  domanda: text("domanda").notNull(),
  risposta: text("risposta").notNull(),
  nota: text("nota").notNull().default(""), // avviso: sembra un caso particolare, prezzo da verificare…
  esempio: text("esempio").notNull().default(""), // la domanda del cliente, così come l'ha scritta
  stato: text("stato", { enum: ["proposta", "approvata", "scartata"] }).notNull().default("proposta"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export type Tenant = typeof tenants.$inferSelect;
export type Contact = typeof contacts.$inferSelect;
export type Message = typeof messages.$inferSelect;
export type Lead = typeof leads.$inferSelect;
export type Handoff = typeof handoffs.$inferSelect;
export type Proposta = typeof proposte.$inferSelect;
export type CategoryTemplate = typeof categoryTemplates.$inferSelect;

// ---------- Validazione input pannello ----------

export const tenantInputSchema = z.object({
  nome: z.string().trim().min(1),
  slug: z
    .string()
    .trim()
    .min(1)
    .regex(/^[a-z0-9-]+$/, "Solo lettere minuscole, numeri e trattini"),
  categoria: z.string().trim().min(1),
  attivo: z.boolean().default(true),
  kapsoPhoneNumberId: z
    .string()
    .trim()
    .transform((v) => (v === "" ? null : v))
    .nullable()
    .default(null),
  notifyEmail: z.union([z.literal(""), z.string().trim().email()]).default(""),
  // Vuoto = lascia quello già salvato.
  kapsoWebhookSecret: z.string().trim().max(200).optional().default(""),
  scheda: schedaSchema,
});
export type TenantInput = z.infer<typeof tenantInputSchema>;

export const categoryInputSchema = z.object({
  key: z
    .string()
    .trim()
    .min(1)
    .regex(/^[a-z0-9-]+$/, "Solo lettere minuscole, numeri e trattini"),
  nome: z.string().trim().min(1),
  istruzioni: z.string().default(""),
  schedaBase: schedaSchema,
});

export const PASSWORD_MIN = 5;
