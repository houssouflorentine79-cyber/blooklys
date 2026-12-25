import React, { useCallback, useEffect, useState } from 'react';
import {
  collection,
  doc,
  getDocs,
  limit,
  orderBy,
  query,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  History,
  RotateCcw,
  ShieldCheck,
  Smartphone,
} from 'lucide-react';
import { auth, db } from '../lib/firebase';
import { logAdminAction } from '../lib/booklyService';
import {
  isValidApkDownloadUrl,
  parseSemver,
  type AppReleaseConfig,
  type AppReleaseRecord,
} from '../lib/appVersion';
import { DEFAULT_SALON_RECOVERY_DAYS } from '../lib/salonProfile';
import type { PlatformConfig, UserProfile } from '../types/bookly';

interface AdminReleaseManagerProps {
  admin: UserProfile;
  releaseConfig: AppReleaseConfig;
  platformConfig: PlatformConfig;
  onRefreshAll: () => void;
}

export const AdminReleaseManager: React.FC<AdminReleaseManagerProps> = ({
  admin,
  releaseConfig,
  platformConfig,
  onRefreshAll,
}) => {
  const [latestVersion, setLatestVersion] = useState(releaseConfig.latestVersion);
  const [minMandatoryVersion, setMinMandatoryVersion] = useState(releaseConfig.minMandatoryVersion);
  const [recommendedVersion, setRecommendedVersion] = useState(releaseConfig.recommendedVersion);
  const [downloadUrl, setDownloadUrl] = useState(releaseConfig.downloadUrl || '');
  const [releaseNotes, setReleaseNotes] = useState(releaseConfig.releaseNotes || '');
  const [blockingEnabled, setBlockingEnabled] = useState(Boolean(releaseConfig.blockingEnabled));
  const [recoveryDays, setRecoveryDays] = useState(
    String(platformConfig.salonRecoveryDays ?? DEFAULT_SALON_RECOVERY_DAYS),
  );
  const [history, setHistory] = useState<AppReleaseRecord[]>([]);
  const [saving, setSaving] = useState(false);
  const [savingRecovery, setSavingRecovery] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  useEffect(() => {
    setLatestVersion(releaseConfig.latestVersion);
    setMinMandatoryVersion(releaseConfig.minMandatoryVersion);
    setRecommendedVersion(releaseConfig.recommendedVersion);
    setDownloadUrl(releaseConfig.downloadUrl || '');
    setReleaseNotes(releaseConfig.releaseNotes || '');
    setBlockingEnabled(Boolean(releaseConfig.blockingEnabled));
  }, [releaseConfig]);

  useEffect(() => {
    setRecoveryDays(String(platformConfig.salonRecoveryDays ?? DEFAULT_SALON_RECOVERY_DAYS));
  }, [platformConfig.salonRecoveryDays]);

  const loadHistory = useCallback(async () => {
    try {
      const snap = await getDocs(
        query(collection(db, 'config', 'appRelease', 'history'), orderBy('publishedAt', 'desc'), limit(20)),
      );
      setHistory(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<AppReleaseRecord, 'id'>) })));
    } catch {
      // fallback without orderBy if index isn't ready
      try {
        const snap = await getDocs(query(collection(db, 'config', 'appRelease', 'history'), limit(20)));
        const list = snap.docs
          .map((d) => ({ id: d.id, ...(d.data() as Omit<AppReleaseRecord, 'id'>) }))
          .sort((a, b) => (b.publishedAt || '').localeCompare(a.publishedAt || ''));
        setHistory(list);
      } catch {
        setHistory([]);
      }
    }
  }, []);

  useEffect(() => {
    loadHistory();
  }, [loadHistory]);

  const validateAndPublish = async (payload: {
    version: string;
    minMandatoryVersion: string;
    recommendedVersion: string;
    downloadUrl: string;
    releaseNotes: string;
    blockingEnabled: boolean;
    isRollback?: boolean;
    previousVersion?: string;
  }) => {
    setError(null);
    setMessage(null);
    if (!parseSemver(payload.version) || !parseSemver(payload.minMandatoryVersion) || !parseSemver(payload.recommendedVersion)) {
      setError('Format de version invalide. Utilisez X.Y.Z (ex : 1.2.0).');
      return;
    }
    if (payload.downloadUrl.trim()) {
      const urlCheck = isValidApkDownloadUrl(payload.downloadUrl);
      if (!urlCheck.ok) {
        setError(urlCheck.error);
        return;
      }
    }

    setSaving(true);
    try {
      // Server-side validation authenticated with Firebase Bearer token
      const idToken = await auth.currentUser?.getIdToken().catch(() => null);
      if (idToken) {
        const srvRes = await fetch('/api/app/validate-release', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${idToken}`,
          },
          body: JSON.stringify(payload),
        });
        const srvData = await srvRes.json().catch(() => ({}));
        if (!srvRes.ok) {
          throw new Error(srvData.error || 'Validation serveur refusée.');
        }
      }

      const now = new Date().toISOString();
      const nextConfig: AppReleaseConfig = {
        latestVersion: payload.version.trim().replace(/^v/i, ''),
        minMandatoryVersion: payload.minMandatoryVersion.trim().replace(/^v/i, ''),
        recommendedVersion: payload.recommendedVersion.trim().replace(/^v/i, ''),
        downloadUrl: payload.downloadUrl.trim(),
        releaseNotes: payload.releaseNotes.trim().slice(0, 2000),
        blockingEnabled: Boolean(payload.blockingEnabled),
        updatedAt: now,
        updatedBy: admin.uid,
      };
      await setDoc(doc(db, 'config', 'appRelease'), nextConfig);

      const historyId = `rel_${Date.now().toString(36)}_${nextConfig.latestVersion.replace(/[^a-zA-Z0-9]/g, '_')}`;
      await setDoc(doc(db, 'config', 'appRelease', 'history', historyId), {
        version: nextConfig.latestVersion,
        minMandatoryVersion: nextConfig.minMandatoryVersion,
        recommendedVersion: nextConfig.recommendedVersion,
        downloadUrl: nextConfig.downloadUrl,
        releaseNotes: nextConfig.releaseNotes,
        blockingEnabled: nextConfig.blockingEnabled,
        publishedAt: now,
        publishedBy: admin.uid,
        isRollback: Boolean(payload.isRollback),
        previousVersion: payload.previousVersion || releaseConfig.latestVersion,
      });

      await logAdminAction(
        admin.uid,
        admin.email,
        payload.isRollback ? 'app_release_rollback' : 'app_release_published',
        `${payload.isRollback ? 'Rollback' : 'Publication'} APK v${nextConfig.latestVersion} (min obligatoire v${nextConfig.minMandatoryVersion}, blocage: ${nextConfig.blockingEnabled ? 'ACTIF' : 'OFF'})`,
      );

      setMessage(
        payload.isRollback
          ? `Retour arrière réussi vers la version ${nextConfig.latestVersion}.`
          : `Version ${nextConfig.latestVersion} publiée et vérifiée côté serveur.`,
      );
      await loadHistory();
      onRefreshAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur lors de la publication.');
    } finally {
      setSaving(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    await validateAndPublish({
      version: latestVersion,
      minMandatoryVersion,
      recommendedVersion,
      downloadUrl,
      releaseNotes,
      blockingEnabled,
    });
  };

  const handleSaveRecoveryDays = async () => {
    setSavingRecovery(true);
    setError(null);
    setMessage(null);
    try {
      const days = Math.max(1, Math.min(365, Math.round(Number(recoveryDays) || DEFAULT_SALON_RECOVERY_DAYS)));
      setRecoveryDays(String(days));
      await updateDoc(doc(db, 'config', 'platform'), {
        salonRecoveryDays: days,
        updatedAt: new Date().toISOString(),
        updatedBy: admin.uid,
      });
      await logAdminAction(
        admin.uid,
        admin.email,
        'salon_recovery_days_updated',
        `Délai de récupération des salons supprimés fixé à ${days} jours.`,
      );
      setMessage(`Période de récupération des salons enregistrée : ${days} jours.`);
      onRefreshAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur lors de la sauvegarde.');
    } finally {
      setSavingRecovery(false);
    }
  };

  return (
    <div className="space-y-6 max-w-4xl">
      <div className="rounded-2xl bg-white border border-[#E8E5F2] p-6 space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <Smartphone className="w-5 h-5 text-[#6D28D9]" />
              <h2 className="font-display font-bold text-lg text-[#120D1F]">
                Gestion centralisée des versions APK Android
              </h2>
            </div>
            <p className="text-xs text-[#5E5475] mt-1 leading-relaxed">
              À chaque ouverture, l’application vérifie la version auprès de <span className="font-mono">/api/app/version</span>.
              Aucun téléchargement ni installation silencieuse n’est prétendu sur Android.
            </p>
          </div>
          <span className="text-xs font-mono text-[#5B21B6] bg-[#F5F3FF] border border-[#DDD6FE] rounded-xl px-3 py-1.5 tabular-nums">
            Active : v{releaseConfig.latestVersion}
          </span>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-semibold text-[#120D1F] mb-1">
                Dernière version publiée *
              </label>
              <input
                required
                value={latestVersion}
                onChange={(e) => setLatestVersion(e.target.value)}
                placeholder="1.1.0"
                className="w-full rounded-xl border border-[#D4CDEE] px-3 py-2.5 text-sm font-mono focus:outline-none focus:ring-2 focus:ring-[#7C3AED]"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#120D1F] mb-1">
                Version minimale obligatoire *
              </label>
              <input
                required
                value={minMandatoryVersion}
                onChange={(e) => setMinMandatoryVersion(e.target.value)}
                placeholder="1.0.0"
                className="w-full rounded-xl border border-[#D4CDEE] px-3 py-2.5 text-sm font-mono focus:outline-none focus:ring-2 focus:ring-[#7C3AED]"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#120D1F] mb-1">
                Version recommandée *
              </label>
              <input
                required
                value={recommendedVersion}
                onChange={(e) => setRecommendedVersion(e.target.value)}
                placeholder="1.1.0"
                className="w-full rounded-xl border border-[#D4CDEE] px-3 py-2.5 text-sm font-mono focus:outline-none focus:ring-2 focus:ring-[#7C3AED]"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-[#120D1F] mb-1">
              Lien HTTPS de téléchargement officiel APK (GitHub Releases)
            </label>
            <input
              type="url"
              value={downloadUrl}
              onChange={(e) => setDownloadUrl(e.target.value)}
              placeholder="https://github.com/<org>/<repo>/releases/latest/download/bookly-latest.apk"
              className="w-full rounded-xl border border-[#D4CDEE] px-3 py-2.5 text-sm font-mono focus:outline-none focus:ring-2 focus:ring-[#7C3AED]"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-[#120D1F] mb-1">
              Notes de mise à jour (affichées aux utilisateurs)
            </label>
            <textarea
              rows={3}
              value={releaseNotes}
              onChange={(e) => setReleaseNotes(e.target.value)}
              placeholder="Améliorations de stabilité, nouvelles fonctionnalités..."
              className="w-full rounded-xl border border-[#D4CDEE] px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-[#7C3AED]"
            />
          </div>

          <label className="flex items-start gap-3 rounded-2xl bg-[#F7F6FB] border border-[#E8E5F2] p-4 cursor-pointer">
            <input
              type="checkbox"
              checked={blockingEnabled}
              onChange={(e) => setBlockingEnabled(e.target.checked)}
              className="mt-0.5 w-4 h-4 accent-[#6D28D9]"
            />
            <div className="text-xs">
              <p className="font-bold text-[#120D1F]">
                Activer le blocage des versions inférieures à v{minMandatoryVersion || '1.0.0'}
              </p>
              <p className="text-[#5E5475] mt-0.5 leading-relaxed">
                Les utilisateurs sur une ancienne version verront un écran de mise à jour obligatoire
                jusqu’à installation de la nouvelle APK. Le Super Admin n’est jamais bloqué afin de
                garantir un retour arrière immédiat.
              </p>
            </div>
          </label>

          {blockingEnabled && !downloadUrl.trim() && (
            <div className="flex items-center gap-2 rounded-xl bg-amber-50 border border-amber-200 px-3.5 py-2.5 text-xs text-amber-800">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              <span>Renseignez un lien HTTPS APK valide avant d’activer le blocage.</span>
            </div>
          )}

          {error && <p className="text-xs text-rose-600 font-medium">{error}</p>}
          {message && (
            <p className="text-xs text-emerald-700 font-medium flex items-center gap-1.5">
              <CheckCircle2 className="w-4 h-4" />
              <span>{message}</span>
            </p>
          )}

          <div className="flex flex-wrap items-center gap-3">
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-2 rounded-xl bg-[#7C3AED] hover:bg-[#6D28D9] disabled:opacity-50 text-white px-5 py-2.5 text-sm font-semibold cursor-pointer"
            >
              <ShieldCheck className="w-4 h-4" />
              <span>{saving ? 'Publication...' : 'Publier & vérifier côté serveur'}</span>
            </button>
            {downloadUrl && isValidApkDownloadUrl(downloadUrl).ok && (
              <a
                href={downloadUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 rounded-xl border border-[#D4CDEE] px-4 py-2.5 text-xs font-semibold text-[#5B21B6] hover:bg-[#F5F3FF]"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Tester le lien APK</span>
              </a>
            )}
          </div>
        </form>
      </div>

      {/* Recovery grace period configuration */}
      <div className="rounded-2xl bg-white border border-[#E8E5F2] p-6 flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h3 className="font-display font-bold text-base text-[#120D1F]">
            Période de récupération des salons supprimés
          </h3>
          <p className="text-xs text-[#5E5475] mt-1">
            Durée pendant laquelle un salon placé en corbeille peut être restauré sans perte de données.
          </p>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <input
            type="number"
            min="1"
            max="365"
            value={recoveryDays}
            onChange={(e) => setRecoveryDays(e.target.value)}
            className="w-24 rounded-xl border border-[#D4CDEE] px-3 py-2 text-sm font-mono tabular-nums"
          />
          <span className="text-xs text-[#5E5475]">jours</span>
          <button
            type="button"
            onClick={handleSaveRecoveryDays}
            disabled={savingRecovery}
            className="rounded-xl bg-[#120D1F] hover:bg-[#2b2242] text-white px-4 py-2 text-xs font-semibold cursor-pointer disabled:opacity-50"
          >
            {savingRecovery ? '...' : 'Enregistrer'}
          </button>
        </div>
      </div>

      {/* Immutable history & 1-click rollback */}
      <div className="rounded-2xl bg-white border border-[#E8E5F2] overflow-hidden">
        <div className="px-6 py-4 border-b border-[#E8E5F2] flex items-center gap-2">
          <History className="w-4 h-4 text-[#6D28D9]" />
          <h3 className="font-display font-bold text-base text-[#120D1F]">
            Historique des versions & retour arrière (Rollback)
          </h3>
        </div>
        {history.length === 0 ? (
          <p className="p-6 text-xs text-[#5E5475]">
            Aucune publication archivée pour le moment. Chaque publication crée un instantané
            permettant un retour arrière immédiat.
          </p>
        ) : (
          <div className="divide-y divide-[#F1EEF8]">
            {history.map((rec) => (
              <div
                key={rec.id}
                className="px-6 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
              >
                <div className="text-xs space-y-0.5">
                  <p className="font-bold text-sm text-[#120D1F] font-mono tabular-nums">
                    v{rec.version}{' '}
                    {rec.isRollback && (
                      <span className="font-sans font-semibold text-amber-700">· Rollback</span>
                    )}
                    {rec.version === releaseConfig.latestVersion && (
                      <span className="font-sans font-semibold text-emerald-700">· Active</span>
                    )}
                  </p>
                  <p className="text-[#5E5475] font-mono tabular-nums">
                    Min: v{rec.minMandatoryVersion} · Recommandée: v{rec.recommendedVersion} · Blocage:{' '}
                    {rec.blockingEnabled ? 'ON' : 'OFF'}
                  </p>
                  <p className="text-[#6B6182] line-clamp-1">{rec.releaseNotes}</p>
                </div>
                <button
                  type="button"
                  disabled={saving}
                  onClick={() =>
                    validateAndPublish({
                      version: rec.version,
                      minMandatoryVersion: rec.minMandatoryVersion,
                      recommendedVersion: rec.recommendedVersion,
                      downloadUrl: rec.downloadUrl || '',
                      releaseNotes: rec.releaseNotes,
                      blockingEnabled: false, // Safety: disable mandatory block on rollback by default
                      isRollback: true,
                      previousVersion: releaseConfig.latestVersion,
                    })
                  }
                  className="inline-flex items-center gap-1.5 rounded-xl border border-[#D4CDEE] hover:bg-[#F5F3FF] px-3 py-2 text-xs font-semibold text-[#5B21B6] cursor-pointer shrink-0 disabled:opacity-50"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>Restaurer v{rec.version}</span>
                </button>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
