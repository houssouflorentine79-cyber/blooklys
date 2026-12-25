# Guide d'architecture — BOOKLY VOICE (VoIP 100 % Internet)

> **Principe absolu :** Bookly Voice n'utilise **aucun appel GSM / téléphonie classique (PSTN)**.
> Tous les appels passent exclusivement par Internet via **WebRTC / LiveKit** et un serveur **STUN/TURN**.

## 1. Limite technique honnête d'une PWA web
Une simple application web ou PWA installée dans un navigateur **ne peut pas garantir** qu'un téléphone sonne comme un véritable appel entrant lorsque l'application est fermée ou l'écran verrouillé (en particulier sur iOS Safari).

- **Ce qui fonctionne déjà dans Bookly Web :**
  - Détection du statut réel de l'infrastructure (`GET /api/voice/status`).
  - Moteur de compréhension et de dialogue IA réel côté serveur (`POST /api/voice/respond` avec `@google/genai`, modèle `gemini-helium`, `store: false`).
  - Garde-fous serveur stricts (`POST /api/voice/call/dispatch`) : activation globale, consentement utilisateur, horaires autorisés, plafond budgétaire avec auto-pause, détection hors ligne, idempotence.
  - Console de test voix/texte dans l'Espace Client et le Super Admin.
  - Journaux d'appels (`/voiceCalls`) et d'automatisations idempotentes (`/automationJobs`) dans Firestore.
- **Ce qui exige une configuration externe + un empaquetage mobile natif :**
  - Vraie sonnerie d'appel entrant lorsque l'application est fermée/verrouillée.
  - Transport audio bidirectionnel temps réel en production (LiveKit Cloud ou auto-hébergé + STUN/TURN).

---

## 2. Services externes requis & variables d'environnement

Ajoutez ces variables **uniquement côté serveur** (jamais dans le code client ni dans `VITE_*`) :

```env
# Moteur IA (déjà pris en charge côté serveur)
GEMINI_API_KEY=

# Serveur VoIP WebRTC LiveKit
LIVEKIT_URL=wss://your-project.livekit.cloud
LIVEKIT_API_KEY=
LIVEKIT_API_SECRET=

# Relais STUN / TURN (indispensable derrière 4G/5G et NAT strict)
TURN_SERVER_URL=turn:turn.votre-domaine.com:3478
TURN_USERNAME=
TURN_CREDENTIAL=

# Notifications Push VoIP natives
FCM_SERVER_KEY=
APNS_VOIP_KEY_ID=
APNS_VOIP_TEAM_ID=
```

---

## 3. Intégration mobile native (Android & iOS)

Recommandation : encapsuler l'application web existante avec **Capacitor** (ou React Native/Flutter pour l'écran d'appel natif) afin de conserver 100 % de Bookly Web + Firestore.

### Android (`ConnectionService` + FCM)
1. Configurer **Firebase Cloud Messaging (FCM)** avec messages `data` de priorité `high`.
2. Implémenter une classe `BooklyConnectionService extends ConnectionService` (ou le plugin `TelecomManager` / self-managed calls).
3. Déclarer les permissions `MANAGE_OWN_CALLS`, `RECORD_AUDIO`, `FOREGROUND_SERVICE_PHONE_CALL`, `USE_FULL_SCREEN_INTENT` dans `AndroidManifest.xml`.
4. À la réception du push FCM entrant contenant `{ roomName, livekitToken, callerName, bookingId }` :
   - Déclencher `telecomManager.addNewIncomingCall(...)`.
   - Afficher l'écran natif d'appel entrant (Décrocher / Refuser).
   - Au décroché, rejoindre la salle LiveKit avec le jeton court terme fourni par le backend.

### iOS (`PushKit` + `CallKit`)
1. Activer la capability **Voice over IP** (Background Modes) et **Push Notifications** dans Xcode.
2. Enregistrer un certificat/clé **APNs VoIP (.p8)** côté serveur avec `APNS_VOIP_KEY_ID` et `APNS_VOIP_TEAM_ID`.
3. Impliquer `PKPushRegistry` (`voIP` push type). **Obligation Apple :** chaque push PushKit reçu doit immédiatement rapporter un appel à `CXProvider.reportNewIncomingCall(...)`.
4. Au décroché dans CallKit, activer `AVAudioSession` et se connecter à la salle LiveKit.

### Comportement hors ligne / éteint
- Si l'appareil est éteint, sans Internet ou inaccessible, le push échoue ou expire sans réponse.
- Le backend **enregistre honnêtement le statut** `offline_device` ou `missed` dans `/voiceCalls` et déclenche une **notification classique** de repli (sans prétendre que l'appel a abouti).

---

## 4. Estimation réaliste des coûts mensuels

| Poste | Offre / Service | Estimation unitaire | 1 000 rappels (30 s) |
|---|---|---|---|
| **VoIP WebRTC** | LiveKit Cloud (ou auto-hébergé) | ~0,004 € / min (+ palier gratuit) | ~2,00 € |
| **IA Conversationnelle** | Gemini (`gemini-helium` / Flash) | ~0,003 € / min texte/NLU | ~1,50 € |
| **STUN / TURN** | Coturn auto-hébergé ou Cloudflare Calls | ~0 €–5 € / mois (faible trafic) | ~1,00 € |
| **Push FCM / APNs** | Firebase FCM + Apple APNs VoIP | Gratuit | 0,00 € |
| **Total estimé** | **100 % Internet (sans GSM)** | **~0,0035 € – 0,008 € / rappel 30 s** | **~3,50 € – 8,00 € / mois** |

*(À titre de comparaison, un appel GSM/PSTN + voix téléphonique revient typiquement entre 0,05 € et 0,15 € / minute, soit 10× à 25× plus cher.)*

---

## 5. Sécurité & confidentialité (RGPD)
- **Consentement explicite obligatoire** (`user.voiceConsent === true`) avant tout appel sortant.
- **Horaires autorisés** configurables dans le Super Admin (`allowedHoursStart` / `allowedHoursEnd`).
- **Plafond budgétaire** (`maxBudgetEur`) avec arrêt automatique (`autoPauseOnBudgetExceeded`).
- **Non-enregistrement par défaut** (`recordConversations: false`).
- **Escalade humaine** : le client peut activer « Parler à un humain » à tout moment depuis son Espace Client ou pendant un dialogue IA.
