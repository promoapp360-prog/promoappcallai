# Guida: attivare l'assistente WhatsApp per una nuova attività

Documento interno. Va seguito nell'ordine, un passo alla volta. Ogni passo dice **dove** si fa e **cosa** si deve vedere alla fine.

Servizio pubblicato: `https://promo-app-ai-call.replit.app` (pannello: `/admin`).

---

## Prima di iniziare

| Cosa serve | Note |
|---|---|
| Dati verificati dell'attività | Servizi e prezzi, orari, indirizzo, domande frequenti, allergeni (solo ristoranti, solo se verificati dal titolare). L'assistente usa **solo** questi: ciò che manca lo passa a una persona. |
| Un numero WhatsApp | Meglio un numero **italiano dedicato** (SIM nuova). Si può usare il numero che l'attività già usa con l'app WhatsApp Business, ma va scelta la modalità "Prima lo staff" (passo 6). **Non usare il numero americano** offerto da Kapso. |
| Posto libero su Kapso | Il piano gratuito permette **un solo numero vero**. Dal secondo numero serve il piano a pagamento. |
| Email per gli avvisi | Dove arrivano i contatti raccolti e le richieste passate a una persona. |

---

## 1. Crea il cliente nel pannello

**Pannello → Clienti → Nuovo cliente**
- Nome, categoria (es. Ristorante): la scheda si precompila con il modello della categoria.
- Compila la **scheda** con i dati verificati: descrizione, servizi e prezzi, orari, indirizzo, tono, domande frequenti, regole, allergeni.
- **Contatto di una persona**: il nome e il modo in cui il cliente verrà ricontattato. È l'unico nome di persona che l'assistente può usare.
- **Email per gli avvisi al titolare**.
- Lascia **"Assistente attivo" spento** per ora. **Salva.**

## 2. Collega il numero su Kapso

**Kapso → Phone numbers → Set up number**
- SIM nuova: segui la procedura con il numero italiano.
- Numero già usato con l'app WhatsApp Business: scegli l'opzione per l'app WhatsApp Business (coesistenza). Lo staff continua a usare l'app normalmente.
- Alla domanda su come pagare le tariffe di Meta decide il titolare: le risposte ai clienti entro 24 ore dal loro messaggio sono gratuite.

Alla fine il numero compare in **Phone numbers** come **Connected**.

## 3. Copia il Phone number ID

**Kapso → Phone numbers → apri il numero** → copia il **Phone number ID** con l'icona di copia (è un numero lungo, es. `1109…`).

**Pannello → scheda del cliente → "ID numero WhatsApp (phone_number_id)"** → incolla → **Salva**.

## 4. Crea il webhook sul numero

**Kapso → Phone numbers → apri il numero del cliente (non il Sandbox) → Webhooks → Add webhook**
- **Endpoint URL** (va scritto, quello in grigio è solo un esempio):
  `https://promo-app-ai-call.replit.app/webhook/kapso`
- Eventi: **Message received** e **Message sent**. Nient'altro.
- **Debounce: non spuntato.**
- **Create webhook.**

## 5. Copia il secret del webhook nella scheda

Sul webhook appena creato: **··· → Copy secret**.

**Pannello → scheda del cliente → "Secret del webhook Kapso"** → incolla → **Salva**. Sotto il campo deve comparire **"✓ Secret salvato"**.

> Il secret va **solo** nella scheda del cliente. Non va nei Secrets di Replit e non va nella chiave API: sono tre cose diverse.

## 6. Scegli quando risponde l'assistente

**Pannello → scheda → "Quando risponde l'assistente"**
- **Subito**: il numero lo usa solo l'assistente.
- **Prima lo staff, poi l'assistente**: il numero lo usa anche lo staff dall'app WhatsApp Business. L'assistente risponde dopo i **secondi di attesa** (di base 10), ma **non interviene nelle chat in cui lo staff ha scritto negli ultimi 30 minuti**: lì sta rispondendo una persona.

Quando l'assistente risponde, il cliente vede subito le spunte blu e "sta scrivendo…".

Se chi scrive è già un vostro cliente (parla di un lavoro in corso, di un problema, di accordi presi) l'assistente non risponde nel merito: dice che avvisa subito la persona indicata nella scheda, vi manda la notifica e tace su quella chat finché non rispondete, e per 3 ore dal vostro ultimo messaggio; poi riparte da solo. I passaggi in "Da gestire" si chiudono da soli quando rispondete.

Se l'assistente passa una domanda a una persona, avvisa il titolare: con "Prima lo staff" continua a rispondere alle altre domande finché non scrivete voi; con "Subito" la chat resta in pausa finché non la riattivate dal pannello (Conversazioni → "Riattiva l'assistente").

Nel pannello, **Da imparare** raccoglie le risposte che date voi alle domande passate dall'assistente: approvatele e diventano domande frequenti della scheda. **Analisi** mostra i numeri del cliente (attività, contatti, errori) e prepara un rapporto da stampare o salvare in PDF per il cliente.

## 7. Attiva e prova

**Pannello → scheda → "Assistente attivo" acceso → Salva.**

Prove, da un telefono **diverso** dal numero dell'attività:
1. Una domanda semplice (es. un prezzo che è nella scheda): deve arrivare la risposta (dopo i secondi di attesa, se "Prima lo staff").
2. Una domanda su un dato che **non** è nella scheda: l'assistente deve dire che ricontatterà una persona, e nel pannello compare la richiesta.
3. Solo con "Prima lo staff": rispondi a mano dall'app dell'attività, poi dall'altro telefono scrivi di nuovo. Per 30 minuti l'assistente **non** deve rispondere in quella chat.

Le conversazioni si vedono in **Pannello → Conversazioni**.

---

## Se non risponde: leggi i log

**Replit → progetto → Deployments → Logs**, subito dopo il messaggio di prova.

| Riga nei log | Causa | Cosa fare |
|---|---|---|
| Nessuna riga `[webhook]` | Kapso non invia | Controlla URL ed eventi del webhook (passo 4) e che sia attivo |
| `[webhook] firma non valida` | Secret sbagliato o mancante | Rifai il passo 5 |
| `nessun cliente attivo per phone_number_id …` | ID sbagliato o assistente spento | Rifai il passo 3 e controlla "Assistente attivo" |
| `l'assistente non risponde …: ha risposto lo staff` | Normale, modalità "Prima lo staff" | Nessuna |
| `[deliver] Invio non riuscito` | Chiave API Kapso non valida | Controlla `KAPSO_API_KEY` nei Secrets di Replit e ripubblica |

---

## Errori già fatti da non ripetere

- **Secret nuovo o modificato?** Quando un'istruzione dice di mettere un valore nei Secrets di Replit, deve dire se il secret **esiste già** (si modifica il valore) o va **creato** (New secret). Non incollare mai un valore al posto di un altro.
- **Chiave API ≠ secret del webhook.** La chiave API (`KAPSO_API_KEY`) serve per inviare; il secret del webhook serve per verificare i messaggi in arrivo.
- **Dopo aver cambiato i Secrets di Replit bisogna ripubblicare**: il servizio pubblicato legge i Secrets solo alla pubblicazione.
- **Numero di prova (Sandbox) e numero vero sono righe diverse** in Phone numbers: il webhook va creato su quello giusto.
- **Le prove si fanno da un altro telefono**, non dal numero dell'attività.
- **Il Phone number ID nella scheda va controllato dopo il salvataggio**: è capitato che restasse quello del numero di prova (nei log: `nessun cliente attivo per phone_number_id`).
- **Con "Prima lo staff" l'assistente tace nelle chat in cui lo staff ha scritto da meno di 30 minuti**: per le prove usa un telefono con cui non avete appena parlato. Il messaggio di benvenuto automatico dell'app WhatsApp Business non blocca l'assistente.

## Aggiornare il servizio quando cambia il codice

1. Nella Shell di Replit: `git fetch origin && git reset --hard origin/main` (il semplice "pull" non funziona per via dei salvataggi automatici di Replit).
2. Se è cambiato il database (nuove colonne o tabelle): `npm run db:push`.
3. **Ripubblica** (Deployments → Republish). Se è cambiato il database, Replit chiede di confermare la modifica sul sito: controlla che sia solo quella prevista.
4. Controlla che `https://promo-app-ai-call.replit.app/api/health` risponda `{"ok":true}`.
