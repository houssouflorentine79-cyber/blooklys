# BOOKLY Android APK — Capacitor, Signature & GitHub Releases

> **État honnête** : La configuration Capacitor (`capacitor.config.ts`), le workflow GitHub Actions de compilation/signature/publication (`.github/workflows/build-android-apk.yml`), le bouton *Télécharger l’application*, l’écran de mise à jour obligatoire et le gestionnaire Super Admin sont en place. **La compilation Gradle de l’APK, la signature effective et le test d’installation sur téléphone Android physique nécessitent votre dépôt GitHub + secrets Android (non disponibles dans cet environnement web).**

---

## 1. Secrets GitHub à configurer (ne jamais committer la clé !)

Dans votre dépôt GitHub : **Settings → Secrets and variables → Actions → New repository secret**

| Secret | Description |
|---|---|
| `ANDROID_KEYSTORE_BASE64` | Contenu encodé en Base64 de votre fichier `.keystore` / `.jks` de signature |
| `ANDROID_KEYSTORE_PASSWORD` | Mot de passe du keystore |
| `ANDROID_KEY_ALIAS` | Alias de la clé privée Android |
| `ANDROID_KEY_PASSWORD` | Mot de passe de la clé |

### Générer un keystore sécurisé localement (une seule fois)
```bash
keytool -genkey -v -keystore bookly-release.keystore \
  -alias bookly -keyalg RSA -keysize 2048 -validity 10000

# Convertir en Base64 pour GitHub Secrets (ne jamais committer ce fichier)
base64 -w 0 bookly-release.keystore
```
> **Important** : Conservez une sauvegarde chiffrée de votre keystore hors ligne. Une mise à jour APK Android doit toujours être signée avec la même clé pour que les utilisateurs gardent leur compte et leurs données locales.

---

## 2. Construire et publier un APK

- **Option A — Tag Git** :
  ```bash
  git tag v1.0.0
  git push origin v1.0.0
  ```
- **Option B — Manuel** :
  Ouvrez **GitHub → Actions → Build & Release Signed Android APK → Run workflow**, renseignez `version` (`1.0.0`), `release_notes`, et lancez.

Le workflow :
1. Exécute `npm ci`, `npm run lint`, `npm test`, `npm run build`.
2. Initialise et synchronise Capacitor Android (`dist/`).
3. Injecte `versionName` et `versionCode` automatiquement.
4. Signe l’APK depuis les secrets GitHub (puis supprime le keystore temporaire dans une étape `always()`).
5. Vérifie la signature avec `apksigner verify --verbose` et génère le SHA-256.
6. Publie dans **GitHub Releases** :
   - **`bookly-vX.Y.Z.apk`** (toutes les anciennes versions restent conservées).
   - **`bookly-latest.apk`** (lien stable permanent).
   - **`bookly-vX.Y.Z.apk.sha256`** (contrôle d’intégrité).

---

## 3. Lien stable & gestion des mises à jour dans Super Admin

Une fois la première release publiée sur GitHub :
1. Copiez le lien stable :
   ```text
   https://github.com/<VOTRE_ORG>/<VOTRE_REPO>/releases/latest/download/bookly-latest.apk
   ```
2. Allez dans **Super Admin → Versions APK**.
3. Renseignez la version publiée (`1.0.0`), la version minimale obligatoire, les notes et ce lien HTTPS.
4. Cliquez sur **Publier & vérifier côté serveur**.
5. Le bouton **« Télécharger l’application »** en haut du site pointe alors immédiatement vers cette dernière version (sur iPhone/iPad, aucun APK Android n’est proposé : uniquement le guide Safari PWA).

### Retour arrière (Rollback)
Dans **Super Admin → Versions APK → Historique**, cliquez sur **Restaurer vX.Y.Z**. Le blocage obligatoire est automatiquement désactivé lors d’un rollback pour éviter de bloquer des utilisateurs.

---

## 4. Tests à effectuer sur téléphone Android réel

- [ ] Installer `bookly-v1.0.0.apk` depuis le site via **Télécharger l’application**.
- [ ] Vérifier la connexion Firebase, les réservations QR code, la galerie et Bookly Call.
- [ ] Publier `v1.0.1`, puis activer la mise à jour obligatoire (`minMandatoryVersion: 1.0.1`).
- [ ] Ouvrir l’app `v1.0.0` : vérifier l’apparition de l’écran **Mise à jour obligatoire**.
- [ ] Télécharger `bookly-latest.apk` (Android demande la confirmation utilisateur — aucune installation silencieuse).
- [ ] Installer par-dessus `v1.0.0` : vérifier que le compte, les favoris et les réservations sont conservés.
- [ ] Tester un rollback depuis le Super Admin (désactivation du blocage / restauration version précédente).
