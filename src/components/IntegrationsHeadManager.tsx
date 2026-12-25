import React, { useEffect, useState } from 'react';
import { ShieldCheck, X } from 'lucide-react';
import type { IntegrationsConfig } from '../types/bookly';

export const DEFAULT_INTEGRATIONS_CONFIG: IntegrationsConfig = {
  gscVerificationCode: '',
  gscEnabled: false,
  ga4MeasurementId: '',
  ga4Enabled: false,
  metaPixelId: '',
  metaPixelEnabled: false,
  hilltopVerificationCode: '',
  hilltopEnabled: false,
  monetagVerificationCode: '',
  monetagZoneId: '',
  monetagEnabled: false,
  adsEnabled: true,
  adRotationSeconds: 30,
  adTopBannerEnabled: true,
  adBottomBannerEnabled: true,
  adActiveNetworks: ['hilltopads', 'bauval', 'monetag'],
  consentBannerEnabled: true,
  customMetaTags: [],
};

const CONSENT_STORAGE_KEY = 'bookly_tracking_consent';
type ConsentState = 'accepted' | 'declined' | null;

function isSafeMetaName(raw: string): boolean {
  return /^[a-zA-Z0-9._:-]{1,64}$/.test(raw.trim());
}

function isSafeMetaContent(raw: string): boolean {
  const trimmed = raw.trim();
  return trimmed.length > 0 && trimmed.length <= 240 && !/[<>]/.test(trimmed);
}

interface IntegrationsHeadManagerProps {
  config: IntegrationsConfig;
  isPublicRoute: boolean;
}

/**
 * Safely manages dynamic <meta> verification tags and consented GA4 / Meta Pixel loaders
 * configured from Super Admin — zero arbitrary JS execution and strict consent gating.
 */
export const IntegrationsHeadManager: React.FC<IntegrationsHeadManagerProps> = ({
  config,
  isPublicRoute,
}) => {
  const [consent, setConsent] = useState<ConsentState>(() => {
    try {
      const saved = window.localStorage.getItem(CONSENT_STORAGE_KEY);
      return saved === 'accepted' || saved === 'declined' ? saved : null;
    } catch {
      return null;
    }
  });

  // 1. Sync validated <meta> verification tags into document.head (no redeploy needed)
  useEffect(() => {
    document.head.querySelectorAll('meta[data-bookly-managed="true"]').forEach((el) => el.remove());

    const tagsToMount: Array<{ name: string; content: string }> = [];

    if (config.gscEnabled && isSafeMetaContent(config.gscVerificationCode)) {
      tagsToMount.push({
        name: 'google-site-verification',
        content: config.gscVerificationCode.trim(),
      });
    }

    if (config.hilltopEnabled && isSafeMetaContent(config.hilltopVerificationCode)) {
      tagsToMount.push({
        name: 'hilltopads-site-verification',
        content: config.hilltopVerificationCode.trim(),
      });
    }

    if (
      config.monetagEnabled &&
      config.monetagVerificationCode &&
      isSafeMetaContent(config.monetagVerificationCode)
    ) {
      tagsToMount.push({
        name: 'monetag',
        content: config.monetagVerificationCode.trim(),
      });
    }

    if (Array.isArray(config.customMetaTags)) {
      config.customMetaTags.slice(0, 15).forEach((tag) => {
        if (tag && isSafeMetaName(tag.name) && isSafeMetaContent(tag.content)) {
          tagsToMount.push({ name: tag.name.trim(), content: tag.content.trim() });
        }
      });
    }

    tagsToMount.forEach(({ name, content }) => {
      const meta = document.createElement('meta');
      meta.setAttribute('name', name);
      meta.setAttribute('content', content);
      meta.setAttribute('data-bookly-managed', 'true');
      document.head.appendChild(meta);
    });
  }, [
    config.gscEnabled,
    config.gscVerificationCode,
    config.hilltopEnabled,
    config.hilltopVerificationCode,
    config.monetagEnabled,
    config.monetagVerificationCode,
    config.customMetaTags,
  ]);

  const hasTrackersEnabled =
    (config.ga4Enabled && /^G-[A-Z0-9]{4,20}$/.test(config.ga4MeasurementId.trim())) ||
    (config.metaPixelEnabled && /^[0-9]{6,25}$/.test(config.metaPixelId.trim()));

  const trackingAllowed = !config.consentBannerEnabled || consent === 'accepted';

  // 2. Load ONLY official, allow-listed GA4 & Meta Pixel SDKs after explicit consent on public routes
  useEffect(() => {
    if (!isPublicRoute || !trackingAllowed) return;

    const gaId = config.ga4MeasurementId.trim();
    if (config.ga4Enabled && /^G-[A-Z0-9]{4,20}$/.test(gaId)) {
      const scriptId = 'bookly-ga4-loader';
      if (!document.getElementById(scriptId)) {
        const script = document.createElement('script');
        script.id = scriptId;
        script.async = true;
        script.src = `https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(gaId)}`;
        document.head.appendChild(script);

        const win = window as unknown as {
          dataLayer?: unknown[];
          gtag?: (...args: unknown[]) => void;
        };
        win.dataLayer = win.dataLayer || [];
        win.gtag = function gtag(...args: unknown[]) {
          win.dataLayer?.push(args);
        };
        win.gtag('js', new Date());
        win.gtag('config', gaId, { anonymize_ip: true });
      }
    }

    const pixelId = config.metaPixelId.trim();
    if (config.metaPixelEnabled && /^[0-9]{6,25}$/.test(pixelId)) {
      const scriptId = 'bookly-meta-pixel-loader';
      if (!document.getElementById(scriptId)) {
        interface FbqFn {
          (...args: unknown[]): void;
          callMethod?: (...args: unknown[]) => void;
          queue?: unknown[];
          loaded?: boolean;
          version?: string;
        }
        const win = window as unknown as {
          fbq?: FbqFn;
          _fbq?: FbqFn;
        };
        if (!win.fbq) {
          const fbqFn: FbqFn = (...args: unknown[]) => {
            if (fbqFn.callMethod) {
              fbqFn.callMethod(...args);
            } else {
              fbqFn.queue?.push(args);
            }
          };
          fbqFn.queue = [];
          fbqFn.loaded = true;
          fbqFn.version = '2.0';
          win.fbq = fbqFn;
          win._fbq = fbqFn;
        }
        const script = document.createElement('script');
        script.id = scriptId;
        script.async = true;
        script.src = 'https://connect.facebook.net/en_US/fbevents.js';
        document.head.appendChild(script);
        win.fbq('init', pixelId);
        win.fbq('track', 'PageView');
      }
    }
  }, [
    isPublicRoute,
    trackingAllowed,
    config.ga4Enabled,
    config.ga4MeasurementId,
    config.metaPixelEnabled,
    config.metaPixelId,
  ]);

  const handleDecision = (decision: 'accepted' | 'declined') => {
    setConsent(decision);
    try {
      window.localStorage.setItem(CONSENT_STORAGE_KEY, decision);
    } catch {
      // ignore storage quota errors
    }
  };

  if (!isPublicRoute || !config.consentBannerEnabled || !hasTrackersEnabled || consent !== null) {
    return null;
  }

  return (
    <div
      role="region"
      aria-label="Gestion des cookies de mesure"
      className="fixed bottom-4 inset-x-4 sm:inset-x-auto sm:right-4 sm:max-w-sm z-40 rounded-2xl bg-[#0B0714]/95 border border-white/15 backdrop-blur-md text-white p-4 shadow-2xl"
    >
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-start gap-2.5 min-w-0">
          <ShieldCheck className="w-5 h-5 text-[#A78BFA] shrink-0 mt-0.5" />
          <div className="text-xs leading-relaxed text-white/85">
            <p className="font-semibold text-white">Préférences de mesure</p>
            <p className="mt-1">
              BOOKLY utilise des outils de mesure uniquement avec votre accord pour améliorer le service.
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => handleDecision('declined')}
          className="p-1 rounded-lg hover:bg-white/10 text-white/60 hover:text-white cursor-pointer shrink-0"
          aria-label="Refuser"
        >
          <X className="w-4 h-4" />
        </button>
      </div>
      <div className="mt-3 flex items-center gap-2 justify-end">
        <button
          type="button"
          onClick={() => handleDecision('declined')}
          className="rounded-xl border border-white/20 hover:bg-white/10 px-3.5 py-2 text-xs font-semibold text-white transition-colors cursor-pointer"
        >
          Refuser
        </button>
        <button
          type="button"
          onClick={() => handleDecision('accepted')}
          className="rounded-xl bg-[#7C3AED] hover:bg-[#6D28D9] px-3.5 py-2 text-xs font-semibold text-white transition-colors cursor-pointer"
        >
          Accepter
        </button>
      </div>
    </div>
  );
};
