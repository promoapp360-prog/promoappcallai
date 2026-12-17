# PromoApp AI Call

![CI](https://github.com/promoapp360-prog/promoappcallai/actions/workflows/ci.yml/badge.svg)

Assistente virtuale su WhatsApp per piccole attività italiane. Un solo servizio gestisce più clienti: ognuno ha la sua scheda (servizi, prezzi, orari, regole, tono di voce) e il suo numero WhatsApp.

**Fase 1** (prova su promoapp.it): l'assistente risponde ai clienti, raccoglie nome, attività e telefono di chi è interessato e avvisa il titolare. Quando non sa rispondere o la richiesta è delicata passa la conversazione a una persona. Non prende prenotazioni.

## Come funziona

1. Il cliente scrive su WhatsApp. Il fornitore WhatsApp chiama `POST /webhook/kapso`.
2. Il servizio verifica la firma (`X-Webhook-Signature`, HMAC-SHA256), scarta i doppioni, registra il messaggio e risponde subito 200.
3. Il cervello riceve solo la scheda del cliente e lo storico delle ultime 24 ore e sceglie un'azione: `rispondi`, `raccogli_contatto`, `passa_a_persona`, `fuori_tema`.
4. La risposta parte solo entro 24 ore dall'ultimo messaggio del cliente. Nessun messaggio promozionale.
5. Contatti raccolti e passaggi a una persona arrivano al titolare via email e restano nel pannello. Quando una persona prende la conversazione, l'assistente resta in pausa finché non viene riattivato.

Prezzi, orari, indirizzo e allergeni vengono presi solo dalla scheda: se mancano, l'assistente passa a una persona.

## Pannello admin

Indirizzo: `/admin`. Si entra con la sola password: quella iniziale è `promoapp` e si cambia da **Impostazioni** (almeno 5 caratteri).

- **Clienti**: scheda di ogni attività e numero WhatsApp collegato (`phone_number_id`).
- **Conversazioni**: registro dei messaggi con l'azione scelta dall'assistente, risposta manuale, pausa/riattivazione.
- **Da gestire**: conversazioni passate a una persona.
- **Contatti**: richieste di contatto o demo raccolte.
- **Categorie**: modelli di partenza (salone, ristorante, negozio, studio, generico). Una categoria nuova si crea qui, senza toccare il codice.

## Variabili d'ambiente (Secrets)

Vedi `.env.example`. Indispensabili: `DATABASE_URL`, `SESSION_SECRET`. Per l'assistente: `ANTHROPIC_API_KEY`, `KAPSO_API_KEY`. `KAPSO_WEBHOOK_SECRET` è facoltativo: i secret dei webhook si salvano nella scheda di ogni cliente. Per le email: `SMTP_*`. Facoltative: `AI_MODEL`, `AI_EFFORT`, `PUBLIC_URL`, `JOB_INTERVAL_MINUTES` (predefinito 60), `MESSAGES_RETENTION_DAYS` (predefinito 90).

## Comandi

```bash
npm install
npm run db:push     # crea/aggiorna le tabelle
npm run seed        # una sola volta: modelli di categoria e scheda PromoApp (idempotente)
npm run dev         # sviluppo, porta 5000
npm run build && npm run start   # produzione
npm run check && npm test        # controllo tipi e test
```

## Collegare un numero WhatsApp

Procedura completa, passo per passo: **[GUIDA_ATTIVAZIONE.md](GUIDA_ATTIVAZIONE.md)**. In breve:

1. Nel pannello del fornitore WhatsApp crea un webhook **del numero** (non di progetto) con:
   - URL: `https://<indirizzo-del-servizio>/webhook/kapso`
   - eventi: `whatsapp.message.received` e `whatsapp.message.sent`, payload versione `v2`
2. Nel pannello admin, nella scheda del cliente, inserisci il `phone_number_id` del numero e il **secret del webhook** (ogni webhook ha il suo).

## Deploy

**Reserved VM** (la più piccola basta: 0,5 GiB di RAM). Serve un processo sempre attivo, perché la risposta viene elaborata dopo aver confermato il webhook entro 10 secondi. L'unico controllo automatico (pulizia del registro e delle sessioni scadute) gira ogni `JOB_INTERVAL_MINUTES`.

Rilascio: CI verde su `main` → su Replit, Shell: `git fetch origin && git reset --hard origin/main` → `npm run db:push` se lo schema è cambiato → Republish.

## Fase 2 (preparata, non attiva)

`server/booking/` contiene l'interfaccia per i gestionali: `isSlotFree` (slot libero?) e `createBooking` (crea prenotazione), con un adattatore per gestionale scelto da `tenants.booking_adapter`.

## Struttura

```
server/       index.ts, config, db, webhook, conversazione, cervello, prompt, email, controlli automatici
server/routes webhook.ts, admin.ts
server/booking interfaccia fase 2
shared/       schema.ts (tabelle Drizzle + validazione)
client/       pannello React + Vite + Tailwind
scripts/      seed.ts
tests/        test (node:test)
```
