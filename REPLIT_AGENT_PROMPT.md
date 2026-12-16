# Prompt per l'Agent di Replit

Incollare all'import del repo `promoapp360-prog/promoappcallai`. I valori dei Secrets NON stanno nel repo: si inseriscono nel pannello Secrets di Replit.

---

Importa questo progetto così com'è. NON riscrivere, rifattorizzare o "migliorare" il codice, NON cambiare stack, dipendenze, porte, struttura delle cartelle o il file `.replit`, e NON creare dati demo. Fai solo questi passi, nell'ordine:

1. Attiva il database PostgreSQL di Replit (deve esistere il Secret `DATABASE_URL`).
2. Imposta questi Secrets con i valori che ti fornisco: `SESSION_SECRET`, `ANTHROPIC_API_KEY`, `AI_MODEL`, `AI_EFFORT`, `KAPSO_API_KEY`, `KAPSO_WEBHOOK_SECRET`, `KAPSO_API_BASE_URL`, `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM`, `PUBLIC_URL`, `JOB_INTERVAL_MINUTES`, `MESSAGES_RETENTION_DAYS`. Non scrivere nessun valore nei file.
3. Esegui `npm install`.
4. Esegui `npm run db:push` (se chiede conferma, accetta: il database è nuovo).
5. Esegui `npm run seed` una sola volta.
6. Avvia con `npm run dev` e verifica che `GET /api/health` risponda `{"ok":true}` e che `/admin` mostri la pagina di accesso.
7. Pubblica come **Reserved VM** (la taglia più piccola): build `npm run build`, run `npm run start`. Non usare Autoscale: il servizio deve restare attivo per elaborare i messaggi WhatsApp.
8. Dimmi l'indirizzo pubblico del deploy. Non fare altro.

Se un passo fallisce, fermati e riportami l'errore esatto senza modificare il codice.
