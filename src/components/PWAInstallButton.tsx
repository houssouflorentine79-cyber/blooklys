import React, { useState } from 'react';
import { Download, Smartphone, WifiOff, X } from 'lucide-react';
import { usePWAInstall, useOnlineStatus } from '../hooks/usePWAInstall';

interface PWAInstallButtonProps {
  compact?: boolean;
  tone?: 'dark' | 'light';
}

export const PWAInstallButton: React.FC<PWAInstallButtonProps> = ({
  compact = false,
  tone = 'light',
}) => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  if (isInstalled) return null;

  const btnStyle =
    tone === 'dark'
      ? 'border border-white/15 bg-white/10 text-white hover:bg-white/20'
      : 'border border-[#E8E5F2] bg-white text-[#120D1F] hover:bg-[#F5F3FF]';

  if (isInstallable) {
    return (
      <button
        type="button"
        onClick={install}
        className={`inline-flex items-center gap-2 rounded-xl font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
          compact ? 'px-3 py-1.5 text-xs' : 'px-4 py-2 text-sm'
        } ${btnStyle}`}
      >
        <Download className="w-4 h-4 text-[#7C3AED]" />
        <span>Installer l’app</span>
      </button>
    );
  }

  if (isIOS) {
    return (
      <>
        <button
          type="button"
          onClick={() => setShowIOSGuide(true)}
          className={`inline-flex items-center gap-2 rounded-xl font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer min-h-[40px] ${
            compact ? 'px-3 py-1.5 text-xs' : 'px-4 py-2 text-sm'
          } ${btnStyle}`}
        >
          <Smartphone className="w-4 h-4 text-[#7C3AED]" />
          <span>Installer</span>
        </button>
        {showIOSGuide && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4">
            <div className="w-full max-w-sm rounded-2xl bg-white p-6 shadow-2xl border border-[#E8E5F2]">
              <div className="flex items-center justify-between mb-3">
                <h3 className="font-display font-bold text-lg text-[#120D1F]">Installer BOOKLY sur iPhone / iPad</h3>
                <button
                  type="button"
                  onClick={() => setShowIOSGuide(false)}
                  className="p-1.5 rounded-lg hover:bg-[#F5F3FF] text-[#5E5475] cursor-pointer"
                  aria-label="Fermer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
              <ol className="space-y-2.5 text-sm text-[#4A4260] list-decimal list-inside">
                <li>Ouvrez BOOKLY dans <strong>Safari</strong>.</li>
                <li>Appuyez sur le bouton <strong>Partager</strong> en bas de l’écran.</li>
                <li>Faites défiler et choisissez <strong>Sur l’écran d’accueil</strong>.</li>
                <li>Confirmez en appuyant sur <strong>Ajouter</strong>.</li>
              </ol>
              <button
                type="button"
                onClick={() => setShowIOSGuide(false)}
                className="mt-5 w-full rounded-xl bg-[#6D28D9] py-3 text-sm font-semibold text-white hover:bg-[#5B21B6] transition-colors cursor-pointer"
              >
                Compris
              </button>
            </div>
          </div>
        )}
      </>
    );
  }

  return (
    <>
      <button
        type="button"
        onClick={() => setShowIOSGuide(true)}
        className={`inline-flex items-center gap-2 rounded-xl font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer min-h-[40px] ${
          compact ? 'px-3 py-1.5 text-xs' : 'px-4 py-2 text-sm'
        } ${btnStyle}`}
      >
        <Smartphone className="w-4 h-4 text-[#7C3AED]" />
        <span>Installer</span>
      </button>
      {showIOSGuide && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4">
          <div className="w-full max-w-sm rounded-2xl bg-white p-6 shadow-2xl border border-[#E8E5F2]">
            <div className="flex items-center justify-between mb-3">
              <h3 className="font-display font-bold text-lg text-[#120D1F]">Installer BOOKLY</h3>
              <button
                type="button"
                onClick={() => setShowIOSGuide(false)}
                className="p-1.5 rounded-lg hover:bg-[#F5F3FF] text-[#5E5475] cursor-pointer"
                aria-label="Fermer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="space-y-3 text-sm text-[#4A4260]">
              <p><strong>Android (Chrome) :</strong> ouvrez le menu ⋮ puis appuyez sur <strong>Installer l’application</strong> ou <strong>Ajouter à l’écran d’accueil</strong>.</p>
              <p><strong>Samsung Internet :</strong> ouvrez le menu ≡ → <strong>Ajouter la page à</strong> → <strong>Écran d’accueil</strong>.</p>
              <p><strong>iPhone / iPad (Safari) :</strong> appuyez sur <strong>Partager</strong> → <strong>Sur l’écran d’accueil</strong>.</p>
            </div>
            <button
              type="button"
              onClick={() => setShowIOSGuide(false)}
              className="mt-5 w-full rounded-xl bg-[#6D28D9] py-3 text-sm font-semibold text-white hover:bg-[#5B21B6] transition-colors cursor-pointer"
            >
              Compris
            </button>
          </div>
        </div>
      )}
    </>
  );
};

export const OfflineIndicator: React.FC = () => {
  const isOnline = useOnlineStatus();
  if (isOnline) return null;

  return (
    <div className="fixed bottom-4 left-4 z-50 flex items-center gap-2 rounded-xl bg-[#120D1F] border border-amber-400/40 px-4 py-2.5 text-xs font-medium text-white shadow-xl">
      <WifiOff className="w-4 h-4 text-amber-400 shrink-0" />
      <span>Mode hors ligne — Pages statiques en cache. Les réservations nécessitent une connexion.</span>
    </div>
  );
};
