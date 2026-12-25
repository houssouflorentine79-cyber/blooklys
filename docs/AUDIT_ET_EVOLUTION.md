# Rapport d'Audit et Plan d'Évolution Technique — BOOKLY

**Date de l'audit** : 25 décembre 2026  
**Sauvegarde vérifiée** : `docs/BACKUP_MANIFEST.txt` (43 fichiers hashés en SHA-256 avant toute modification ; aucun dépôt Git présent dans cet environnement).

---

## 1. Architecture conservée sans destruction

- **Frontend / PWA** : React `19.0.1`, Vite `8.3.0`, TypeScript `7.0.2`, Tailwind CSS `4.3.3`, `vite-plugin-pwa` `2.0.0`, `recharts`, `lucide-react`, `qrcode.react`.
- **Hébergement / API Edge** : Cloudflare Workers (`worker/index.ts`, `wrangler.jsonc`, `run_worker_first: ["/api/*"]`, assets SPA `./dist`).
- **Serveur de développement / Node** : Express (`server.ts`, `tsx server.ts`) avec les mêmes routes `/api/*` + route IA `/api/voice/respond` (`@google/genai`).
- **Authentification** : Firebase Authentication (Google Sign-In popup), comptes existants intégralement conservés. Super Admin vérifié : `florentinehoussou4@gmail.com` (`email_verified == true`).
- **Base de données** : Cloud Firestore (projet `jittery-gauge-jdrm3`, base `ai-studio-339554e9-7e99-4a4e-95fb-7b80a4d0405b`). Aucune migration ni suppression effectuée.
- **Stockage fichiers** : Backblaze B2 vérifié côté serveur (`/api/storage/b2/verify`). Aucune clé secrète stockée dans Firestore `/config/storage`. Binding optionnel Cloudflare R2 préparé en commentaire dans `wrangler.jsonc`.

## 2. Diagnostic honnête — Application Android APK

- **Constat factuel** : **Aucun fichier `.apk`, aucun dossier `android/`, `ios/`, `capacitor.config.*`, `build.gradle` ni `AndroidManifest.xml` n'est présent dans ce dépôt.**
- **Existant dans le dépôt** : Uniquement la PWA installable (`vite-plugin-pwa`, icônes `public/pwa-*.png`, `public/apple-touch-icon.png`, et le service worker Monetag isolé `public/monetag-sw.js`).
- **Conséquence** : Pour ajouter les appels VoIP natifs en arrière-plan (ConnectionService / Telecom sur Android, CallKit / PushKit sur iOS) et les notifications push FCM fiables, il faut importer ou créer le projet natif Android séparément (ex. Capacitor ou Android natif) en suivant `docs/NATIVE_VOIP_SETUP.md`. **Aucun fonctionnement en arrière-plan n'est garanti avant test sur appareil réel.**

## 3. Collections Firestore & Règles de sécurité (`firestore.rules`)

19 chemins documentés dans `firebase-blueprint.json` et couverts dans `firestore.rules` avec filet global default-deny :

- `/test/connection` (lecture santé publique)
- `/config/platform` (lecture publique, écriture Super Admin)
- `/config/integrations` (lecture publique non-secrète, écriture Super Admin validée)
- `/config/storage` (lecture/écriture Super Admin uniquement, clés brutes interdites : `applicationKey`, `keyId`, `secretKey`)
- `/config/voice` (lecture connectée, écriture Super Admin)
- `/admins/{adminId}`
- `/users/{userId}` (isolation PII stricte : propriétaire ou Super Admin ; création restreinte à `role == 'client'` hors admin)
- `/salons/{salonId}` + sous-collections `services`, `staff`, `posts`, `reviews`
- `/bookingSlots/{slotKey}` (verrou transactionnel anti-double réservation)
- `/bookings/{bookingId}` (isolé client / propriétaire du salon / Super Admin)
- `/ads/{adId}` (lecture actives uniquement, incrément atomique +1 sur `impressions` / `clicks`)
- `/notifications/{notifId}` (lecture/modification/suppression isolées au destinataire ou Super Admin)
- `/voiceCalls/{callId}` (isolé client / salon / Super Admin, transport forcé à `voip_webrtc`)
- `/automationJobs/{jobId}` (lecture admin ou salon propriétaire ; mise à jour/suppression admin uniquement)
- `/reports/{reportId}` (lecture/gestion admin uniquement)
- `/payments/{paymentId}` (isolé propriétaire / Super Admin, aucune donnée carte bancaire)
- `/auditLogs/{logId}` (append-only admin)

**Points de vigilance relevés lors de l'audit** :
1. **`/notifications` `create`** : autorise tout utilisateur connecté à créer une notification pour un `recipientUid` quelconque (risque de spam ciblé). À resserrer à terme via un endpoint serveur privilégié (Cloud Run / Cloud Functions) ou une vérification relationnelle.
2. **`/automationJobs` `create`** : actuellement ouvert à tout utilisateur connecté (idempotencyKey + format validés) car déclenché côté client lors des réservations. Idéalement déplacé vers une file serveur privilégiée en Phase 2.
3. **Firebase App Check** : non activé jusqu'à présent. Une initialisation optionnelle, contrôlée par la variable publique `VITE_RECAPTCHA_SITE_KEY`, est ajoutée dans `src/lib/firebase.ts` sans casser le fonctionnement actuel tant que la clé reCAPTCHA v3 n'est pas renseignée.
4. **Analyse de secrets** : aucune clé privée (`applicationKey`, clé Stripe, token GitHub, AWS) ni secret IA codé en dur dans `src/`, `worker/`, `server.ts` ou `public/`. Seule la configuration publique Web Firebase (`apiKey` publique) figure dans `firebase-applet-config.json` (normal côté client Firebase).
5. **Audit des dépendances (`bun audit`)** : 3 alertes *modérées* uniquement dans la chaîne de build `vite-plugin-pwa > workbox-build > glob / minimatch` (non exposées à l'exécution navigateur).

## 4. Backend Cloudflare Workers vs Firebase Cloud Functions / Cloud Run

- **Cloudflare Pages / Workers (à conserver)** : hébergement SPA, routes API légères sans secret Firebase Admin (`/api/health`, `/api/storage/b2/verify`, `/api/ads/sanitize-check`, `/api/bookings/verify-slot`, `/api/voice/status`, `/api/automations/queue-status`).
- **Opérations privilégiées Firebase (recommandation)** : Ne **pas** embarquer `firebase-admin` dans ce dépôt frontend/Worker. Pour les futures tâches privilégiées (traitement fiable de file `automationJobs` en arrière-plan, webhooks Stripe signés écrivant dans `payments`/`salons`, émission de jetons LiveKit + push FCM/APNs, nettoyage planifié), déployer soit :
  - **Option A — Cloud Functions for Firebase (v2)** : intégration native Auth/Firestore, triggers `onDocumentCreated` sur `bookings`/`automationJobs`, facturation à l'usage.
  - **Option B — Google Cloud Run** : conteneur Node.js léger réutilisant la logique existante de `server.ts` avec identité managée (sans fichier JSON de clé privée), idéal pour les appels LiveKit/Gemini longs et les webhooks.

## 5. État des scripts publicitaires & évolution prévue

- **Existant** : `HilltopBanner.tsx` (rotation 30 s fixe sur HilltopAds, bauval.org, Monetag vignette dans des iframes `sandbox="allow-scripts"` sans `allow-same-origin`), `AdSlot.tsx` (bannières Super Admin + incrément atomique), `IntegrationsHeadManager.tsx` (balises `<meta>` vérifiées + GA4/Meta Pixel soumis au consentement).
- **Évolution apportée** : rendre `adsEnabled`, `adRotationSeconds` (10 à 300 s, défaut 30 s), `adTopBannerEnabled`, `adBottomBannerEnabled` et `adActiveNetworks` configurables depuis le Super Admin (`/config/integrations`) + ajout d'un moniteur d'erreurs non bloquant côté client. Les publicités ne bloquent jamais les réservations, paiements, tickets QR ni appels.

## 6. Bookly Voice (100 % Internet VoIP / IA)

- Transport exclusivement `voip_webrtc` (aucun fallback GSM/PSTN, aucun faux appel déguisé en notification).
- Garde-fous actifs : consentement explicite, plage horaire autorisée, plafond budgétaire mensuel avec pause automatique, clé d'idempotence, statut honnête `voip_not_configured` tant que `LIVEKIT_*` / `FCM_*` / `APNS_*` ne sont pas configurés.
- Estimation indicative : ~0,008 €/min VoIP + ~0,025 €/min IA conversationnelle (~0,02 € par rappel de 30 s).

## 7. En-têtes de sécurité

- `public/_headers` : `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy: camera=(), microphone=(), geolocation=(self)`, `X-Frame-Options: SAMEORIGIN`.
- `worker/index.ts` : en-têtes identiques appliqués à toutes les réponses API et assets.
- `server.ts` : `x-powered-by` désactivé, limite JSON `1mb`, en-têtes `nosniff`, `Referrer-Policy`, `Permissions-Policy` (sans `X-Frame-Options` bloquant afin de préserver la prévisualisation intégrée).
