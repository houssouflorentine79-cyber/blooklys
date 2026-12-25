import React from 'react';
import { Download, ExternalLink, RefreshCw, ShieldAlert } from 'lucide-react';
import { BooklyLogo } from './BooklyLogo';
import { isValidApkDownloadUrl, type AppReleaseConfig } from '../lib/appVersion';

interface ForceUpdateScreenProps {
  installedVersion: string;
  releaseConfig: AppReleaseConfig;
  checking: boolean;
  onRetryCheck: () => void;
}

export const ForceUpdateScreen: React.FC<ForceUpdateScreenProps> = ({
  installedVersion,
  releaseConfig,
  checking,
  onRetryCheck,
}) => {
  const apkCheck = releaseConfig.downloadUrl
    ? isValidApkDownloadUrl(releaseConfig.downloadUrl)
    : ({ ok: false, error: 'Aucun lien de téléchargement valide configuré.' } as const);

  return (
    <div className="min-h-screen bg-[#0B0714] text-white flex items-center justify-center p-4">
      <div className="w-full max-w-md rounded-3xl bg-white text-[#120D1F] p-7 sm:p-8 shadow-2xl space-y-5">
        <div className="flex items-center justify-between">
          <BooklyLogo variant="dark" size="md" />
          <div className="w-10 h-10 rounded-2xl bg-amber-50 text-amber-600 flex items-center justify-center shrink-0">
            <ShieldAlert className="w-5 h-5" />
          </div>
        </div>

        <div>
          <h1 className="font-display font-extrabold text-2xl leading-tight">
            Mise à jour obligatoire
          </h1>
          <p className="text-sm text-[#5E5475] mt-2 leading-relaxed">
            Votre version actuelle de Bookly n’est plus compatible avec les dernières améliorations
            de sécurité. Veuillez installer la nouvelle version pour continuer à utiliser votre compte.
          </p>
        </div>

        <div className="rounded-2xl bg-[#F7F6FB] border border-[#E8E5F2] p-4 grid grid-cols-2 gap-3 text-xs">
          <div>
            <p className="text-[#6B6182]">Version installée</p>
            <p className="font-mono font-bold text-sm text-rose-600 tabular-nums mt-0.5">
              v{installedVersion}
            </p>
          </div>
          <div>
            <p className="text-[#6B6182]">Version requise</p>
            <p className="font-mono font-bold text-sm text-emerald-700 tabular-nums mt-0.5">
              v{releaseConfig.minMandatoryVersion}+
            </p>
          </div>
        </div>

        {releaseConfig.releaseNotes && (
          <div className="space-y-1">
            <p className="text-xs font-semibold text-[#120D1F]">
              Notes de la version {releaseConfig.latestVersion}
            </p>
            <p className="text-xs text-[#5E5475] leading-relaxed whitespace-pre-line max-h-32 overflow-y-auto">
              {releaseConfig.releaseNotes}
            </p>
          </div>
        )}

        {apkCheck.ok ? (
          <a
            href={apkCheck.url}
            target="_blank"
            rel="noopener noreferrer"
            className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-[#7C3AED] hover:bg-[#6D28D9] text-white font-semibold py-3.5 px-4 text-sm transition-colors"
          >
            <Download className="w-4 h-4" />
            <span>Télécharger la mise à jour (v{releaseConfig.latestVersion})</span>
            <ExternalLink className="w-3.5 h-3.5 opacity-80" />
          </a>
        ) : (
          <div className="rounded-xl bg-amber-50 border border-amber-200 px-3.5 py-3 text-xs text-amber-800">
            Le lien officiel de téléchargement est temporairement indisponible. Réessayez dans un
            instant ou contactez le support Bookly.
          </div>
        )}

        <button
          type="button"
          onClick={onRetryCheck}
          disabled={checking}
          className="w-full inline-flex items-center justify-center gap-2 rounded-xl border border-[#D4CDEE] hover:bg-[#F5F3FF] text-[#4A4260] font-semibold py-2.5 px-4 text-xs transition-colors cursor-pointer disabled:opacity-50"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${checking ? 'animate-spin' : ''}`} />
          <span>{checking ? 'Vérification...' : 'Vérifier à nouveau ma version'}</span>
        </button>

        <p className="text-[11px] text-[#6B6182] leading-relaxed text-center">
          Vos réservations, votre compte et vos données sont préservés. Android demandera votre
          autorisation explicite avant l’installation de la nouvelle APK.
        </p>
      </div>
    </div>
  );
};
