import React, { useEffect, useMemo, useState } from 'react';
import { X } from 'lucide-react';

const HILLTOP_SCRIPT_URL =
  'https://untimely-hello.com/b/XLVjsyd.G/lH0IYFWIcO/We/m/9yuDZFUhlQk-PuTtcX3vNfzpU/5/NRT/MZtoN-zbc/3vNKT/kp1gNAwn';

const BAUVAL_KEY = 'edc8438ae7feaedc957e602f46449773';
const BAUVAL_SCRIPT_URL = `https://bauval.org/22/${BAUVAL_KEY}`;

const ROTATION_INTERVAL_MS = 20000;

type AdNetworkKey = 'hilltop' | 'bauval';

interface PartnerAdBannerProps {
  position: 'top' | 'bottom';
}

/**
 * Single-instance, rotating, sandboxed ad banner for TOP and BOTTOM public slots.
 * - Alternates cleanly between HilltopAds (300x100) and bauval.org (160x300) every 20s.
 * - Top and bottom start on opposite networks so both networks always share exposure without duplicating at the same time.
 * - Strictly excluded from Super Admin, Client/Salon dashboards, booking modals, payments and QR tickets.
 * - Isolated via sandbox="allow-scripts" (no access to cookies, Firebase Auth, DOM, pop-unders or redirects).
 */
export const PartnerAdBanner: React.FC<PartnerAdBannerProps> = ({ position }) => {
  const [dismissed, setDismissed] = useState(false);
  const [activeNetwork, setActiveNetwork] = useState<AdNetworkKey>(
    position === 'top' ? 'hilltop' : 'bauval',
  );

  useEffect(() => {
    const timer = window.setInterval(() => {
      if (document.visibilityState !== 'visible') return;
      setActiveNetwork((prev) => (prev === 'hilltop' ? 'bauval' : 'hilltop'));
    }, ROTATION_INTERVAL_MS);
    return () => window.clearInterval(timer);
  }, []);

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

  if (dismissed) return null;

  const isHilltop = activeNetwork === 'hilltop';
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
          className={`${isHilltop ? 'w-[300px]' : 'w-[160px]'} max-w-full flex items-center justify-between text-[11px] font-medium text-[#6B6182] transition-all`}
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

        {isHilltop ? (
          <div className="w-[300px] h-[100px] max-w-full rounded-xl overflow-hidden border border-[#E8E5F2] bg-white shrink-0">
            <iframe
              key={`${position}-hilltop`}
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
        ) : (
          <div className="w-[160px] h-[300px] max-w-full rounded-xl overflow-hidden border border-[#E8E5F2] bg-white shrink-0">
            <iframe
              key={`${position}-bauval`}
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
      </div>
    </section>
  );
};

export const HilltopBanner: React.FC = () => <PartnerAdBanner position="bottom" />;
