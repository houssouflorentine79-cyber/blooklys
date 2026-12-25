# BOOKLY CALL — Architecture VoIP Propriétaire (100 % Internet)

> **Principe fondamental** : Aucun appel GSM / PSTN, aucun VPS classique loué, aucun service payant activé sans autorisation explicite. Tout l'existant Bookly (Cloudflare Pages, Workers, Firebase Auth, Firestore, Backblaze B2, scripts publicitaires) est préservé intégralement.

---

## 1. Architecture cible conservée

```
[Client Web / PWA / Futur APK Android]
          │
          ├── HTTPS (static) ────────────► Cloudflare Pages (React 19 + Vite 8)
          │
          ├── Firebase Auth (ID Token) ──► Google / Firebase Authentication
          │
          ├── Temps réel & historique ───► Cloud Firestore
          │     • /callPresence/{userId}
          │     • /callBlocks/{blockId}
          │     • /callSessions/{callId} (+ candidates)
          │     • /notifications/{id}
          │     • /salonReports/{id}
          │
          ├── Signalisation & API ───────► Cloudflare Worker (/worker/index.ts)
          │     • GET  /api/calls/status       (public, sans secret)
          │     • GET  /api/calls/ice-config   (Bearer Firebase ID Token)
          │     • POST /api/calls/session      (Bearer + rate limit 12/min + jetons éphémères)
          │     • GET  /api/calls/ws           (WebSocket vers Durable Object)
          │           │
          │           └── Durable Object : BooklyCallRoom (/worker/callDurableObject.ts)
          │                 • État de session, maxParticipants (2 actuellement, extensible)
          │                 • Relais SDP (offer/answer) & ICE candidates
          │                 • Alarme serveur 45 s (appel manqué automatique)
          │
          └── Audio chiffré DTLS-SRTP ───► WebRTC (P2P direct prioritaire)
                • ICE + STUN publics gratuits (Google / Cloudflare)
                • Relais TURN externe uniquement si le NAT strict bloque le P2P
                  (IMPORTANT : Workers et Durable Objects ne remplacent PAS un serveur TURN)
```

### Séparation signalisation vs média
- **Cloudflare Workers + Durable Objects** assurent **uniquement** l'authentification JWT (RS256 via Web Crypto sur les clés publiques Google), le rate limiting, la délivrance de jetons éphémères HMAC-SHA256, la signalisation WebSocket et la minuterie d'appel manqué (`setAlarm`).
- **Le flux audio** circule **directement en WebRTC chiffré (DTLS-SRTP)** entre les deux appareils dès que la traversée NAT réussit avec STUN.
- **Un serveur TURN externe** n'est sollicité qu'en secours lorsque deux appareils sont derrière des NAT symétriques ou pare-feu restrictifs (4G/5G opérateur, Wi-Fi d'entreprise).

---

## 2. Correctif critique appliqué

Les en-têtes HTTP de sécurité contenaient `Permissions-Policy: microphone=()` dans :
- `/public/_headers`
- `/server.ts`
- `/worker/index.ts`

Cette directive bloquait silencieusement `navigator.mediaDevices.getUserMedia({ audio: true })` pour tous les appels WebRTC. Elle a été remplacée par `Permissions-Policy: microphone=(self)` tout en conservant `camera=()` et `geolocation=()`.

---

## 3. Étude comparative des fournisseurs TURN (RIEN de payant activé)

| Fournisseur | Palier gratuit | Coût au-delà | Intégration déjà prête dans Bookly | Remarques |
|---|---|---|---|---|
| **Cloudflare Realtime TURN** *(Recommandé si déploiement Cloudflare)* | ~1 000 Go/mois sortant inclus (selon grille Cloudflare Calls / Realtime) | ~0,05 $/Go sortant | Oui (`CLOUDFLARE_TURN_KEY_ID` + `CLOUDFLARE_TURN_API_TOKEN`) | Même facture/console que Pages & Workers, identifiants éphémères générés côté Worker |
| **Coturn auto-hébergé** | Logiciel open source gratuit | Coût d'une VM (contraire à la préférence sans VPS) | Oui (`TURN_URL` + `TURN_STATIC_SECRET` REST HMAC-SHA1) | Maintenance sécurité/TLS/bande passante à votre charge |
| **Metered.ca** | Palier gratuit limité (~500 Mo/mois) | Plans mensuels ou à l'usage | Oui (via identifiants REST/statiques serveur) | Utile pour prototypage rapide |
| **Twilio NTS (Network Traversal)** | Crédit d'essai limité | ~0,40 $/Go | Oui (via serveur proxy) | Très fiable mais nettement plus cher que Cloudflare TURN |

> **État actuel** : **Aucun fournisseur TURN payant n'a été activé.** Sans variables TURN, Bookly Call utilise les serveurs **STUN publics gratuits** (`stun:stun.cloudflare.com:3478`, `stun:stun.l.google.com:19302`) et affiche honnêtement dans l'interface si la connexion est `Direct P2P` ou `Relais TURN`.

---

## 4. Table exacte des variables d'environnement requises

| Variable | Service | Destination | Visibilité | Utilité | Coût estimé |
|---|---|---|---|---|---|
| `FIREBASE_PROJECT_ID` | Firebase Auth | Worker & Serveur Node | Non secret | Vérification RS256 de l'audience (`aud`) et de l'émetteur (`iss`) des Firebase ID Tokens | Gratuit (inclus) |
| `CALL_SIGNING_SECRET` | Bookly Call | Worker (`wrangler secret put`) & Serveur Node | **SECRET** | Signature HMAC-SHA256 des jetons de session d'appel éphémères (ne jamais exposer en `VITE_*`) | Gratuit |
| `CLOUDFLARE_TURN_KEY_ID` | Cloudflare Realtime TURN | Worker & Serveur Node | Non secret (config serveur) | Identifiant de la clé TURN Cloudflare Calls (optionnel) | Gratuit jusqu'au quota (~1 000 Go/mois) puis ~0,05 $/Go |
| `CLOUDFLARE_TURN_API_TOKEN` | Cloudflare Realtime TURN | Worker (`wrangler secret put`) & Serveur Node | **SECRET** | Génération serveur d'identifiants TURN temporaires (optionnel, **jamais** côté client) | Idem |
| `TURN_URL` / `TURN_STATIC_SECRET` | Coturn / TURN alternatif | Worker (`wrangler secret put`) & Serveur Node | **SECRET** | Mode alternatif HMAC-SHA1 REST pour Coturn auto-hébergé si choisi plus tard | Coût de l'hébergeur choisi |
| `VITE_RECAPTCHA_SITE_KEY` | Firebase App Check | Cloudflare Pages (build frontend) | Public | Protection anti-abus Firestore/Auth (optionnelle) | Gratuit (quota reCAPTCHA v3) |
| `B2_KEY_ID` / `B2_APPLICATION_KEY` / `B2_BUCKET_NAME` | Backblaze B2 | Worker / Serveur Node | **SECRET** (clés) | Stockage médias existant (conservé intact) | Inchangé |
| `GEMINI_API_KEY` | Bookly Voice IA (futur) | Serveur / Worker uniquement | **SECRET** | Non activé pour les appels vocaux en direct sans accord explicite | À l'usage (non activé) |

---

## 5. Sécurité mise en place

- **Authentification obligatoire** : `/api/calls/ice-config` et `/api/calls/session` exigent un `Authorization: Bearer <Firebase ID Token>` vérifié cryptographiquement (RS256 via `crypto.subtle` + JWKs publiques Google mises en cache — aucune clé privée de service account requise).
- **Jetons éphémères** : chaque appel crée deux jetons HMAC-SHA256 à courte durée de vie (15 min) liés à `callId`, `uid`, `role` (`caller` / `callee`).
- **Rate limiting anti-abus** : plafond de 12 créations d'appels par minute et par utilisateur (`checkRateLimit`).
- **Blocage & signalement** : collection `/callBlocks/{blockId}` vérifiée avant appel et à la réception (rejet automatique côté destinataire si bloqué), signalement intégré dans `/salonReports`.
- **Zéro secret côté frontend** : `CALL_SIGNING_SECRET`, `CLOUDFLARE_TURN_API_TOKEN` et `TURN_STATIC_SECRET` restent strictement côté serveur/Worker.
- **Règles Firestore zero-trust** : `/callPresence/{userId}`, `/callBlocks/{blockId}`, `/callSessions/{callId}` et ses sous-collections `candidates` restreints aux seuls participants authentifiés (déployées).

---

## 6. Statut réel de l'application Android APK & appels application fermée

**Constat d'audit honnête** : Ce dépôt **ne contient aucun fichier `.apk`, aucun dossier `android/`, aucun `capacitor.config.*`, ni `build.gradle`.** Il s'agit actuellement d'une application Web / PWA responsive.

Pour recevoir un appel entrant lorsque l'application Android est **en arrière-plan ou fermée**, il faudra intégrer dans votre projet APK natif (ou wrapper Capacitor/Android) :
1. **Firebase Cloud Messaging (FCM)** avec messages de données `priority: "high"` déclenchés côté serveur au moment de la création d'un `/callSessions/{callId}` (ne **jamais** exposer la clé serveur FCM dans le frontend).
2. **Android `TelecomManager` / `ConnectionService`** (ou bibliothèque dédiée type `react-native-callkeep` / plugin natif Kotlin) pour afficher l'écran d'appel entrant système et gérer l'audio focus / Bluetooth / bouton volume.
3. **Permissions Android** : `RECORD_AUDIO`, `POST_NOTIFICATIONS` (Android 13+), `USE_FULL_SCREEN_INTENT` (soumis aux restrictions Android 14+), et exemption d'optimisation batterie si l'utilisateur l'autorise.
4. **Vérité technique** :
   - **Une notification push n'est PAS un appel réel.** Elle sert uniquement à réveiller l'application pour qu'elle établisse la session WebRTC.
   - **Aucune garantie absolue de réveil** ne peut être promise si l'appareil est hors ligne, en mode économie d'énergie agressive (constructeurs Xiaomi/Oppo/Huawei/Samsung), ou si l'utilisateur a forcé l'arrêt de l'app.
   - **Des tests sur véritables téléphones Android physiques** (premier plan, arrière-plan, écran verrouillé, app fermée) sont obligatoires avant toute promesse de fiabilité.

---

## 7. Extensibilité future prévue (non activée)

Le schéma `CallSession` inclut déjà :
- `roomType`: `'p2p_audio'` (actif) | `'group_sfu_reserved'` (réservé pour appels de groupe via Cloudflare Calls SFU ou LiveKit).
- `maxParticipants`: `2` (extensible pour réunions / salons).
- `participantKind`: `'human'` (actif) | `'bookly_voice_ai'` (hook futur pour Bookly Voice IA, sans coût IA activé).

---

## 8. Matrice de tests : automatisés vs tests terrain requis

| Scénario | Type | Statut |
|---|---|---|
| Vérification JWT Firebase RS256 valide / expiré / falsifié / mauvaise audience | Test unitaire automatisé | Exécuté dans `tests/bookly.test.ts` |
| Jeton éphémère HMAC-SHA256 valide / expiré / altéré | Test unitaire automatisé | Exécuté dans `tests/bookly.test.ts` |
| Rate limiting (autorisé jusqu'au seuil, bloqué ensuite) | Test unitaire automatisé | Exécuté dans `tests/bookly.test.ts` |
| Configuration ICE par défaut (STUN gratuit) & Coturn HMAC sans fuite du secret | Test unitaire automatisé | Exécuté dans `tests/bookly.test.ts` |
| Endpoints Worker (`/api/calls/status`, 401 sans Bearer, 503 sans DO) | Test d'intégration Worker | Exécuté dans `tests/bookly.test.ts` |
| Formatage durée, détection présence en ligne (>2 min = hors ligne), blocage | Test unitaire automatisé | Exécuté dans `tests/bookly.test.ts` |
| Appel audio réel entre 2 vrais appareils (entrant/sortant/refus/occupé/manqué) | **Test terrain obligatoire** | **NON exécuté** (requiert 2 vrais appareils) |
| Traversée P2P directe Wi-Fi → Wi-Fi | **Test terrain obligatoire** | **NON exécuté** |
| Relais TURN réel (4G/5G NAT symétrique ou pare-feu strict) | **Test terrain obligatoire** | **NON exécuté** (TURN externe non activé) |
| Coupure / reconnexion Internet en cours d'appel | **Test terrain obligatoire** | **NON exécuté** |
| Réveil Android application fermée via FCM + `ConnectionService` | **Test terrain obligatoire** | **NON exécuté** (projet APK absent du dépôt) |
