import React, { useEffect, useMemo, useState } from 'react';
import { X } from 'lucide-react';

const HILLTOP_SCRIPT_URL =
  'https://untimely-hello.com/b/XLVjsyd.G/lH0IYFWIcO/We/m/9yuDZFUhlQk-PuTtcX3vNfzpU/5/NRT/MZtoN-zbc/3vNKT/kp1gNAwn';

const BAUVAL_KEY = 'edc8438ae7feaedc957e602f46449773';
const BAUVAL_SCRIPT_URL = `https://bauval.org/22/${BAUVAL_KEY}`;

const MONETAG_VIGNETTE_ZONE = '12563483';
const MONETAG_VIGNETTE_URL = 'https://n6wxm.com/vignette.min.js';

const DEFAULT_ROTATION_SECONDS = 30;
const AD_ERRORS_STORAGE_KEY = 'bookly_ad_errors_v1';

const NETWORK_ORDER = ['hilltopads', 'bauval', 'monetag'] as const;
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

export interface AdErrorLogEntry {
  network: AdNetworkKey;
  position: 'top' | 'bottom';
  pageKey: string;
  message: string;
  timestamp: string;
}

export function getAdErrorLogs(): AdErrorLogEntry[] {
  try {
    const raw = window.localStorage.getItem(AD_ERRORS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.slice(0, 20) : [];
  } catch {
    return [];
  }
}

export function clearAdErrorLogs(): void {
  try {
    window.localStorage.removeItem(AD_ERRORS_STORAGE_KEY);
  } catch {
    // ignore storage errors
  }
}

function recordAdError(entry: AdErrorLogEntry): void {
  try {
    const existing = getAdErrorLogs();
    const next = [entry, ...existing].slice(0, 20);
    window.localStorage.setItem(AD_ERRORS_STORAGE_KEY, JSON.stringify(next));
  } catch {
    // Non-blocking: ads must never break booking, payment, tickets, or calls
  }
}

interface PartnerAdBannerProps {
  position: 'top' | 'bottom';
  pageKey?: string;
  config?: {
    adsEnabled?: boolean;
    adRotationSeconds?: number;
    adTopBannerEnabled?: boolean;
    adBottomBannerEnabled?: boolean;
    adActiveNetworks?: Array<'hilltopads' | 'bauval' | 'monetag'>;
  };
}

/**
 * Single-instance, rotating, sandboxed ad banner displayed discreetly on all pages.
 * - Cycles sequentially one-by-one through Super Admin active networks at configurable frequency (default 30s):
 *   1) HilltopAds (300x100)
 *   2) bauval.org (160x300)
 *   3) Monetag vignette (zone 12563483)
 * - Top and bottom display DIFFERENT networks simultaneously when 2+ networks are enabled.
 * - Isolated via sandbox="allow-scripts" (no access to cookies, Firebase Auth, DOM, pop-unders or redirects).
 * - Non-blocking error monitoring recorded locally for Super Admin diagnostics.
 */
export const PartnerAdBanner: React.FC<PartnerAdBannerProps> = ({
  position,
  pageKey = 'home',
  config,
}) => {
  const [dismissed, setDismissed] = useState(false);

  const adsEnabled = config?.adsEnabled !== false;
  const placementEnabled =
    position === 'top'
      ? config?.adTopBannerEnabled !== false
      : config?.adBottomBannerEnabled !== false;

  const activeNetworks = useMemo<AdNetworkKey[]>(() => {
    const configured = config?.adActiveNetworks;
    if (Array.isArray(configured)) {
      const filtered = configured.filter((n): n is AdNetworkKey =>
        (NETWORK_ORDER as readonly string[]).includes(n),
      );
      return Array.from(new Set(filtered));
    }
    return [...NETWORK_ORDER];
  }, [config?.adActiveNetworks]);

  const rotationSeconds = useMemo(() => {
    const raw = Number(config?.adRotationSeconds ?? DEFAULT_ROTATION_SECONDS);
    if (!Number.isFinite(raw)) return DEFAULT_ROTATION_SECONDS;
    return Math.max(10, Math.min(300, Math.round(raw)));
  }, [config?.adRotationSeconds]);

  const basePageIndex = useMemo(() => {
    if (activeNetworks.length === 0) return 0;
    const baseKey = pageKey.startsWith('salon-') ? 'salon' : pageKey;
    const pageOffset = PAGE_OFFSET_MAP[baseKey] ?? 0;
    const positionOffset = position === 'top' ? 0 : 1;
    return (pageOffset + positionOffset) % activeNetworks.length;
  }, [pageKey, position, activeNetworks.length]);

  const [networkIndex, setNetworkIndex] = useState<number>(basePageIndex);

  // Sync to a fresh network offset whenever the user navigates or active networks change
  useEffect(() => {
    setNetworkIndex(basePageIndex);
  }, [basePageIndex]);

  // Rotate sequentially through active ad networks at configured interval while visible
  useEffect(() => {
    if (!adsEnabled || !placementEnabled || activeNetworks.length <= 1) return;
    const timer = window.setInterval(() => {
      if (document.visibilityState !== 'visible') return;
      setNetworkIndex((prev) => (prev + 1) % activeNetworks.length);
    }, rotationSeconds * 1000);
    return () => window.clearInterval(timer);
  }, [adsEnabled, placementEnabled, activeNetworks.length, rotationSeconds]);

  const activeNetwork: AdNetworkKey | null =
    activeNetworks.length > 0 ? activeNetworks[networkIndex % activeNetworks.length] : null;

  const hilltopSrcDoc = useMemo(
    () =>
      `<!doctype html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="referrer" content="no-referrer-when-downgrade"><style>html,body{margin:0;padding:0;width:300px;height:100px;overflow:hidden;background:transparent;display:flex;align-items:center;justify-content:center;}</style></head><body><script>(function(xkjm){var d=document,s=d.createElement('script'),l=d.currentScript||d.scripts[d.scripts.length-1];s.settings=xkjm||{};s.src="${HILLTOP_SCRIPT_URL}";s.async=true;s.referrerPolicy='no-referrer-when-downgrade';s.onerror=function(){try{window.parent.postMessage({type:'bookly-ad-error',network:'hilltopads'},'*');}catch(e){}};l.parentNode.insertBefore(s,l);})({})<\/script></body></html>`,
    [],
  );

  const bauvalSrcDoc = useMemo(
    () =>
      `<!doctype html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="referrer" content="no-referrer-when-downgrade"><style>html,body{margin:0;padding:0;width:160px;height:300px;overflow:hidden;background:transparent;display:flex;align-items:center;justify-content:center;}</style></head><body><script>atOptions={'key':'${BAUVAL_KEY}','format':'iframe','height':300,'width':160,'params':{}};<\/script><script data-cfasync="false" src="${BAUVAL_SCRIPT_URL}" onerror="try{window.parent.postMessage({type:'bookly-ad-error',network:'bauval'},'*');}catch(e){}"><\/script></body></html>`,
    [],
  );

  const monetagSrcDoc = useMemo(
    () =>
      `<!doctype html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="referrer" content="no-referrer-when-downgrade"><style>html,body{margin:0;padding:0;width:300px;height:250px;overflow:hidden;background:transparent;display:flex;align-items:center;justify-content:center;}</style></head><body><script>(function(s){s.dataset.zone='${MONETAG_VIGNETTE_ZONE}',s.src='${MONETAG_VIGNETTE_URL}',s.onerror=function(){try{window.parent.postMessage({type:'bookly-ad-error',network:'monetag'},'*');}catch(e){}}})([document.documentElement, document.body].filter(Boolean).pop().appendChild(document.createElement('script')))<\/script></body></html>`,
    [],
  );

  // Listen for non-blocking sandboxed ad load error messages
  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      const data = event.data as { type?: string; network?: string } | null;
      if (!data || data.type !== 'bookly-ad-error') return;
      if (data.network && (NETWORK_ORDER as readonly string[]).includes(data.network)) {
        recordAdError({
          network: data.network as AdNetworkKey,
          position,
          pageKey,
          message: 'Échec de chargement du script publicitaire (isolé, sans impact utilisateur).',
          timestamp: new Date().toISOString(),
        });
      }
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, [position, pageKey]);

  if (dismissed || !adsEnabled || !placementEnabled || !activeNetwork) return null;

  const slotWidthClass = activeNetwork === 'bauval' ? 'w-[160px]' : 'w-[300px]';

  const borderClass =
    position === 'top'
      ? 'bg-[#F7F6FB] border-b border-[#E8E5F2]'
      : 'bg-[#F7F6FB] border-t border-[#E8E5F2]';

  const handleIframeError = () => {
    recordAdError({
      network: activeNetwork,
      position,
      pageKey,
      message: 'Erreur iframe publicitaire (isolée).',
      timestamp: new Date().toISOString(),
    });
  };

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

        {activeNetwork === 'hilltopads' && (
          <div className="w-[300px] h-[100px] max-w-full rounded-xl overflow-hidden border border-[#E8E5F2] bg-white shrink-0">
            <iframe
              key={`${position}-${pageKey}-hilltopads`}
              title={`Publicité HilltopAds 300x100 (${position})`}
              srcDoc={hilltopSrcDoc}
              width={300}
              height={100}
              sandbox="allow-scripts"
              loading="eager"
              referrerPolicy="no-referrer-when-downgrade"
              onError={handleIframeError}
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
              onError={handleIframeError}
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
              onError={handleIframeError}
              className="w-[300px] h-[250px] max-w-full border-0 block overflow-hidden"
            />
          </div>
        )}
      </div>
    </section>
  );
};

export const HilltopBanner: React.FC = () => <PartnerAdBanner position="bottom" />;
