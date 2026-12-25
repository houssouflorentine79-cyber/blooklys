import React, { useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Camera,
  CheckCircle2,
  Clock,
  ImagePlus,
  PauseCircle,
  PlayCircle,
  RotateCcw,
  Star,
  Trash2,
  XCircle,
} from 'lucide-react';
import { safeUrl } from '../lib/firebase';
import { compressImageFile } from '../lib/imageUtils';
import {
  computeRecoveryDeadlineIso,
  evaluateSalonCompleteness,
  getRecoveryDaysRemaining,
  isSalonRecoverable,
} from '../lib/salonProfile';
import type { DayHours, Salon } from '../types/bookly';

interface SalonGalleryManagerProps {
  salonId: string;
  galleryUrls: string[];
  coverUrl: string;
  onChange: (nextUrls: string[]) => void;
  onSetCover: (url: string) => void;
}

export const SalonGalleryManager: React.FC<SalonGalleryManagerProps> = ({
  salonId,
  galleryUrls,
  coverUrl,
  onChange,
  onSetCover,
}) => {
  const [urlInput, setUrlInput] = useState('');
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const handleFiles = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    if (files.length === 0) return;
    setError(null);
    setNotice(null);
    setUploading(true);
    try {
      const remaining = Math.max(0, 30 - galleryUrls.length);
      if (remaining === 0) {
        setError('Maximum 30 photos dans la galerie.');
        return;
      }
      const next: string[] = [...galleryUrls];
      for (const file of files.slice(0, remaining)) {
        // Server-side metadata validation before processing (blocks SVG/HTML/traversal)
        const valRes = await fetch('/api/media/validate-upload', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            filename: file.name,
            contentType: file.type,
            sizeBytes: file.size,
            folder: 'galleries',
            salonId,
          }),
        }).catch(() => null);
        if (valRes && !valRes.ok) {
          const d = await valRes.json().catch(() => ({}));
          throw new Error(d.error || `Fichier rejeté : ${file.name}`);
        }
        const compressed = await compressImageFile(file, 480, 0.58);
        next.push(compressed);
      }
      onChange(next.slice(0, 30));
      setNotice(`${Math.min(files.length, remaining)} photo(s) ajoutée(s). Pensez à enregistrer le profil.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur lors de l’ajout des photos.');
    } finally {
      setUploading(false);
      e.target.value = '';
    }
  };

  const handleAddUrl = () => {
    setError(null);
    const cleaned = safeUrl(urlInput.trim());
    if (!cleaned || (!cleaned.startsWith('https://') && !cleaned.startsWith('http://'))) {
      setError('Veuillez saisir une URL HTTPS d’image valide.');
      return;
    }
    if (galleryUrls.length >= 30) {
      setError('Maximum 30 photos dans la galerie.');
      return;
    }
    onChange([...galleryUrls, cleaned]);
    setUrlInput('');
  };

  const move = (idx: number, dir: -1 | 1) => {
    const target = idx + dir;
    if (target < 0 || target >= galleryUrls.length) return;
    const copy = [...galleryUrls];
    const [item] = copy.splice(idx, 1);
    copy.splice(target, 0, item);
    onChange(copy);
  };

  const remove = (idx: number) => {
    onChange(galleryUrls.filter((_, i) => i !== idx));
  };

  return (
    <div className="pt-4 border-t border-[#E8E5F2] space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="font-display font-bold text-sm text-[#120D1F]">
            Galerie de créations ({galleryUrls.length}/30)
          </h3>
          <p className="text-[11px] text-[#5E5475]">
            Minimum 2 photos obligatoires pour apparaître dans les résultats publics.
          </p>
        </div>
        <label className="inline-flex items-center gap-1.5 rounded-xl bg-[#F5F3FF] border border-[#DDD6FE] hover:bg-[#EDE9FE] px-3 py-2 text-xs font-semibold text-[#5B21B6] cursor-pointer">
          <ImagePlus className="w-3.5 h-3.5" />
          <span>{uploading ? 'Traitement...' : 'Ajouter des photos'}</span>
          <input
            type="file"
            multiple
            accept="image/jpeg,image/png,image/webp"
            onChange={handleFiles}
            disabled={uploading}
            className="hidden"
          />
        </label>
      </div>

      <div className="flex gap-2">
        <input
          type="url"
          value={urlInput}
          onChange={(e) => setUrlInput(e.target.value)}
          placeholder="Ou coller une URL HTTPS d’image (Backblaze B2 / CDN)..."
          className="flex-1 rounded-xl border border-[#D4CDEE] px-3 py-2 text-xs focus:outline-none focus:ring-2 focus:ring-[#7C3AED]"
        />
        <button
          type="button"
          onClick={handleAddUrl}
          className="rounded-xl bg-[#120D1F] hover:bg-[#2a2140] text-white px-3.5 py-2 text-xs font-semibold cursor-pointer whitespace-nowrap"
        >
          Ajouter URL
        </button>
      </div>

      {error && <p className="text-xs text-rose-600">{error}</p>}
      {notice && <p className="text-xs text-emerald-700">{notice}</p>}

      {galleryUrls.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-[#D4CDEE] bg-[#F7F6FB] p-6 text-center text-xs text-[#5E5475]">
          <Camera className="w-6 h-6 text-[#A78BFA] mx-auto mb-1.5" />
          Aucune photo de création ajoutée. Importez au moins 2 réalisations.
        </div>
      ) : (
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
          {galleryUrls.map((rawUrl, idx) => {
            const url = safeUrl(rawUrl);
            const isCover = coverUrl === rawUrl;
            return (
              <div
                key={`${idx}-${rawUrl.slice(0, 24)}`}
                className="group relative rounded-2xl overflow-hidden border border-[#E8E5F2] bg-[#F7F6FB]"
              >
                <div className="aspect-[4/3] w-full overflow-hidden bg-[#120D1F]">
                  {url ? (
                    <img
                      src={url}
                      alt={`Réalisation ${idx + 1}`}
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover"
                    />
                  ) : null}
                </div>
                <div className="p-2 flex items-center justify-between gap-1 bg-white">
                  <div className="flex items-center gap-0.5">
                    <button
                      type="button"
                      onClick={() => move(idx, -1)}
                      disabled={idx === 0}
                      aria-label="Déplacer à gauche"
                      className="p-1 rounded-lg hover:bg-[#F5F3FF] text-[#4A4260] disabled:opacity-30 cursor-pointer"
                    >
                      <ArrowLeft className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => move(idx, 1)}
                      disabled={idx === galleryUrls.length - 1}
                      aria-label="Déplacer à droite"
                      className="p-1 rounded-lg hover:bg-[#F5F3FF] text-[#4A4260] disabled:opacity-30 cursor-pointer"
                    >
                      <ArrowRight className="w-3.5 h-3.5" />
                    </button>
                  </div>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => onSetCover(rawUrl)}
                      title="Définir comme photo de couverture"
                      className={`p-1 rounded-lg cursor-pointer ${
                        isCover
                          ? 'bg-amber-100 text-amber-700'
                          : 'hover:bg-[#F5F3FF] text-[#5E5475]'
                      }`}
                    >
                      <Star className={`w-3.5 h-3.5 ${isCover ? 'fill-amber-500' : ''}`} />
                    </button>
                    <button
                      type="button"
                      onClick={() => remove(idx)}
                      title="Retirer de la galerie"
                      className="p-1 rounded-lg hover:bg-rose-50 text-rose-600 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};

interface SalonCompletenessBannerProps {
  salon: Salon;
  activeServiceCount: number;
  draftOverride?: Partial<Salon>;
}

export const SalonCompletenessBanner: React.FC<SalonCompletenessBannerProps> = ({
  salon,
  activeServiceCount,
  draftOverride,
}) => {
  const report = evaluateSalonCompleteness({ ...salon, ...draftOverride }, activeServiceCount);

  return (
    <div
      className={`rounded-2xl border p-4 space-y-3 ${
        report.isComplete
          ? 'bg-emerald-50/70 border-emerald-200'
          : 'bg-amber-50/80 border-amber-200'
      }`}
    >
      <div className="flex items-center justify-between gap-3">
        <div>
          <p className="text-sm font-bold text-[#120D1F]">
            {report.isComplete
              ? 'Profil complet — visible publiquement'
              : 'Profil incomplet — masqué de la recherche publique'}
          </p>
          <p className="text-xs text-[#5E5475] mt-0.5 tabular-nums">
            {report.completedCount}/{report.totalCount} critères validés ({report.percent} %)
          </p>
        </div>
        <div className="w-24 h-2 rounded-full bg-white/80 overflow-hidden shrink-0 border border-black/5">
          <div
            className={`h-full transition-all ${report.isComplete ? 'bg-emerald-600' : 'bg-amber-500'}`}
            style={{ width: `${report.percent}%` }}
          />
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 text-xs">
        {report.items.map((item) => (
          <div key={item.id} className="flex items-start gap-2">
            {item.done ? (
              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0 mt-0.5" />
            ) : (
              <XCircle className="w-3.5 h-3.5 text-amber-600 shrink-0 mt-0.5" />
            )}
            <span className={item.done ? 'text-[#120D1F]' : 'text-amber-900 font-medium'}>
              {item.label}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
};

interface SalonHoursEditorProps {
  hours: DayHours[];
  onChange: (next: DayHours[]) => void;
}

export const SalonHoursEditor: React.FC<SalonHoursEditorProps> = ({ hours, onChange }) => {
  const updateDay = (idx: number, patch: Partial<DayHours>) => {
    const next = hours.map((h, i) => (i === idx ? { ...h, ...patch } : h));
    onChange(next);
  };

  return (
    <div className="pt-4 border-t border-[#E8E5F2] space-y-2.5">
      <div className="flex items-center gap-2">
        <Clock className="w-4 h-4 text-[#6D28D9]" />
        <h3 className="font-display font-bold text-sm text-[#120D1F]">Horaires d’ouverture</h3>
      </div>
      <div className="space-y-2">
        {hours.map((h, idx) => (
          <div
            key={h.day}
            className="grid grid-cols-12 items-center gap-2 rounded-xl bg-[#F7F6FB] border border-[#E8E5F2] px-3 py-2 text-xs"
          >
            <span className="col-span-3 font-semibold text-[#120D1F]">{h.day}</span>
            <label className="col-span-3 flex items-center gap-1.5 text-[#5E5475] cursor-pointer">
              <input
                type="checkbox"
                checked={h.closed}
                onChange={(e) => updateDay(idx, { closed: e.target.checked })}
                className="accent-[#6D28D9]"
              />
              <span>Fermé</span>
            </label>
            {h.closed ? (
              <span className="col-span-6 text-[#6B6182]">Non ouvrable</span>
            ) : (
              <div className="col-span-6 flex items-center gap-1.5">
                <input
                  type="time"
                  value={h.open}
                  onChange={(e) => updateDay(idx, { open: e.target.value })}
                  className="flex-1 rounded-lg border border-[#D4CDEE] bg-white px-2 py-1 font-mono"
                />
                <span className="text-[#5E5475]">–</span>
                <input
                  type="time"
                  value={h.close}
                  onChange={(e) => updateDay(idx, { close: e.target.value })}
                  className="flex-1 rounded-lg border border-[#D4CDEE] bg-white px-2 py-1 font-mono"
                />
              </div>
            )}
          </div>
        ))}
      </div>
    </div>
  );
};

interface SalonLifecycleSectionProps {
  salon: Salon;
  recoveryDays: number;
  actorUid: string;
  onDeactivateToggle: (nextStatus: 'active' | 'inactive') => Promise<void>;
  onSoftDelete: (reason: string, deadlineIso: string) => Promise<void>;
  onRecover: () => Promise<void>;
}

export const SalonLifecycleSection: React.FC<SalonLifecycleSectionProps> = ({
  salon,
  recoveryDays,
  onDeactivateToggle,
  onSoftDelete,
  onRecover,
}) => {
  const [deleteModalOpen, setDeleteModalOpen] = useState(false);
  const [confirmName, setConfirmName] = useState('');
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const isDeleted = salon.status === 'deleted';
  const isInactive = salon.status === 'inactive';
  const isSuspended = salon.status === 'suspended';
  const recoverable = isSalonRecoverable(salon);
  const daysLeft = getRecoveryDaysRemaining(salon);

  const handleTogglePause = async () => {
    setBusy(true);
    setError(null);
    try {
      await onDeactivateToggle(isInactive ? 'active' : 'inactive');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Action impossible.');
    } finally {
      setBusy(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (confirmName.trim().toLowerCase() !== salon.name.trim().toLowerCase()) {
      setError('Veuillez saisir le nom exact du salon pour confirmer.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await onSoftDelete(reason.trim().slice(0, 300), computeRecoveryDeadlineIso(recoveryDays));
      setDeleteModalOpen(false);
      setConfirmName('');
      setReason('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Suppression impossible.');
    } finally {
      setBusy(false);
    }
  };

  const handleRecoverClick = async () => {
    setBusy(true);
    setError(null);
    try {
      await onRecover();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Récupération impossible.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="rounded-2xl bg-white border border-[#E8E5F2] p-6 space-y-4 max-w-2xl">
      <div>
        <h3 className="font-display font-bold text-base text-[#120D1F]">
          Visibilité, désactivation & suppression sécurisée
        </h3>
        <p className="text-xs text-[#5E5475] mt-1 leading-relaxed">
          Vos réservations et historiques restent toujours préservés. Une suppression place le salon
          en corbeille récupérable pendant <strong>{recoveryDays} jours</strong>.
        </p>
      </div>

      {isSuspended && (
        <div className="rounded-xl bg-rose-50 border border-rose-200 p-3.5 text-xs text-rose-800">
          Ce salon est actuellement suspendu par l’administration Bookly. Contactez le support pour réactivation.
        </div>
      )}

      {isDeleted && (
        <div className="rounded-xl bg-amber-50 border border-amber-200 p-4 space-y-2.5 text-xs text-amber-900">
          <div className="flex items-start gap-2">
            <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
            <div>
              <p className="font-bold">Salon placé en corbeille (masqué publiquement)</p>
              <p className="mt-0.5">
                {recoverable
                  ? `Vous pouvez restaurer intégralement ce salon sous ${daysLeft} jour(s). Les réservations et historiques existants sont conservés.`
                  : 'La période de récupération est dépassée. Contactez le Super Admin pour toute demande.'}
              </p>
            </div>
          </div>
          {recoverable && (
            <button
              type="button"
              onClick={handleRecoverClick}
              disabled={busy}
              className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white px-4 py-2 text-xs font-semibold cursor-pointer disabled:opacity-50"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Restaurer mon salon</span>
            </button>
          )}
        </div>
      )}

      {!isDeleted && !isSuspended && (
        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={handleTogglePause}
            disabled={busy}
            className={`inline-flex items-center gap-2 rounded-xl px-4 py-2.5 text-xs font-semibold transition-colors cursor-pointer disabled:opacity-50 ${
              isInactive
                ? 'bg-emerald-600 hover:bg-emerald-700 text-white'
                : 'bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-200'
            }`}
          >
            {isInactive ? (
              <>
                <PlayCircle className="w-4 h-4" />
                <span>Réactiver mon salon</span>
              </>
            ) : (
              <>
                <PauseCircle className="w-4 h-4" />
                <span>Désactiver temporairement</span>
              </>
            )}
          </button>

          <button
            type="button"
            onClick={() => {
              setError(null);
              setDeleteModalOpen(true);
            }}
            className="inline-flex items-center gap-2 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 px-4 py-2.5 text-xs font-semibold transition-colors cursor-pointer"
          >
            <Trash2 className="w-4 h-4" />
            <span>Supprimer mon salon</span>
          </button>
        </div>
      )}

      {error && <p className="text-xs text-rose-600">{error}</p>}

      {deleteModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#0B0714]/75 backdrop-blur-sm p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-md rounded-3xl bg-white p-6 shadow-2xl border border-[#E8E5F2] space-y-4">
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-2xl bg-rose-50 text-rose-600 flex items-center justify-center shrink-0">
                <AlertTriangle className="w-5 h-5" />
              </div>
              <div>
                <h3 className="font-display font-bold text-lg text-[#120D1F]">
                  Confirmer la suppression
                </h3>
                <p className="text-xs text-[#5E5475] mt-1 leading-relaxed">
                  Le salon sera immédiatement masqué de la recherche publique. Toutes vos
                  réservations et historiques sont préservés. Vous disposerez de{' '}
                  <strong>{recoveryDays} jours</strong> pour le restaurer avant suppression définitive
                  par l’administration.
                </p>
              </div>
            </div>

            <div className="space-y-3 text-xs">
              <div>
                <label className="block font-semibold text-[#120D1F] mb-1">
                  Saisissez « {salon.name} » pour confirmer *
                </label>
                <input
                  value={confirmName}
                  onChange={(e) => setConfirmName(e.target.value)}
                  placeholder={salon.name}
                  className="w-full rounded-xl border border-[#D4CDEE] px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-rose-500"
                />
              </div>
              <div>
                <label className="block font-semibold text-[#120D1F] mb-1">
                  Motif (optionnel)
                </label>
                <input
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  placeholder="Fermeture temporaire, changement d’activité..."
                  className="w-full rounded-xl border border-[#D4CDEE] px-3 py-2.5 text-sm"
                />
              </div>
            </div>

            {error && <p className="text-xs text-rose-600">{error}</p>}

            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => {
                  setDeleteModalOpen(false);
                  setConfirmName('');
                  setError(null);
                }}
                className="rounded-xl border border-[#D4CDEE] px-4 py-2 text-xs font-semibold text-[#4A4260] hover:bg-[#F5F3FF] cursor-pointer"
              >
                Annuler
              </button>
              <button
                type="button"
                onClick={handleConfirmDelete}
                disabled={busy || confirmName.trim().toLowerCase() !== salon.name.trim().toLowerCase()}
                className="rounded-xl bg-rose-600 hover:bg-rose-700 disabled:opacity-40 text-white px-4 py-2 text-xs font-semibold cursor-pointer"
              >
                {busy ? 'Suppression...' : 'Placer en corbeille'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
