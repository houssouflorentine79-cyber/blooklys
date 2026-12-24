import React, { useMemo, useState } from 'react';
import { X } from 'lucide-react';

const HILLTOP_SCRIPT_URL =
  'https://untimely-hello.com/b/XLVjsyd.G/lH0IYFWIcO/We/m/9yuDZFUhlQk-PuTtcX3vNfzpU/5/NRT/MZtoN-zbc/3vNKT/kp1gNAwn';

/**
 * Single-instance, discreet, sandboxed 300x100 HilltopAds container.
 * - Mounted once in the public layout (never duplicated across route switches).
 * - Strictly excluded from Super Admin, Client/Salon dashboards, booking modals, payments and QR tickets.
 * - Isolated via sandbox="allow-scripts" (no access to cookies, Firebase Auth, DOM, pop-unders or redirects).
 */
export const HilltopBanner: React.FC = () => {
  const [dismissed, setDismissed] = useState(false);

  const srcDoc = useMemo(
    () =>
      `<!doctype html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="referrer" content="no-referrer-when-downgrade"><style>html,body{margin:0;padding:0;width:300px;height:100px;overflow:hidden;background:transparent;display:flex;align-items:center;justify-content:center;}</style></head><body><script>(function(xkjm){var d=document,s=d.createElement('script'),l=d.currentScript||d.scripts[d.scripts.length-1];s.settings=xkjm||{};s.src="${HILLTOP_SCRIPT_URL}";s.async=true;s.referrerPolicy='no-referrer-when-downgrade';l.parentNode.insertBefore(s,l);})({})<\/script></body></html>`,
    [],
  );

  if (dismissed) return null;

  return (
    <section
      aria-label="Publicité"
      className="w-full bg-[#F7F6FB] border-t border-[#E8E5F2] py-4 px-4 overflow-x-clip"
    >
      <div className="max-w-7xl mx-auto flex flex-col items-center gap-1.5">
        <div className="w-[300px] max-w-full flex items-center justify-between text-[11px] font-medium text-[#6B6182]">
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
        <div className="w-[300px] h-[100px] max-w-full rounded-xl overflow-hidden border border-[#E8E5F2] bg-white">
          <iframe
            title="Publicité HilltopAds 300x100"
            srcDoc={srcDoc}
            width={300}
            height={100}
            sandbox="allow-scripts"
            loading="eager"
            referrerPolicy="no-referrer-when-downgrade"
            className="w-[300px] h-[100px] max-w-full border-0 block overflow-hidden"
          />
        </div>
      </div>
    </section>
  );
};
