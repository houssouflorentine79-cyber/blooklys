# Mise en service — BOOKLY CALL (Cloudflare, TURN & Test 2 téléphones)

> **État honnête** : L’architecture, la signalisation Cloudflare (`BooklyCallRoom`), le moteur WebRTC avec reconnexion ICE, les règles Firestore (`/callSessions`, `/callPresence`, `/callBlocks`, `/deviceTokens`), le pont Android Capacitor et les tests automatisés sont prêts. **Aucun appel audio réel sur deux téléphones physiques n’a encore été exécuté ici.**

---

## 1. Déploiement Cloudflare sans écraser l’existant

Votre fichier `/wrangler.jsonc` est déjà vérifié :
- `main`: `worker/index.ts` (exporte `BooklyCallRoom` et les 5 routes `/api/calls/*`).
- `durable_objects.bindings`: `CALL_ROOMS` → `BooklyCallRoom`.
- `migrations`: `{ "tag": "v1", "new_sqlite_classes": ["BooklyCallRoom"] }`.
- `assets`: `./dist` avec `run_worker_first: ["/api/*"]`.
- `compatibility_flags`: `["nodejs_compat"]`.

### Où configurer `CALL_SIGNING_SECRET` (obligatoire en production Durable Object)
**Option A — Tableau de bord Cloudflare (sans CLI) :**
1. Connectez-vous sur **dash.cloudflare.com**.
2. Ouvrez **Workers & Pages** → projet **`bookly`**.
3. Allez dans **Settings** → **Variables and Secrets** → **Add**.
4. Type : **Secret** · Nom : `CALL_SIGNING_SECRET` · Valeur : chaîne aléatoire d’au moins **32 caractères** (ne jamais la mettre dans `VITE_*`, GitHub ou le chat).
5. Enregistrez — les autres secrets existants (`B2_*`, `GEMINI_API_KEY`, etc.) ne sont pas modifiés.

**Option B — En ligne de commande (Wrangler) :**
```bash
# Générer une clé aléatoire locale (à copier dans l'invite Wrangler, sans la committer)
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"

# Enregistrer le secret dans Cloudflare Worker (n'écrase PAS les autres secrets)
npx wrangler secret put CALL_SIGNING_SECRET

# Déployer le build + Worker + Durable Object BooklyCallRoom
npm run cf:deploy
```

---

## 2. Variables vérifiées (état exact de l’environnement actuel)

| Variable | État en prévisualisation | Action requise sur Cloudflare Worker |
|---|---|---|
| `GEMINI_API_KEY` | **PRÉSENTE** | Conserver telle quelle (Bookly Voice IA reste désactivé jusqu’à validation) |
| `FIREBASE_PROJECT_ID` | Défaut interne (`jittery-gauge-jdrm3`) | Optionnel (déjà géré) |
| `CALL_SIGNING_SECRET` | **MANQUANTE** | **À ajouter en Secret** sur Cloudflare Worker (min. 16 car., recommandé 32+) |
| `CLOUDFLARE_TURN_KEY_ID` | **MANQUANTE** | Optionnelle (seulement si vous activez Cloudflare Realtime TURN) |
| `CLOUDFLARE_TURN_API_TOKEN` | **MANQUANTE** | Optionnelle (**Secret** — jamais dans le frontend) |
| `FCM_SERVICE_ACCOUNT_JSON` | **MANQUANTE** | Optionnelle (**Secret** — requis uniquement pour réveiller l’APK Android fermé) |
| `B2_*` / `STRIPE_*` | Non exposées ici | Conserver vos valeurs déjà enregistrées sur Cloudflare |

---

## 3. Cloudflare Realtime TURN (aucune facturation activée)

Par défaut, **Bookly Call utilise uniquement STUN public gratuit** (`stun.cloudflare.com:3478` et `stun.l.google.com:19302`) → **0 €** et connexion directe P2P.

Si vous constatez plus tard des échecs sur réseau **4G/5G** (NAT symétrique) :
1. Dans **dash.cloudflare.com** → **Calls / Realtime** → **TURN Keys** → créez une clé TURN (vérifiez d’abord le palier gratuit inclus, ~1 000 Go/mois, puis ~0,05 $/Go sortant — **rien n’est activé automatiquement**).
2. Ajoutez sur votre Worker uniquement :
   - `CLOUDFLARE_TURN_KEY_ID` (Variable)
   - `CLOUDFLARE_TURN_API_TOKEN` (**Secret**)
3. Le Worker génère alors des **identifiants temporaires (10 min)** via `POST /api/calls/ice-config` sans jamais exposer le token TURN au frontend.

---

## 4. Protocole simple de test réel (2 comptes sur 2 téléphones)

1. Ouvrez l’URL HTTPS déployée sur **Téléphone A** (connecté avec un compte Client) et **Téléphone B** (connecté avec le compte Salon).
2. Sur **A** et **B**, vérifiez que l’état **Micro autorisé** est vert dans *Bookly Call* (autoriser le micro si demandé).
3. Vérifiez chaque scénario et notez **OK / ÉCHEC** :
   - [ ] **Wi-Fi → Wi-Fi** : appel sortant depuis A (profil salon ou réservation), sonnerie sur B, décrocher, parler et s’entendre dans les deux sens. Badge `Direct P2P (chiffré)`.
   - [ ] **Micro Muet / Actif** : couper le micro sur A → B n’entend plus A ; réactiver → audio revenu.
   - [ ] **Fin d’appel & durée** : raccrocher → durée exacte enregistrée dans l’historique de A et B.
   - [ ] **Refus d’appel** : rappeler depuis A → refuser sur B → A affiche `Appel refusé`.
   - [ ] **Appel manqué (45 s)** : laisser sonner 45 s sans répondre → statut `Manqué` + notification dans la cloche de B.
   - [ ] **Données mobiles (Wi-Fi ↔ 4G/5G)** : vérifier si la connexion audio passe en P2P direct ou si `TURN` doit être activé.
   - [ ] **Perte réseau 5 s** : activer/désactiver brièvement le mode avion → badge `Reconnexion réseau…` puis reprise audio (ou échec honnête après 12 s).
   - [ ] **Blocage** : bloquer un contact → un nouvel appel est refusé automatiquement.

---

## 5. Rappel Android APK & Bookly Voice IA

- **APK Android** : ce dépôt est une PWA web. Utilisez `/android-voip/README.md` pour créer le projet Capacitor Android (`npx cap add android`), ajouter `google-services.json`, copier les classes Kotlin (`BooklyFirebaseMessagingService.kt`, `BooklyConnectionService.kt`, `BooklyIncomingCallActivity.kt`) et tester en arrière-plan/verrouillé sur **2 vrais téléphones Android**. Le pont React `src/lib/nativePushBridge.ts` est déjà branché pour recevoir automatiquement le jeton FCM et les actions *Décrocher / Refuser*.
- **Sécurité des jetons FCM** : `/deviceTokens` est strictement isolé au propriétaire — un appelant ne lit jamais le jeton FCM d’un autre utilisateur. L’envoi push automatique lors de la création d’appel devra être déclenché par un service serveur de confiance (Cloud Function v2 ou Worker avec compte de service).
- **Bookly Voice IA** : reste **désactivé jusqu’à validation** (100 % VoIP uniquement, zéro appel GSM/PSTN).
