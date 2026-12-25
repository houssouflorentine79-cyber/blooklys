# BOOKLY CALL — Architecture VoIP Propriétaire (100 % Internet)

> **Principe fondamental** : Aucun appel GSM / PSTN, aucun VPS classique loué, aucun service payant activé sans autorisation explicite. Tout l'existant Bookly (Cloudflare Pages, Workers, Firebase Auth, Firestore, Backblaze B2, scripts publicitaires) est préservé intégralement.

---

## 1. Architecture cible conservée

```
[Client Web / PWA / Futur APK Android (/android-voip/)]
          │
          ├── HTTPS (static) ────────────► Cloudflare Pages (React 19 + Vite 8)
          │
          ├── Firebase Auth (ID Token) ──► Google / Firebase Authentication
          │
          ├── Temps réel & historique ───► Cloud Firestore (règles déployées)
          │     • /callPresence/{userId}
          │     • /callBlocks/{blockId}
          │     • /callSessions/{callId}
          │     • /deviceTokens/{tokenId} (isolé propriétaire uniquement)
          │     • /notifications/{id} & /reports/{id}
          │
          ├── Signalisation & API ───────► Cloudflare Worker (/worker/index.ts)
          │     • GET  /api/calls/status       (public, sans secret)
          │     • GET  /api/calls/ice-config   (Bearer Firebase ID Token)
          │     • POST /api/calls/session      (Bearer + rate limit 12/min + callerToken éphémère)
          │     • POST /api/calls/join         (Bearer + rate limit 24/min + calleeToken éphémère)
          │     • POST /api/calls/push-notify  (Bearer + rate limit 12/min + FCM HTTP v1)
          │     • GET  /api/calls/ws           (WebSocket vers Durable Object)
          │           │
          │           └── Durable Object : BooklyCallRoom (/worker/callDurableObject.ts)
          │                 • État de session, maxParticipants (2 actuellement, extensible)
          │                 • Relais bidirectionnel SDP (offer/answer) & ICE candidates
          │                 • Alarme serveur 45 s (appel manqué automatique)
          │
          └── Audio chiffré DTLS-SRTP ───► WebRTC (P2P direct + ICE restart)
                • File d'attente ICE distante avant setRemoteDescription
                • Reconnexion automatique ICE restart (2 tentatives, délai 12 s)
                • STUN publics gratuits (Google / Cloudflare)
                • Relais TURN externe uniquement si le NAT strict bloque le P2P
                  (IMPORTANT : Workers et Durable Objects ne remplacent PAS un serveur TURN)
```

---

## 2. Correctifs critiques appliqués

1. **`Permissions-Policy: microphone=(self)`** dans `/public/_headers`, `/server.ts` et `/worker/index.ts` (auparavant `microphone=()`, ce qui bloquait le micro).
2. **Signalisation Durable Object bidirectionnelle** : l'appelant **et** le destinataire se connectent désormais au WebSocket DO (le destinataire obtient son propre jeton via `POST /api/calls/join`, le `calleeToken` n'est plus renvoyé à l'appelant).
3. **File d'attente des candidats ICE distants** : aucun candidat arrivé avant `setRemoteDescription` n'est perdu.
4. **Reconnexion ICE restart réelle** sur coupure réseau (`disconnected` / événement navigateur `online`) avec indicateur `Reconnexion réseau…` et bouton `Réessayer`.
5. **Durée d'appel exacte par ref** : le compteur ne démarre qu'à `connectionState === 'connected'`.
6. **Boutons d'appel intégrés partout** : profils professionnels (`SalonProfilePage.tsx`), cartes de réservation Client (`ClientDashboard.tsx`), lignes de réservation Salon (`SalonDashboard.tsx`), onglet *Appels* Salon, *Bookly Voice* Client/Admin.

---

## 3. Étude Cloudflare Realtime TURN & SFU vs alternatives (RIEN de payant activé)

| Fournisseur | Usage | Palier gratuit | Coût estimé au-delà | Prêt dans Bookly ? |
|---|---|---|---|---|
| **Cloudflare Realtime TURN** *(Recommandé)* | Relais audio NAT strict (4G/5G/pare-feu) | ~1 000 Go/mois inclus (selon grille Cloudflare Realtime) | ~0,05 $/Go sortant | Oui (`CLOUDFLARE_TURN_KEY_ID` + `CLOUDFLARE_TURN_API_TOKEN`) |
| **Cloudflare Realtime SFU** *(Évolution future)* | Appels de groupe (3+ participants) | Quota mensuel gratuit | ~0,05 $/Go sortant | Schéma réservé (`group_sfu_reserved`) |
| **Coturn auto-hébergé** | Alternative TURN open source | Logiciel gratuit | Coût VPS + bande passante | Oui (`TURN_SERVER_URL` + `TURN_STATIC_SECRET`) |
| **Metered.ca / Twilio NTS** | Alternatives TURN managées | Limité (~500 Mo) | Variable (Twilio ~0,40 $/Go) | Oui via env serveur |
| **Firebase Cloud Messaging (FCM HTTP v1)** | Réveil APK Android | Gratuit | 0 € | Oui (`FCM_SERVICE_ACCOUNT_JSON`) |

---

## 4. Tableau exact des variables de configuration (zéro doublon, zéro secret frontend)

| Variable | Service | Destination exacte | Secret ou variable | Obligatoire ? | État actuel |
|---|---|---|---|---|---|
| `VITE_RECAPTCHA_SITE_KEY` | Firebase App Check | **Cloudflare Pages** (build frontend) | Variable publique | Optionnelle | À renseigner si App Check activé |
| `FIREBASE_PROJECT_ID` | Firebase Auth | **Cloudflare Workers** (`wrangler.jsonc` / env) | Variable | Oui (défaut `jittery-gauge-jdrm3`) | Configurée par défaut |
| `CALL_SIGNING_SECRET` | Bookly Call (DO WS) | **Cloudflare Workers** (`wrangler secret put`) | **Secret** | **Oui en prod DO** | Manquante |
| `CLOUDFLARE_TURN_KEY_ID` | Cloudflare Realtime TURN | **Cloudflare Workers** (env) | Variable serveur | Recommandée (4G/5G) | Manquante |
| `CLOUDFLARE_TURN_API_TOKEN` | Cloudflare Realtime TURN | **Cloudflare Workers** (`wrangler secret put`) | **Secret** | Recommandée (4G/5G) | Manquante |
| `TURN_SERVER_URL` | Coturn / TURN alternatif | **Cloudflare Workers** (env) | Variable serveur | Alternative à CF TURN | Manquante |
| `TURN_STATIC_SECRET` | Coturn REST HMAC-SHA1 | **Cloudflare Workers** (`wrangler secret put`) | **Secret** | Alternative à CF TURN | Manquante |
| `FCM_SERVICE_ACCOUNT_JSON` | FCM HTTP v1 (Android) | **Cloudflare Workers** (`wrangler secret put`) | **Secret** | **Oui pour réveil APK** | Manquante |
| `FCM_SERVER_KEY` | FCM Legacy (déprécié) | **Cloudflare Workers** | **Secret** | Non (préférer HTTP v1) | Manquante |
| `APNS_VOIP_KEY_ID` / `APNS_VOIP_TEAM_ID` | Apple PushKit (iOS futur) | **Cloudflare Workers** | **Secret** | Optionnelle (iOS uniquement) | Manquante |
| `GEMINI_API_KEY` | Bookly Voice IA (futur) | **Cloudflare Workers** / Serveur | **Secret** | Optionnelle (IA uniquement) | Configurée selon environnement |
| `B2_ENDPOINT` / `B2_REGION` / `B2_BUCKET_NAME` | Backblaze B2 (existant) | **Cloudflare Workers** (env) | Variables serveur | Oui (existant) | Inchangé |
| `B2_KEY_ID` / `B2_APPLICATION_KEY` | Backblaze B2 (existant) | **Cloudflare Workers** (`wrangler secret put`) | **Secrets** | Oui (existant) | Inchangé |
| `STRIPE_SECRET_KEY` / `STRIPE_WEBHOOK_SECRET` | Stripe Phase 2 (existant) | **Cloudflare Workers** (`wrangler secret put`) | **Secrets** | Non (Phase 2) | Inchangé |
| `google-services.json` | Firebase Android | Projet APK (`/android/app/`) | Fichier config app | **Oui pour compiler l'APK** | À ajouter lors du build Android |

---

## 5. Matrice des 13 tests obligatoires

| # | Scénario | Type | Statut réel |
|---|---|---|---|
| 1 | Appel entre deux utilisateurs connectés (session, jetons, signalisation) | Unitaires + Worker (`tests/bookly.test.ts`) + **terrain** | Contrat/sécurité **RÉUSSI** ; audio réel 2 comptes **NON réalisé** |
| 2 | Appel sur deux téléphones Android | **Terrain obligatoire** | **NON réalisé** (pas de téléphones physiques ni APK compilé) |
| 3 | Appel avec Wi-Fi | **Terrain obligatoire** | **NON réalisé** |
| 4 | Appel avec données mobiles (4G/5G) | **Terrain obligatoire** | **NON réalisé** |
| 5 | Connexion directe WebRTC (P2P) | **Terrain obligatoire** | **NON réalisé** |
| 6 | Connexion avec relais TURN | Config générée testée + **terrain** | HMAC Coturn sans fuite **RÉUSSI** ; relais réel **NON réalisé** (TURN non activé) |
| 7 | Refus d'appel | Logique intégrée + **terrain** | **NON réalisé sur audio réel** |
| 8 | Appel manqué (timeout 45 s + notification) | Alarme DO + timer client + **terrain** | **NON réalisé sur audio réel** |
| 9 | Fin d'appel & durée exacte | Unitaire (`computeCallDurationSec`) + **terrain** | Calcul exact **RÉUSSI** ; fin audio réelle **NON réalisé** |
| 10 | Perte de connexion pendant un appel (ICE restart) | Implémenté (2 essais, 12 s) + **terrain** | **NON réalisé sur coupure réelle** |
| 11 | Réception lorsque l'app est en arrière-plan | Template Kotlin prêt + **terrain** | **NON réalisé** |
| 12 | Réception lorsque l'APK est fermé (FCM + Telecom) | FCM HTTP v1 serveur + Kotlin prêt + **terrain** | Route serveur honnête **RÉUSSIE** ; test APK fermé **NON réalisé** |
| 13 | Permissions micro, auth JWT RS256, jetons éphémères, rate limit, redaction logs, 0 GSM | Automatisé (`tests/bookly.test.ts`) | **RÉUSSI** (voir total tests) |
