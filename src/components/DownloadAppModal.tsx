import React, { useMemo, useState } from 'react';
import {
  CheckCircle2,
  Download,
  ExternalLink,
  Monitor,
  Phone,
  QrCode,
  ShieldCheck,
  Smartphone,
  X,
} from 'lucide-react';
import { QRCodeSVG } from 'qrcode.react';
import {
  detectClientPlatform,
  isValidApkDownloadUrl,
  type AppReleaseConfig,
  type ClientPlatform,
} from '../lib/appVersion';
import { usePWAInstall } from '../hooks/usePWAInstall';

interface DownloadAppModalProps {
  open: boolean;
  onClose: () => void;
  releaseConfig: AppReleaseConfig;
}

export const DownloadAppModal: React.FC<DownloadAppModalProps> = ({
  open,
  onClose,
  releaseConfig,
}) => {
  const detectedPlatform = useMemo(() => detectClientPlatform(), []);
  const [selectedTab, setSelectedTab] = useState<ClientPlatform>(detectedPlatform);
  const { isInstallable, install } = usePWAInstall();

  if (!open) return null;

  const apkCheck = releaseConfig.downloadUrl
    ? isValidApkDownloadUrl(releaseConfig.downloadUrl)
    : ({ ok: false, error: 'Lien APK non encore publié.' } as const);

  const webAppUrl = typeof window !== 'undefined' ? window.location.origin : '';

  const benefits = [
    {
      icon: <QrCode className="w-4 h-4 text-[#7C3AED] shrink-0" />,
      title: 'Tickets QR code instantanés',
      desc: 'Vos réservations toujours accessibles hors ligne à l’arrivée au salon.',
    },
    {
      icon: <Phone className="w-4 h-4 text-[#7C3AED] shrink-0" />,
      title: 'Bookly Call intégré (100 % Internet)',
      desc: 'Appelez directement votre salon sans forfait GSM ni frais cachés.',
    },
    {
      icon: <ShieldCheck className="w-4 h-4 text-[#7C3AED] shrink-0" />,
      title: 'Rappels automatiques & sécurité',
      desc: 'Notifications avant chaque rendez-vous et compte synchronisé.',
    },
  ];

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#0B0714]/75 backdrop-blur-sm p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="download-app-title"
      onClick={onClose}
    >
      <div
        className="w-full max-w-lg rounded-3xl bg-white border border-[#E8E5F2] shadow-2xl overflow-hidden max-h-[92vh] flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="bg-[#0B0714] px-6 py-5 text-white flex items-start justify-between gap-4">
          <div>
            <p className="text-xs text-[#C4B5FD] font-medium">
              Application officielle · Version {releaseConfig.latestVersion}
            </p>
            <h2 id="download-app-title" className="font-display font-extrabold text-xl mt-1">
              Télécharger Bookly
            </h2>
            <p className="text-xs text-white/70 mt-1">
              Réservez intelligemment. Arrivez sans attendre.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-xl text-white/70 hover:text-white hover:bg-white/10 transition-colors cursor-pointer shrink-0"
            aria-label="Fermer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-6 overflow-y-auto space-y-5">
          {/* Benefits list */}
          <div className="space-y-3">
            {benefits.map((b) => (
              <div key={b.title} className="flex items-start gap-3">
                <div className="w-8 h-8 rounded-xl bg-[#F5F3FF] flex items-center justify-center shrink-0 mt-0.5">
                  {b.icon}
                </div>
                <div>
                  <p className="text-sm font-semibold text-[#120D1F]">{b.title}</p>
                  <p className="text-xs text-[#5E5475] leading-relaxed">{b.desc}</p>
                </div>
              </div>
            ))}
          </div>

          {/* Device selector tabs */}
          <div className="flex items-center gap-1 p-1 rounded-xl bg-[#F5F3FF]" role="tablist">
            {(
              [
                { id: 'android', label: 'Android', icon: <Smartphone className="w-3.5 h-3.5" /> },
                { id: 'ios', label: 'iPhone / iPad', icon: <Smartphone className="w-3.5 h-3.5" /> },
                { id: 'desktop', label: 'Ordinateur', icon: <Monitor className="w-3.5 h-3.5" /> },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={selectedTab === tab.id}
                onClick={() => setSelectedTab(tab.id)}
                className={`flex-1 inline-flex items-center justify-center gap-1.5 rounded-lg px-3 py-2 text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                  selectedTab === tab.id
                    ? 'bg-white text-[#120D1F] shadow-sm'
                    : 'text-[#5E5475] hover:text-[#120D1F]'
                }`}
              >
                {tab.icon}
                <span>{tab.label}</span>
              </button>
            ))}
          </div>

          {/* Android panel — offers official signed APK ONLY on Android/Desktop */}
          {selectedTab === 'android' && (
            <div className="rounded-2xl bg-[#F7F6FB] border border-[#E8E5F2] p-4 space-y-3">
              <div className="flex items-center justify-between gap-2 text-xs text-[#5E5475]">
                <span className="font-semibold text-[#120D1F]">APK Android officiel</span>
                <span className="font-mono tabular-nums">v{releaseConfig.latestVersion}</span>
              </div>

              {apkCheck.ok ? (
                <a
                  href={apkCheck.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-[#7C3AED] hover:bg-[#6D28D9] text-white font-semibold py-3 px-4 text-sm transition-colors"
                >
                  <Download className="w-4 h-4" />
                  <span>Télécharger l’APK Android (v{releaseConfig.latestVersion})</span>
                  <ExternalLink className="w-3.5 h-3.5 opacity-80" />
                </a>
              ) : (
                <div className="rounded-xl bg-amber-50 border border-amber-200 px-3.5 py-2.5 text-xs text-amber-800 space-y-1">
                  <p className="font-semibold">Publication APK en cours de configuration</p>
                  <p>
                    Dès que le Super Admin publie le lien officiel GitHub Releases, le bouton de
                    téléchargement direct apparaît ici. Vous pouvez déjà installer la version web PWA :
                  </p>
                </div>
              )}

              {isInstallable && (
                <button
                  type="button"
                  onClick={install}
                  className="w-full inline-flex items-center justify-center gap-2 rounded-xl border border-[#D4CDEE] bg-white hover:bg-[#F5F3FF] text-[#120D1F] font-semibold py-2.5 px-4 text-xs transition-colors cursor-pointer"
                >
                  <CheckCircle2 className="w-4 h-4 text-[#6D28D9]" />
                  <span>Installer la version web rapide (PWA)</span>
                </button>
              )}

              <ol className="text-xs text-[#4A4260] space-y-1.5 list-decimal list-inside pt-1">
                <li>Appuyez sur le bouton de téléchargement ci-dessus.</li>
                <li>Ouvrez le fichier <strong>.apk</strong> téléchargé.</li>
                <li>Autorisez l’installation depuis votre navigateur si Android le demande.</li>
                <li>Connectez-vous : vos réservations et données sont conservées.</li>
              </ol>
              <p className="text-[11px] text-[#6B6182]">
                Pour votre sécurité, Android demande toujours votre confirmation avant d’installer
                ou de mettre à jour une application.
              </p>
            </div>
          )}

          {/* iOS panel — NEVER offers an Android APK */}
          {selectedTab === 'ios' && (
            <div className="rounded-2xl bg-[#F7F6FB] border border-[#E8E5F2] p-4 space-y-3">
              <p className="text-sm font-semibold text-[#120D1F]">Installer Bookly sur iPhone / iPad</p>
              <p className="text-xs text-[#5E5475] leading-relaxed">
                Les fichiers APK Android ne sont pas compatibles avec iPhone et iPad. Installez
                Bookly gratuitement depuis <strong>Safari</strong> pour profiter de l’expérience plein écran :
              </p>
              <ol className="text-xs text-[#4A4260] space-y-2 list-decimal list-inside">
                <li>Ouvrez <strong>Bookly</strong> dans <strong>Safari</strong>.</li>
                <li>Appuyez sur l’icône <strong>Partager</strong> en bas de l’écran.</li>
                <li>Choisissez <strong>Sur l’écran d’accueil</strong>.</li>
                <li>Validez en appuyant sur <strong>Ajouter</strong>.</li>
              </ol>
            </div>
          )}

          {/* Desktop panel — QR code + optional APK / PWA install */}
          {selectedTab === 'desktop' && (
            <div className="rounded-2xl bg-[#F7F6FB] border border-[#E8E5F2] p-4 space-y-4">
              <div className="flex flex-col sm:flex-row items-center gap-4">
                {webAppUrl && (
                  <div className="rounded-2xl bg-white p-3 border border-[#E8E5F2] shrink-0">
                    <QRCodeSVG
                      value={apkCheck.ok ? apkCheck.url : webAppUrl}
                      size={104}
                      level="M"
                      includeMargin={false}
                    />
                  </div>
                )}
                <div className="space-y-1.5 text-center sm:text-left">
                  <p className="text-sm font-semibold text-[#120D1F]">Scannez avec votre téléphone</p>
                  <p className="text-xs text-[#5E5475] leading-relaxed">
                    {apkCheck.ok
                      ? 'Scannez ce QR code depuis Android pour télécharger directement le dernier APK officiel Bookly.'
                      : 'Scannez ce QR code pour ouvrir Bookly sur votre mobile et l’ajouter à votre écran d’accueil.'}
                  </p>
                  {apkCheck.ok && (
                    <a
                      href={apkCheck.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#6D28D9] hover:text-[#5B21B6] pt-1"
                    >
                      <Download className="w-3.5 h-3.5" />
                      <span>Télécharger l’APK pour Android (v{releaseConfig.latestVersion})</span>
                    </a>
                  )}
                </div>
              </div>
              {isInstallable && (
                <button
                  type="button"
                  onClick={install}
                  className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-[#7C3AED] hover:bg-[#6D28D9] text-white font-semibold py-2.5 px-4 text-xs transition-colors cursor-pointer"
                >
                  <Download className="w-4 h-4" />
                  <span>Installer Bookly sur cet ordinateur</span>
                </button>
              )}
            </div>
          )}

          {releaseConfig.releaseNotes && (
            <div className="pt-3 border-t border-[#E8E5F2]">
              <p className="text-xs font-semibold text-[#120D1F] mb-1">
                Nouveautés (v{releaseConfig.latestVersion})
              </p>
              <p className="text-xs text-[#5E5475] leading-relaxed whitespace-pre-line">
                {releaseConfig.releaseNotes}
              </p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

interface DownloadAppButtonProps {
  tone?: 'dark' | 'light';
  onClick: () => void;
  compact?: boolean;
}

export const DownloadAppButton: React.FC<DownloadAppButtonProps> = ({
  tone = 'light',
  onClick,
  compact = false,
}) => {
  const styleClass =
    tone === 'dark'
      ? 'bg-white/10 hover:bg-white/18 text-white border border-white/20'
      : 'bg-[#F5F3FF] hover:bg-[#EDE9FE] text-[#5B21B6] border border-[#DDD6FE]';

  return (
    <button
      type="button"
      onClick={onClick}
      className={`inline-flex items-center gap-1.5 rounded-xl font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
        compact ? 'px-3 py-1.5 text-xs' : 'px-3.5 py-2 text-xs sm:text-sm'
      } ${styleClass}`}
    >
      <Download className="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0" />
      <span className="hidden lg:inline">Télécharger l’application</span>
      <span className="lg:hidden">Télécharger l’app</span>
    </button>
  );
};
