# Intégration Android native — BOOKLY CALL (Modèle prêt à compiler)

> **Transparence technique importante** : Ce dépôt ne contenait initialement ni dossier `android/`, ni `build.gradle`, ni fichier `.apk`. Ce dossier `/android-voip/` fournit les fichiers natifs Kotlin, le manifeste et le layout nécessaires pour ajouter la réception d’appels entrants lorsque votre futur APK Capacitor/Android est en arrière-plan ou verrouillé. **Ce code n’a pas encore été compilé en APK ni testé sur un téléphone Android physique.**

---

## 1. Étapes pour générer l’APK Android avec Bookly existant

Dans votre environnement local équipé de **Node.js 20+**, **Android Studio**, **Java 17** et du **SDK Android** :

```bash
# 1. Construire le frontend Bookly existant
npm run build

# 2. Ajouter Capacitor (sans modifier votre code React/Firebase)
npm install @capacitor/core @capacitor/cli @capacitor/android @capacitor/push-notifications
cp android-voip/capacitor.config.example.json capacitor.config.json
npx cap add android
npx cap sync android
```

3. **Déposer votre fichier Firebase Android** `google-services.json` (téléchargé depuis la console Firebase du projet `jittery-gauge-jdrm3`) dans `android/app/google-services.json`.
4. **Copier les fichiers natifs** de `/android-voip/` :
   - Fusionner les permissions et balises `<service>` / `<activity>` de `android-voip/AndroidManifest.xml` dans `android/app/src/main/AndroidManifest.xml`.
   - Copier `BooklyFirebaseMessagingService.kt`, `BooklyConnectionService.kt` et `BooklyIncomingCallActivity.kt` dans `android/app/src/main/java/com/bookly/voip/`.
   - Copier `activity_incoming_call.xml` dans `android/app/src/main/res/layout/`.
5. **Dépendances Gradle** (`android/app/build.gradle`) :
   - Vérifier la présence de `com.google.firebase:firebase-messaging`, `androidx.appcompat:appcompat`, `androidx.core:core-ktx` et du plugin `com.google.gms.google-services`.
6. **Synchronisation du jeton FCM côté app** :
   - Dès qu’un utilisateur se connecte sur l’APK Android, récupérer le jeton FCM via `@capacitor/push-notifications` et appeler `registerMyDevicePushToken({ uid, token, platform: 'android' })` (`src/lib/booklyCallService.ts`).
7. **Compiler et installer l’APK de test** :
   ```bash
   npx cap sync android
   npx cap open android
   # Puis Build > Build Bundle(s) / APK(s) > Build APK(s)
   # Installer sur DEUX téléphones Android réels via adb install app-debug.apk
   ```

---

## 2. Limites Android réelles à respecter impérativement

- **Une notification push ne garantit pas à elle seule un appel audio** : elle sert uniquement à réveiller l’app pour afficher l’écran entrant et établir la session WebRTC par Internet.
- **Android 13+** : demander explicitement `POST_NOTIFICATIONS` et `RECORD_AUDIO` au premier lancement.
- **Android 14/15+** : `USE_FULL_SCREEN_INTENT` peut être restreint par défaut ; vérifier dans *Paramètres > Applications > Bookly > Notifications plein écran*.
- **Optimisations batterie constructeurs** (Xiaomi MIUI/HyperOS, Oppo, Huawei, Samsung) : l’utilisateur doit autoriser Bookly à fonctionner *sans restriction batterie* pour améliorer la réception en arrière-plan.
- **Arrêt forcé (« Force Stop ») ou téléphone hors ligne** : aucun message FCM ne réveillera l’appareil tant que l’utilisateur n’a pas rouvert l’application ou retrouvé une connexion Internet.

---

## 3. Protocole de validation obligatoire sur vrais téléphones Android

Effectuer et consigner chaque scénario sur **deux appareils physiques** :
1. Premier plan (Wi-Fi → Wi-Fi) : P2P direct attendu.
2. Premier plan (Wi-Fi → 4G/5G) : vérifier si P2P réussit ou si TURN devient obligatoire.
3. Arrière-plan (app quittée via bouton Accueil).
4. Écran verrouillé (réception plein écran / Telecom).
5. Application fermée (swipe dans les récents — différent d’un *Force Stop*).
6. Coupure réseau 5 secondes pendant l’appel puis reconnexion (vérifier ICE restart).
7. Refus, appel manqué (45 s), micro coupé/réactivé, blocage appelant.
