import React from 'react';
import { CalendarCheck2, CheckCircle2, X } from 'lucide-react';
import { BooklyLogo } from './BooklyLogo';

interface Phase2PopupProps {
  open: boolean;
  priceEur: number;
  months: number;
  trialDays: number;
  loading?: boolean;
  message?: string | null;
  onClose: () => void;
  onSubscribe: () => void;
  onContinueWithout: () => void;
}

export const Phase2Popup: React.FC<Phase2PopupProps> = ({
  open,
  priceEur,
  months,
  trialDays,
  loading = false,
  message,
  onClose,
  onSubscribe,
  onContinueWithout,
}) => {
  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#0B0714]/70 backdrop-blur-sm p-4">
      <div className="relative w-full max-w-2xl rounded-3xl bg-white shadow-2xl border border-[#E8E5F2] overflow-hidden">
        <button
          type="button"
          onClick={onClose}
          className="absolute top-4 right-4 z-10 p-2 rounded-xl text-[#5E5475] hover:bg-[#F5F3FF] transition-colors cursor-pointer"
          aria-label="Fermer"
        >
          <X className="w-5 h-5" />
        </button>

        <div className="grid grid-cols-1 md:grid-cols-12 items-stretch">
          <div className="md:col-span-7 p-7 sm:p-8 flex flex-col justify-between">
            <div>
              <BooklyLogo variant="dark" size="md" />
              <h2 className="font-display font-extrabold text-2xl sm:text-3xl text-[#120D1F] mt-5 tracking-tight">
                Nouvelle offre Phase 2
              </h2>
              <p className="text-sm text-[#4A4260] mt-2 leading-relaxed">
                Profitez de l’ensemble des outils professionnels Bookly sans prélèvement automatique surprise.
              </p>

              <div className="mt-5 rounded-2xl bg-gradient-to-br from-[#7C3AED] to-[#5B21B6] p-5 text-white shadow-lg shadow-[#7C3AED]/20">
                <div className="flex items-baseline gap-1.5 tabular-nums">
                  <span className="font-display font-extrabold text-3xl sm:text-4xl">{priceEur} €</span>
                  <span className="text-base font-medium text-white/85">/ {months} mois</span>
                </div>
                <p className="text-xs font-medium text-[#EDE9FE] mt-1">
                  {trialDays} jours d’essai gratuit pour les nouveaux salons · Renouvellement facultatif
                </p>
              </div>

              {message && (
                <div className="mt-4 rounded-xl bg-[#F5F3FF] border border-[#DDD6FE] px-4 py-3 text-xs text-[#4C1D95] leading-relaxed">
                  {message}
                </div>
              )}
            </div>

            <div className="mt-6 flex flex-col gap-2.5">
              <button
                type="button"
                disabled={loading}
                onClick={onSubscribe}
                className="w-full rounded-xl bg-[#6D28D9] hover:bg-[#5B21B6] text-white font-semibold py-3 text-sm transition-colors disabled:opacity-60 cursor-pointer"
              >
                {loading ? 'Vérification...' : 'S’abonner maintenant'}
              </button>
              <button
                type="button"
                onClick={onContinueWithout}
                className="w-full rounded-xl border border-[#D4CDEE] bg-white hover:bg-[#F5F3FF] text-[#3F355C] font-semibold py-3 text-sm transition-colors cursor-pointer"
              >
                Continuer sans abonnement
              </button>
            </div>
          </div>

          <div className="md:col-span-5 bg-gradient-to-b from-[#F5F3FF] to-[#EDE9FE]/70 p-7 flex flex-col items-center justify-center border-t md:border-t-0 md:border-l border-[#E8E5F2]">
            <div className="w-28 h-28 rounded-3xl bg-gradient-to-br from-[#8B5CF6] to-[#5B21B6] flex items-center justify-center shadow-xl shadow-[#7C3AED]/25 mb-6">
              <CalendarCheck2 className="w-14 h-14 text-white" strokeWidth={1.75} />
            </div>
            <ul className="space-y-3 w-full text-sm font-medium text-[#2A2044]">
              <li className="flex items-center gap-2.5">
                <CheckCircle2 className="w-5 h-5 text-[#6D28D9] shrink-0" />
                <span>Plus de visibilité</span>
              </li>
              <li className="flex items-center gap-2.5">
                <CheckCircle2 className="w-5 h-5 text-[#6D28D9] shrink-0" />
                <span>Réservations & tickets QR</span>
              </li>
              <li className="flex items-center gap-2.5">
                <CheckCircle2 className="w-5 h-5 text-[#6D28D9] shrink-0" />
                <span>Rappels automatiques 30 min</span>
              </li>
              <li className="flex items-center gap-2.5">
                <CheckCircle2 className="w-5 h-5 text-[#6D28D9] shrink-0" />
                <span>Données conservées sans suppression</span>
              </li>
            </ul>
          </div>
        </div>
      </div>
    </div>
  );
};
