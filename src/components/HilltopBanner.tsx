import React, { useEffect, useMemo, useState } from 'react';
import { X } from 'lucide-react';

const HILLTOP_SCRIPT_URL =
  'https://untimely-hello.com/b/XLVjsyd.G/lH0IYFWIcO/We/m/9yuDZFUhlQk-PuTtcX3vNfzpU/5/NRT/MZtoN-zbc/3vNKT/kp1gNAwn';

const BAUVAL_KEY = 'edc8438ae7feaedc957e602f46449773';
const BAUVAL_SCRIPT_URL = `https://bauval.org/22/${BAUVAL_KEY}`;

const MONETAG_VIGNETTE_ZONE = '12563483';
const MONETAG_VIGNETTE_URL = 'https://n6wxm.com/vignette.min.js';

const ROTATION_INTERVAL_MS = 30000;

const NETWORK_ORDER = ['hilltop', 'bauval', 'monetag'] as const;
type AdNetworkKey = (typeof NETWORK_ORDER)[number];

const PAGE_OFFSET_MAP: Record<string, number> = {
  home: 0,
  discover: 1,
  salon: 2,
  about: 1,
  contact: 2,
  client: 0,
  salon_dashboard: 1,
  admin: 2,
  auth: 1,
};

interface PartnerAdBannerProps {
  position: 'top' | 'bottom';
  pageKey?: string;
}

/**
 * Single-instance, rotating, sandboxed ad banner displayed discreetly on all pages.
 * - Cycles sequentially one-by-one through all 3 networks every 30s:
 *   1) HilltopAds (300x100)
 *   2) bauval.org (160x300)
 *   3) Monetag vignette (zone 12563483)
 * - Top and bottom always display DIFFERENT networks simultaneously on public pages.
 * - Shown as a discreet, dismissible bottom strip on private dashboards/auth screens (never inside modals, payments, or QR tickets).
 * - Isolated via sandbox="allow-scripts" (no access to cookies, Firebase Auth, DOM, pop-unders or redirects).
 */
export const PartnerAdBanner: React.FC<PartnerAdBannerProps> = ({ position, pageKey = 'home' }) => {
  const [dismissed, setDismissed] = useState(false);

  const basePageIndex = useMemo(() => {
    const baseKey = pageKey.startsWith('salon-') ? 'salon' : pageKey;
    const pageOffset = PAGE_OFFSET_MAP[baseKey] ?? 0;
    const positionOffset = position === 'top' ? 0 : 1;
    return (pageOffset + positionOffset) % NETWORK_ORDER.length;
  }, [pageKey, position]);

  const [networkIndex, setNetworkIndex] = useState<number>(basePageIndex);

  // Sync to a fresh network offset whenever the user navigates to another page
  useEffect(() => {
    setNetworkIndex(basePageIndex);
  }, [basePageIndex]);

  // Rotate sequentially through each ad network every 30s while visible
  useEffect(() => {
    const timer = window.setInterval(() => {
      if (document.visibilityState !== 'visible') return;
      setNetworkIndex((prev) => (prev + 1) % NETWORK_ORDER.length);
    }, ROTATION_INTERVAL_MS);
    return () => window.clearInterval(timer);
  }, []);

  const activeNetwork: AdNetworkKey = NETWORK_ORDER[networkIndex];

  const hilltopSrcDoc = useMemo(
    () =>
      `<!doctype html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="referrer" content="no-referrer-when-downgrade"><style>html,body{margin:0;padding:0;width:300px;height:100px;overflow:hidden;background:transparent;display:flex;align-items:center;justify-content:center;}</style></head><body><script>(function(xkjm){var d=document,s=d.createElement('script'),l=d.currentScript||d.scripts[d.scripts.length-1];s.settings=xkjm||{};s.src="${HILLTOP_SCRIPT_URL}";s.async=true;s.referrerPolicy='no-referrer-when-downgrade';l.parentNode.insertBefore(s,l);})({})<\/script></body></html>`,
    [],
  );

  const bauvalSrcDoc = useMemo(
    () =>
      `<!doctype html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="referrer" content="no-referrer-when-downgrade"><style>html,body{margin:0;padding:0;width:160px;height:300px;overflow:hidden;background:transparent;display:flex;align-items:center;justify-content:center;}</style></head><body><script>atOptions={'key':'${BAUVAL_KEY}','format':'iframe','height':300,'width':160,'params':{}};<\/script><script data-cfasync="false" src="${BAUVAL_SCRIPT_URL}"><\/script></body></html>`,
    [],
  );

  const monetagSrcDoc = useMemo(
    () =>
      `<!doctype html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="referrer" content="no-referrer-when-downgrade"><style>html,body{margin:0;padding:0;width:300px;height:250px;overflow:hidden;background:transparent;display:flex;align-items:center;justify-content:center;}</style></head><body><script>(function(s){s.dataset.zone='${MONETAG_VIGNETTE_ZONE}',s.src='${MONETAG_VIGNETTE_URL}'})([document.documentElement, document.body].filter(Boolean).pop().appendChild(document.createElement('script')))<\/script></body></html>`,
    [],
  );

  if (dismissed) return null;

  const slotWidthClass =
    activeNetwork === 'bauval' ? 'w-[160px]' : 'w-[300px]';

  const borderClass =
    position === 'top'
      ? 'bg-[#F7F6FB] border-b border-[#E8E5F2]'
      : 'bg-[#F7F6FB] border-t border-[#E8E5F2]';

  return (
    <section
      aria-label={`Publicité ${position === 'top' ? 'haute' : 'basse'}`}
      className={`w-full ${borderClass} py-3 px-4 overflow-x-clip`}
    >
      <div className="max-w-7xl mx-auto flex flex-col items-center gap-1.5">
        <div
          className={`${slotWidthClass} max-w-full flex items-center justify-between text-[11px] font-medium text-[#6B6182] transition-all`}
        >
          <span>Publicité</span>
          <button
            type="button"
            onClick={() => setDismissed(true)}
            className="p-0.5 rounded hover:bg-[#E8E5F2] text-[#6B6182] hover:text-[#120D1F] transition-colors cursor-pointer"
            aria-label="Masquer la publicité"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>

        {activeNetwork === 'hilltop' && (
          <div className="w-[300px] h-[100px] max-w-full rounded-xl overflow-hidden border border-[#E8E5F2] bg-white shrink-0">
            <iframe
              key={`${position}-${pageKey}-hilltop`}
              title={`Publicité HilltopAds 300x100 (${position})`}
              srcDoc={hilltopSrcDoc}
              width={300}
              height={100}
              sandbox="allow-scripts"
              loading="eager"
              referrerPolicy="no-referrer-when-downgrade"
              className="w-[300px] h-[100px] max-w-full border-0 block overflow-hidden"
            />
          </div>
        )}

        {activeNetwork === 'bauval' && (
          <div className="w-[160px] h-[300px] max-w-full rounded-xl overflow-hidden border border-[#E8E5F2] bg-white shrink-0">
            <iframe
              key={`${position}-${pageKey}-bauval`}
              title={`Publicité 160x300 (${position})`}
              srcDoc={bauvalSrcDoc}
              width={160}
              height={300}
              sandbox="allow-scripts"
              loading="eager"
              referrerPolicy="no-referrer-when-downgrade"
              className="w-[160px] h-[300px] max-w-full border-0 block overflow-hidden"
            />
          </div>
        )}

        {activeNetwork === 'monetag' && (
          <div className="w-[300px] h-[250px] max-w-full rounded-xl overflow-hidden border border-[#E8E5F2] bg-white shrink-0">
            <iframe
              key={`${position}-${pageKey}-monetag`}
              title={`Publicité Monetag (${position})`}
              srcDoc={monetagSrcDoc}
              width={300}
              height={250}
              sandbox="allow-scripts"
              loading="eager"
              referrerPolicy="no-referrer-when-downgrade"
              className="w-[300px] h-[250px] max-w-full border-0 block overflow-hidden"
            />
          </div>
        )}
      </div>
    </section>
  );
};

export const HilltopBanner: React.FC = () => <PartnerAdBanner position="bottom" />;
