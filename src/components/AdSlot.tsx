import React, { useEffect, useRef, useState } from 'react';
import { ArrowRight, ExternalLink, X } from 'lucide-react';
import { doc, updateDoc, increment } from 'firebase/firestore';
import { db, safeUrl } from '../lib/firebase';
import type { AdPage, AdPlacement, Advertisement } from '../types/bookly';

interface AdSlotProps {
  ads: Advertisement[];
  page: AdPage;
  placement: AdPlacement;
  dismissible?: boolean;
  className?: string;
}

function isWithinDates(ad: Advertisement): boolean {
  const today = new Date().toISOString().slice(0, 10);
  if (ad.startDate && ad.startDate > today) return false;
  if (ad.endDate && ad.endDate < today) return false;
  return true;
}

export const AdSlot: React.FC<AdSlotProps> = ({
  ads,
  page,
  placement,
  dismissible = false,
  className = '',
}) => {
  const [dismissedIds, setDismissedIds] = useState<string[]>([]);
  const trackedRef = useRef<Set<string>>(new Set());

  const matching = ads.filter(
    (ad) =>
      ad.active &&
      ad.placement === placement &&
      (!ad.pages || ad.pages.length === 0 || ad.pages.includes(page)) &&
      isWithinDates(ad) &&
      !dismissedIds.includes(ad.id),
  );

  const activeAd = matching[0];

  useEffect(() => {
    if (!activeAd || trackedRef.current.has(activeAd.id)) return;
    trackedRef.current.add(activeAd.id);
    // Best-effort atomic impression increment
    updateDoc(doc(db, 'ads', activeAd.id), {
      impressions: increment(1),
    }).catch(() => {
      // Non-blocking analytics
    });
  }, [activeAd?.id]);

  if (!activeAd) return null;

  const handleClick = () => {
    updateDoc(doc(db, 'ads', activeAd.id), {
      clicks: increment(1),
    }).catch(() => {
      // Non-blocking
    });
  };

  const target = safeUrl(activeAd.targetUrl);
  const img = safeUrl(activeAd.imageUrl);

  // Sandboxed third-party HTML/JS ad code (NO allow-same-origin!)
  if (activeAd.adType === 'code' && activeAd.safeEmbedCode) {
    const srcDoc = `<!doctype html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>html,body{margin:0;padding:0;overflow:hidden;font-family:sans-serif;display:flex;align-items:center;justify-content:center;min-height:100%;background:transparent;}</style></head><body>${activeAd.safeEmbedCode}</body></html>`;
    return (
      <div className={`relative rounded-2xl border border-[#E8E5F2] bg-[#F7F6FB] overflow-hidden ${className}`}>
        <div className="flex items-center justify-between px-3 py-1.5 bg-white/80 border-b border-[#E8E5F2]">
          <span className="text-[11px] font-medium text-[#5E5475]">
            Publicité · {activeAd.sponsorName}
          </span>
          {dismissible && (
            <button
              type="button"
              onClick={() => setDismissedIds((prev) => [...prev, activeAd.id])}
              className="p-0.5 rounded hover:bg-[#EFEBF9] text-[#5E5475] cursor-pointer"
              aria-label="Masquer la publicité"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
        <iframe
          title={`Publicité ${activeAd.sponsorName}`}
          srcDoc={srcDoc}
          sandbox="allow-scripts"
          className="w-full h-24 sm:h-28 border-0 block"
          loading="lazy"
          referrerPolicy="no-referrer"
        />
      </div>
    );
  }

  // Sidebar compact ad card (matches Salon Profile mockup right column)
  if (placement === 'sidebar') {
    return (
      <div className={`relative rounded-2xl border border-[#E8E5F2] bg-[#F5F3FF] overflow-hidden ${className}`}>
        <div className="p-5 flex flex-col justify-between gap-4">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-semibold tracking-wide text-[#5B21B6]">
              Sponsorisé
            </span>
            {dismissible && (
              <button
                type="button"
                onClick={() => setDismissedIds((prev) => [...prev, activeAd.id])}
                className="p-1 rounded-lg hover:bg-white text-[#5E5475] cursor-pointer"
                aria-label="Fermer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
          {img && (
            <img
              src={img}
              alt={activeAd.title}
              referrerPolicy="no-referrer"
              className="w-full h-32 object-cover rounded-xl"
            />
          )}
          <div>
            <p className="text-xs font-semibold text-[#5E5475]">{activeAd.sponsorName}</p>
            <h4 className="font-display font-bold text-base text-[#120D1F] mt-0.5 leading-snug">
              {activeAd.title}
            </h4>
            {activeAd.description && (
              <p className="text-xs text-[#4A4260] mt-1 line-clamp-2">{activeAd.description}</p>
            )}
          </div>
          {target && (
            <a
              href={target}
              target="_blank"
              rel="noopener noreferrer sponsored"
              onClick={handleClick}
              className="inline-flex items-center justify-center gap-1.5 w-full rounded-xl bg-[#120D1F] text-white text-xs font-semibold py-2.5 px-4 hover:bg-[#2A2044] transition-colors whitespace-nowrap"
            >
              <span>Découvrir</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </a>
          )}
        </div>
      </div>
    );
  }

  // Sleek horizontal dark banner ad (matches Accueil / Espace Client / Salon Dashboard mockup)
  return (
    <div
      className={`relative rounded-2xl bg-gradient-to-r from-[#0B0714] via-[#1B1233] to-[#0B0714] border border-white/10 overflow-hidden shadow-lg ${className}`}
    >
      <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_right,rgba(124,58,237,0.28),transparent_65%)] pointer-events-none" />
      <div className="relative flex flex-col sm:flex-row sm:items-center justify-between gap-4 px-5 py-4 sm:px-6 sm:py-5">
        <div className="flex items-center gap-4 min-w-0">
          {img && (
            <img
              src={img}
              alt={activeAd.sponsorName}
              referrerPolicy="no-referrer"
              className="w-16 h-16 sm:w-20 sm:h-16 rounded-xl object-cover border border-white/10 shrink-0 hidden xs:block"
            />
          )}
          <div className="min-w-0">
            <div className="flex items-center gap-2 text-[11px] font-medium text-[#C4B5FD]">
              <span>Publicité</span>
              <span aria-hidden="true">·</span>
              <span className="truncate">{activeAd.sponsorName}</span>
            </div>
            <p className="font-display font-bold text-white text-base sm:text-lg leading-tight mt-0.5 truncate">
              {activeAd.title}
            </p>
            {activeAd.description && (
              <p className="text-xs sm:text-sm text-white/70 mt-0.5 line-clamp-1">
                {activeAd.description}
              </p>
            )}
          </div>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          {target && (
            <a
              href={target}
              target="_blank"
              rel="noopener noreferrer sponsored"
              onClick={handleClick}
              className="inline-flex items-center gap-2 rounded-xl bg-white text-[#120D1F] px-4 py-2.5 text-xs sm:text-sm font-semibold hover:bg-[#F5F3FF] transition-colors whitespace-nowrap shrink-0"
            >
              <span>Découvrir</span>
              {activeAd.adType === 'link' ? (
                <ExternalLink className="w-3.5 h-3.5" />
              ) : (
                <ArrowRight className="w-3.5 h-3.5" />
              )}
            </a>
          )}
          {dismissible && (
            <button
              type="button"
              onClick={() => setDismissedIds((prev) => [...prev, activeAd.id])}
              className="p-2 rounded-xl bg-white/10 text-white/80 hover:bg-white/20 hover:text-white transition-colors cursor-pointer"
              aria-label="Fermer la publicité"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
