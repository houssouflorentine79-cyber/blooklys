// Native Cloudflare Workers API handler for BOOKLY (Vite + React + Firebase architecture)
// Keeps full parity with server.ts without Express or Node-only runtime assumptions.

import { BooklyCallRoom } from './callDurableObject';
import {
  buildIceConfig,
  checkRateLimit,
  sendFcmCallPush,
  signEphemeralCallToken,
  verifyFirebaseIdToken,
} from './firebaseJwt';
import {
  buildServerVersionResponse,
  fetchPublicAppReleaseConfig,
  isVerifiedSuperAdminEmail,
  validateMediaUploadMetadata,
  validateReleasePayload,
} from './appReleaseCheck';

export { BooklyCallRoom };

interface DurableObjectNamespaceLike {
  idFromName: (name: string) => unknown;
  get: (id: unknown) => { fetch: (req: Request) => Promise<Response> };
}

interface AssetsBinding {
  fetch: (request: Request | URL | string) => Promise<Response>;
}

interface R2BucketLike {
  put?: (key: string, value: unknown) => Promise<unknown>;
}

export interface Env {
  ASSETS: AssetsBinding;
  CALL_ROOMS?: DurableObjectNamespaceLike;
  BOOKLY_MEDIA?: R2BucketLike;
  B2_ENDPOINT?: string;
  B2_REGION?: string;
  B2_BUCKET_NAME?: string;
  B2_KEY_ID?: string;
  B2_APPLICATION_KEY?: string;
  B2_PUBLIC_BASE_URL?: string;
  R2_PUBLIC_BASE_URL?: string;
  STRIPE_SECRET_KEY?: string;
  STRIPE_WEBHOOK_SECRET?: string;
  STRIPE_SUBSCRIPTION_PRICE_EUR?: string;
  APP_URL?: string;
  GEMINI_API_KEY?: string;
  LIVEKIT_URL?: string;
  LIVEKIT_API_KEY?: string;
  LIVEKIT_API_SECRET?: string;
  TURN_SERVER_URL?: string;
  TURN_STATIC_SECRET?: string;
  TURN_USERNAME?: string;
  TURN_CREDENTIAL?: string;
  CLOUDFLARE_TURN_KEY_ID?: string;
  CLOUDFLARE_TURN_API_TOKEN?: string;
  CALL_SIGNING_SECRET?: string;
  FIREBASE_PROJECT_ID?: string;
  FCM_SERVER_KEY?: string;
  FCM_SERVICE_ACCOUNT_JSON?: string;
  APNS_VOIP_KEY_ID?: string;
  APNS_VOIP_TEAM_ID?: string;
}

const SECURITY_HEADERS: Record<string, string> = {
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'Permissions-Policy': 'camera=(), microphone=(self), geolocation=(self)',
  'X-Frame-Options': 'SAMEORIGIN',
};

const MAX_JSON_BYTES = 1024 * 1024; // 1 MB

function jsonResponse(payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      ...SECURITY_HEADERS,
    },
  });
}

function isSafeHttpUrl(raw: unknown): boolean {
  if (typeof raw !== 'string' || !raw.trim() || raw.length > 1000) return false;
  try {
    const parsed = new URL(raw.trim());
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

async function readJsonSafe(request: Request): Promise<{ ok: true; data: Record<string, unknown> } | { ok: false; response: Response }> {
  const contentLength = Number(request.headers.get('content-length') || 0);
  if (Number.isFinite(contentLength) && contentLength > MAX_JSON_BYTES) {
    return { ok: false, response: jsonResponse({ ok: false, error: 'Requête trop volumineuse (max 1 Mo).' }, 413) };
  }
  const text = await request.text();
  if (text.length > MAX_JSON_BYTES) {
    return { ok: false, response: jsonResponse({ ok: false, error: 'Requête trop volumineuse (max 1 Mo).' }, 413) };
  }
  if (!text.trim()) {
    return { ok: true, data: {} };
  }
  try {
    const parsed = JSON.parse(text);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return { ok: false, response: jsonResponse({ ok: false, error: 'Corps JSON invalide.' }, 400) };
    }
    return { ok: true, data: parsed as Record<string, unknown> };
  } catch {
    return { ok: false, response: jsonResponse({ ok: false, error: 'JSON mal formé.' }, 400) };
  }
}

function isB2Configured(env: Env): boolean {
  return Boolean(
    env.B2_ENDPOINT?.trim() &&
      env.B2_BUCKET_NAME?.trim() &&
      env.B2_KEY_ID?.trim() &&
      env.B2_APPLICATION_KEY?.trim(),
  );
}

function withSecurityHeaders(res: Response): Response {
  const headers = new Headers(res.headers);
  for (const [k, v] of Object.entries(SECURITY_HEADERS)) {
    if (!headers.has(k)) headers.set(k, v);
  }
  return new Response(res.body, {
    status: res.status,
    statusText: res.statusText,
    headers,
  });
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    const { pathname } = url;
    const method = request.method.toUpperCase();

    if (!pathname.startsWith('/api/')) {
      const assetResponse = await env.ASSETS.fetch(request);
      return withSecurityHeaders(assetResponse);
    }

    if (method === 'OPTIONS') {
      return new Response(null, {
        status: 204,
        headers: {
          'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
          'Access-Control-Allow-Headers': 'Content-Type, Authorization',
          ...SECURITY_HEADERS,
        },
      });
    }

    // Health check (non-secret runtime & service readiness summary)
    if (pathname === '/api/health' && method === 'GET') {
      const voiceReady = Boolean(
        env.LIVEKIT_URL?.trim() && env.LIVEKIT_API_KEY?.trim() && env.LIVEKIT_API_SECRET?.trim(),
      );
      return jsonResponse({
        status: 'ok',
        service: 'bookly-worker-api',
        runtime: 'cloudflare-workers',
        timestamp: new Date().toISOString(),
        readiness: {
          storageB2: isB2Configured(env),
          storageR2: Boolean(env.BOOKLY_MEDIA),
          paymentsStripe: Boolean(env.STRIPE_SECRET_KEY?.trim()),
          aiGemini: Boolean(env.GEMINI_API_KEY?.trim()),
          voipLivekit: voiceReady,
          gsmFallback: false,
        },
      });
    }

    // Centralized automation queue readiness status
    if (pathname === '/api/automations/queue-status' && method === 'GET') {
      return jsonResponse({
        ok: true,
        engine: 'bookly-idempotent-queue',
        persistenceCollection: 'automationJobs',
        defaultMaxAttempts: 3,
        idempotencyMode: 'deterministic_doc_key',
        supportedEvents: [
          'booking_created',
          'booking_confirmed',
          'booking_cancelled',
          'booking_modified',
          'reminder_30m',
          'client_arrived',
          'client_late',
          'salon_delay',
          'staff_unavailable',
          'call_missed',
          'client_response',
        ],
        backgroundWorkerNote:
          'Pour l’exécution serveur garantie hors navigateur, connectez Firebase Cloud Functions v2 ou Google Cloud Run.',
        checkedAt: new Date().toISOString(),
      });
    }

    // Check Backblaze / Backlabz B2 and optional Cloudflare R2 status (never exposes secrets)
    if (pathname === '/api/storage/status' && method === 'GET') {
      const endpoint = env.B2_ENDPOINT?.trim() || '';
      const bucket = env.B2_BUCKET_NAME?.trim() || '';
      const keyId = env.B2_KEY_ID?.trim() || '';
      const appKey = env.B2_APPLICATION_KEY?.trim() || '';
      const b2Configured = Boolean(endpoint && bucket && keyId && appKey);
      const r2Configured = Boolean(env.BOOKLY_MEDIA);
      const mask = (v: string) => (v.length >= 6 ? `${v.slice(0, 2)}••••••••${v.slice(-2)}` : v ? '••••••' : null);

      return jsonResponse({
        provider: r2Configured ? 'cloudflare_r2_and_b2' : 'backblaze_b2',
        configured: b2Configured || r2Configured,
        b2Configured,
        r2Configured,
        bucketName: bucket || null,
        region: env.B2_REGION?.trim() || null,
        endpoint: endpoint || null,
        publicBaseUrl: env.B2_PUBLIC_BASE_URL || env.R2_PUBLIC_BASE_URL || null,
        maskedKeyId: mask(keyId),
        maskedAppKey: mask(appKey),
        missingVars: [
          !endpoint && 'B2_ENDPOINT',
          !bucket && 'B2_BUCKET_NAME',
          !keyId && 'B2_KEY_ID',
          !appKey && 'B2_APPLICATION_KEY',
        ].filter(Boolean),
      });
    }

    // Live Backblaze B2 verification & usage check (strictly server-side, never stores/logs raw secrets)
    if (pathname === '/api/storage/b2/verify' && method === 'POST') {
      const startedAt = Date.now();
      const parsed = await readJsonSafe(request);
      if (!parsed.ok) return parsed.response;

      const mask = (v: string) => (v.length >= 6 ? `${v.slice(0, 2)}••••••••${v.slice(-2)}` : v ? '••••••' : null);
      const body = parsed.data;
      const mode = body.mode === 'key_only' ? 'key_only' : 'full';
      const rawKeyId = (typeof body.keyId === 'string' && body.keyId.trim()) || env.B2_KEY_ID?.trim() || '';
      const rawAppKey =
        (typeof body.applicationKey === 'string' && body.applicationKey.trim()) ||
        env.B2_APPLICATION_KEY?.trim() ||
        '';
      const bucketName =
        (typeof body.bucketName === 'string' && body.bucketName.trim()) || env.B2_BUCKET_NAME?.trim() || '';
      const region =
        (typeof body.region === 'string' && body.region.trim()) || env.B2_REGION?.trim() || '';
      const endpoint =
        (typeof body.endpoint === 'string' && body.endpoint.trim()) || env.B2_ENDPOINT?.trim() || '';

      if (rawKeyId.length > 128 || rawAppKey.length > 200 || bucketName.length > 120 || region.length > 60) {
        return jsonResponse({ ok: false, error: 'Paramètres Backblaze B2 invalides.' }, 400);
      }
      if (!rawKeyId || !rawAppKey) {
        return jsonResponse(
          {
            ok: false,
            configured: false,
            latencyMs: Date.now() - startedAt,
            error: 'Renseignez Key ID et Application Key (ou configurez B2_KEY_ID et B2_APPLICATION_KEY côté serveur).',
          },
          400,
        );
      }

      try {
        const basicAuth = btoa(`${rawKeyId}:${rawAppKey}`);
        const authResp = await fetch('https://api.backblazeb2.com/b2api/v2/b2_authorize_account', {
          method: 'GET',
          headers: { Authorization: `Basic ${basicAuth}` },
        });
        if (!authResp.ok) {
          return jsonResponse({
            ok: false,
            verified: false,
            maskedKeyId: mask(rawKeyId),
            maskedAppKey: mask(rawAppKey),
            latencyMs: Date.now() - startedAt,
            error: `Authentification Backblaze B2 refusée (HTTP ${authResp.status}). Vérifiez Key ID et Application Key.`,
          });
        }
        const authData = (await authResp.json()) as {
          accountId: string;
          authorizationToken: string;
          apiUrl: string;
          allowed?: { bucketId?: string; bucketName?: string };
        };

        let bucketId = authData.allowed?.bucketId || null;
        let resolvedBucketName = bucketName || authData.allowed?.bucketName || '';

        if (!bucketId && authData.apiUrl && authData.accountId) {
          try {
            const listResp = await fetch(`${authData.apiUrl}/b2api/v2/b2_list_buckets`, {
              method: 'POST',
              headers: {
                Authorization: authData.authorizationToken,
                'Content-Type': 'application/json',
              },
              body: JSON.stringify({
                accountId: authData.accountId,
                ...(resolvedBucketName ? { bucketName: resolvedBucketName } : {}),
              }),
            });
            if (listResp.ok) {
              const listData = (await listResp.json()) as {
                buckets?: Array<{ bucketId: string; bucketName: string }>;
              };
              const found = resolvedBucketName
                ? listData.buckets?.find((b) => b.bucketName === resolvedBucketName)
                : listData.buckets?.[0];
              if (found) {
                bucketId = found.bucketId;
                resolvedBucketName = found.bucketName;
              }
            }
          } catch {
            // non-blocking
          }
        }

        let fileCount: number | null = null;
        let usedBytes: number | null = null;
        if (mode === 'full' && bucketId && authData.apiUrl) {
          try {
            const filesResp = await fetch(`${authData.apiUrl}/b2api/v2/b2_list_file_names`, {
              method: 'POST',
              headers: {
                Authorization: authData.authorizationToken,
                'Content-Type': 'application/json',
              },
              body: JSON.stringify({ bucketId, maxFileCount: 1000 }),
            });
            if (filesResp.ok) {
              const filesData = (await filesResp.json()) as {
                files?: Array<{ contentLength?: number }>;
              };
              const files = filesData.files || [];
              fileCount = files.length;
              usedBytes = files.reduce((sum, f) => sum + (Number(f.contentLength) || 0), 0);
            }
          } catch {
            // non-blocking
          }
        }

        return jsonResponse({
          ok: true,
          verified: true,
          bucketName: resolvedBucketName || bucketName || null,
          region: region || null,
          endpoint: endpoint || null,
          maskedKeyId: mask(rawKeyId),
          maskedAppKey: mask(rawAppKey),
          fileCount,
          usedBytes,
          latencyMs: Date.now() - startedAt,
          message: mode === 'key_only' ? 'Clé Backblaze B2 vérifiée.' : 'Connexion Backblaze B2 réussie.',
          usedServerEnv: !(typeof body.keyId === 'string' && body.keyId.trim()),
        });
      } catch (err) {
        return jsonResponse({
          ok: false,
          verified: false,
          maskedKeyId: mask(rawKeyId),
          maskedAppKey: mask(rawAppKey),
          latencyMs: Date.now() - startedAt,
          error: err instanceof Error ? err.message : 'Erreur réseau lors de la vérification Backblaze B2.',
        });
      }
    }

    // Validate media upload metadata
    if (pathname === '/api/media/validate-upload' && method === 'POST') {
      const parsed = await readJsonSafe(request);
      if (!parsed.ok) return parsed.response;

      const check = validateMediaUploadMetadata(parsed.data);
      if (!check.ok) {
        return jsonResponse({ ok: false, error: check.error }, 400);
      }

      const b2Configured = isB2Configured(env);
      const r2Configured = Boolean(env.BOOKLY_MEDIA);

      return jsonResponse({
        ok: true,
        b2Configured,
        r2Configured,
        safeFilename: check.safeFilename,
        targetPrefix: check.targetPrefix,
        contentType: check.contentType,
        sizeBytes: check.sizeBytes,
        message:
          b2Configured || r2Configured
            ? 'Fichier validé et prêt pour téléversement sécurisé.'
            : 'Validation réussie. Configurez B2 ou activez le binding R2 côté serveur pour le stockage externe direct.',
      });
    }

    // Public authoritative app version & mandatory update check (non-secret)
    if (pathname === '/api/app/version' && method === 'GET') {
      const config = await fetchPublicAppReleaseConfig({
        projectId: env.FIREBASE_PROJECT_ID,
      });
      return jsonResponse(
        buildServerVersionResponse({
          config,
          installedVersion: url.searchParams.get('version'),
          platform: url.searchParams.get('platform'),
        }),
      );
    }

    // Super Admin server-side validation for publishing/rolling back an APK release
    if (pathname === '/api/app/validate-release' && method === 'POST') {
      const authHeader = request.headers.get('Authorization') || '';
      const bearer = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
      if (!bearer) {
        return jsonResponse({ ok: false, error: 'Authentification Super Admin requise.' }, 401);
      }
      try {
        const identity = await verifyFirebaseIdToken(bearer, env.FIREBASE_PROJECT_ID || 'jittery-gauge-jdrm3');
        if (!isVerifiedSuperAdminEmail(identity.email, identity.emailVerified)) {
          return jsonResponse({ ok: false, error: 'Accès réservé au Super Administrateur vérifié.' }, 403);
        }
      } catch (err) {
        return jsonResponse({ ok: false, error: err instanceof Error ? err.message : 'Jeton invalide.' }, 401);
      }
      const parsed = await readJsonSafe(request);
      if (!parsed.ok) return parsed.response;
      const checked = validateReleasePayload(parsed.data);
      if (!checked.ok) {
        return jsonResponse({ ok: false, error: checked.error }, 400);
      }
      return jsonResponse({ ok: true, release: checked.release, checkedAt: new Date().toISOString() });
    }

    // Check Stripe readiness for Phase 2 monetization (never exposes secrets)
    if (pathname === '/api/payments/status' && method === 'GET') {
      const configured = Boolean(env.STRIPE_SECRET_KEY?.trim());
      const webhookConfigured = Boolean(env.STRIPE_WEBHOOK_SECRET?.trim());
      const priceEur = Number(env.STRIPE_SUBSCRIPTION_PRICE_EUR || 15);
      return jsonResponse({
        provider: 'stripe',
        configured,
        webhookConfigured,
        priceEur: Number.isFinite(priceEur) && priceEur > 0 ? priceEur : 15,
        billingPeriodMonths: 3,
        trialDays: 30,
        cardStoragePolicy: 'never_stored_on_server',
      });
    }

    // Prepare Stripe subscription intent for Phase 2 (15 EUR / 3 months)
    if (pathname === '/api/payments/create-subscription-intent' && method === 'POST') {
      const parsed = await readJsonSafe(request);
      if (!parsed.ok) return parsed.response;

      const { salonId, salonName } = parsed.data;
      if (typeof salonId !== 'string' || !/^[a-zA-Z0-9_-]{3,128}$/.test(salonId)) {
        return jsonResponse({ ok: false, error: 'Identifiant de salon invalide.' }, 400);
      }
      if (typeof salonName !== 'string' || !salonName.trim() || salonName.length > 120) {
        return jsonResponse({ ok: false, error: 'Nom de salon invalide.' }, 400);
      }

      if (!env.STRIPE_SECRET_KEY?.trim()) {
        return jsonResponse({
          ok: false,
          configured: false,
          amountEur: 15,
          periodMonths: 3,
          message:
            'Stripe n’est pas encore configuré sur Cloudflare. Ajoutez STRIPE_SECRET_KEY et STRIPE_WEBHOOK_SECRET via wrangler secret put pour activer le paiement en ligne sécurisé.',
        });
      }

      return jsonResponse(
        {
          ok: false,
          configured: true,
          amountEur: 15,
          periodMonths: 3,
          message: 'Clé Stripe détectée : connectez votre ID de prix récurrent et le webhook Stripe.',
        },
        501,
      );
    }

    // Server-side validation of booking slot (paired with atomic Firestore transaction lock)
    if (pathname === '/api/bookings/verify-slot' && method === 'POST') {
      const parsed = await readJsonSafe(request);
      if (!parsed.ok) return parsed.response;

      const { salonId, staffId, date, time } = parsed.data;
      if (
        typeof salonId !== 'string' ||
        !/^[a-zA-Z0-9_-]{2,128}$/.test(salonId) ||
        typeof staffId !== 'string' ||
        !/^[a-zA-Z0-9_-]{2,128}$/.test(staffId) ||
        typeof date !== 'string' ||
        !/^\d{4}-\d{2}-\d{2}$/.test(date) ||
        typeof time !== 'string' ||
        !/^\d{2}:\d{2}$/.test(time)
      ) {
        return jsonResponse({ ok: false, error: 'Paramètres de créneau invalides.' }, 400);
      }

      const slotDateTime = new Date(`${date}T${time}:00`);
      if (Number.isNaN(slotDateTime.getTime())) {
        return jsonResponse({ ok: false, error: 'Date ou heure invalide.' }, 400);
      }

      const now = new Date();
      const minBookingTime = new Date(now.getTime() - 15 * 60 * 1000);
      if (slotDateTime < minBookingTime) {
        return jsonResponse({ ok: false, error: 'Ce créneau est déjà passé.' }, 400);
      }

      const slotKey = `${salonId}__${staffId}__${date}__${time.replace(':', '-')}`;
      return jsonResponse({ ok: true, slotKey, verifiedAt: now.toISOString() });
    }

    // Strict server-side ad URL & embed snippet validator (incl. HilltopAds, AdSense, Meta)
    if (pathname === '/api/ads/sanitize-check' && method === 'POST') {
      const parsed = await readJsonSafe(request);
      if (!parsed.ok) return parsed.response;

      const { targetUrl, imageUrl, network, embedCode } = parsed.data;
      const allowedNetworks = new Set(['direct', 'adsense', 'meta', 'hilltopads', 'monetag', 'other']);
      const errors: string[] = [];

      if (targetUrl && !isSafeHttpUrl(targetUrl)) {
        errors.push('L’URL cible doit commencer par https:// ou http://.');
      }
      if (imageUrl && !isSafeHttpUrl(imageUrl) && !(typeof imageUrl === 'string' && imageUrl.startsWith('/'))) {
        errors.push('L’URL de l’image doit être HTTPS/HTTP ou locale.');
      }
      if (network && !allowedNetworks.has(String(network))) {
        errors.push('Régie publicitaire non reconnue.');
      }
      if (typeof embedCode === 'string' && embedCode.length > 8000) {
        errors.push('Le code publicitaire dépasse la limite autorisée (8 000 caractères).');
      }
      if (
        typeof embedCode === 'string' &&
        /document\.cookie|localStorage|sessionStorage|window\.parent|window\.top|top\.location|parent\.location|location\.replace|location\.href|window\.open|eval\s*\(|new\s+Function|autoplay|popunder/i.test(
          embedCode,
        )
      ) {
        errors.push(
          'Le code publicitaire contient des instructions interdites (cookies, parent, redirection forcée, pop-under ou lecture automatique).',
        );
      }

      return jsonResponse({
        ok: errors.length === 0,
        sandboxMode: 'iframe-isolated-no-same-origin',
        errors,
      });
    }

    // Bookly Voice readiness status (100% Internet VoIP only, zero GSM fallback)
    if (pathname === '/api/voice/status' && method === 'GET') {
      const geminiConfigured = Boolean(env.GEMINI_API_KEY?.trim());
      const livekitConfigured = Boolean(
        env.LIVEKIT_URL?.trim() && env.LIVEKIT_API_KEY?.trim() && env.LIVEKIT_API_SECRET?.trim(),
      );
      const turnConfigured = Boolean(env.TURN_SERVER_URL?.trim());
      const fcmConfigured = Boolean(env.FCM_SERVER_KEY?.trim());
      const apnsVoipConfigured = Boolean(env.APNS_VOIP_KEY_ID?.trim() && env.APNS_VOIP_TEAM_ID?.trim());

      return jsonResponse({
        ok: true,
        assistantName: 'BOOKLY VOICE',
        transport: 'voip_webrtc_only',
        gsmFallback: false,
        geminiConfigured,
        livekitConfigured,
        turnConfigured,
        fcmConfigured,
        apnsVoipConfigured,
        closedAppRingingReady: livekitConfigured && (fcmConfigured || apnsVoipConfigured),
        missingVars: [
          !geminiConfigured && 'GEMINI_API_KEY',
          !env.LIVEKIT_URL?.trim() && 'LIVEKIT_URL',
          !env.LIVEKIT_API_KEY?.trim() && 'LIVEKIT_API_KEY',
          !env.LIVEKIT_API_SECRET?.trim() && 'LIVEKIT_API_SECRET',
          !turnConfigured && 'TURN_SERVER_URL',
          !fcmConfigured && 'FCM_SERVER_KEY',
          !apnsVoipConfigured && 'APNS_VOIP_KEY_ID / APNS_VOIP_TEAM_ID',
        ].filter(Boolean),
        costEstimatesEur: {
          voipPerMinute: 0.008,
          aiConversationalPerMinute: 0.025,
          estimatedPer30sReminderCall: 0.02,
          note: 'Estimations indicatives (LiveKit Cloud + STUN/TURN + IA vocale). Aucun coût externe tant que les clés serveur ne sont pas activées.',
        },
      });
    }

    if (pathname === '/api/voice/call/dispatch' && method === 'POST') {
      const parsed = await readJsonSafe(request);
      if (!parsed.ok) return parsed.response;
      const body = parsed.data;
      const livekitReady = Boolean(
        env.LIVEKIT_URL?.trim() && env.LIVEKIT_API_KEY?.trim() && env.LIVEKIT_API_SECRET?.trim(),
      );
      if (!body.enabled) {
        return jsonResponse({ ok: false, status: 'failed', gsmFallback: false, error: 'Bookly Voice est désactivé.' });
      }
      if (!body.voiceConsent && body.targetRole !== 'salon') {
        return jsonResponse({ ok: false, status: 'consent_denied', gsmFallback: false, error: 'Consentement vocal non accordé.' });
      }
      if (body.deviceOnline === false) {
        return jsonResponse({ ok: false, status: 'offline_device', gsmFallback: false, error: 'Appareil hors ligne (aucun appel GSM).' });
      }
      if (!livekitReady) {
        return jsonResponse({
          ok: false,
          status: 'voip_not_configured',
          transport: 'voip_webrtc',
          gsmFallback: false,
          error: 'Configurez LIVEKIT_URL, LIVEKIT_API_KEY et LIVEKIT_API_SECRET dans vos secrets serveur Cloudflare.',
        });
      }
      return jsonResponse({
        ok: false,
        status: 'queued',
        transport: 'voip_webrtc',
        gsmFallback: false,
        error: 'Clés LiveKit détectées : connectez les webhooks et jetons PushKit/FCM natifs.',
      }, 501);
    }

    if (pathname === '/api/automations/dispatch' && method === 'POST') {
      const parsed = await readJsonSafe(request);
      if (!parsed.ok) return parsed.response;
      return jsonResponse({
        ok: true,
        eventType: String(parsed.data.eventType || ''),
        idempotencyKey: String(parsed.data.idempotencyKey || ''),
        status: 'processed',
        processedAt: new Date().toISOString(),
      });
    }

    // ==================== BOOKLY CALL — PROPRIETARY WEBRTC VoIP ====================

    if (pathname === '/api/calls/status' && method === 'GET') {
      const hasDurableObjects = Boolean(env.CALL_ROOMS);
      const hasSigningSecret = Boolean(env.CALL_SIGNING_SECRET && env.CALL_SIGNING_SECRET.trim().length >= 16);
      const hasCfTurn = Boolean(env.CLOUDFLARE_TURN_KEY_ID?.trim() && env.CLOUDFLARE_TURN_API_TOKEN?.trim());
      const hasCoturnRest = Boolean(env.TURN_SERVER_URL?.trim() && env.TURN_STATIC_SECRET?.trim());
      const hasLegacyTurn = Boolean(
        env.TURN_SERVER_URL?.trim() && env.TURN_USERNAME?.trim() && env.TURN_CREDENTIAL?.trim(),
      );
      const turnConfigured = hasCfTurn || hasCoturnRest || hasLegacyTurn;
      const hasFcmV1 = Boolean(env.FCM_SERVICE_ACCOUNT_JSON?.trim());
      const hasLegacyFcm = Boolean(env.FCM_SERVER_KEY?.trim());
      const fcmConfigured = hasFcmV1 || hasLegacyFcm;
      return jsonResponse({
        ok: true,
        service: 'bookly-call',
        transport: 'webrtc_p2p_with_optional_turn',
        gsmFallback: false,
        signalingEngine: hasDurableObjects ? 'cloudflare_durable_objects' : 'firestore_realtime_fallback',
        durableObjectsReady: hasDurableObjects,
        ephemeralTokenReady: hasSigningSecret,
        iceRestartSupported: true,
        stunReady: true,
        turnConfigured,
        turnProvider: hasCfTurn ? 'cloudflare_turn' : hasCoturnRest ? 'coturn_rest' : hasLegacyTurn ? 'static_env' : 'none',
        fcmConfigured,
        fcmMode: hasFcmV1 ? 'http_v1' : hasLegacyFcm ? 'legacy_key_only' : 'none',
        closedAppRingingReady: false,
        closedAppNote:
          'Une notification push FCM ne constitue pas un appel. L’intégration Android native (Telecom / ConnectionService) et un test sur téléphone réel sont requis.',
      });
    }

    if (pathname === '/api/calls/ice-config' && method === 'GET') {
      const authHeader = request.headers.get('Authorization') || '';
      const bearer = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
      if (!bearer) {
        return jsonResponse({ ok: false, error: 'Authentification Firebase requise.' }, 401);
      }
      try {
        await verifyFirebaseIdToken(bearer, env.FIREBASE_PROJECT_ID || 'jittery-gauge-jdrm3');
      } catch (err) {
        return jsonResponse({ ok: false, error: err instanceof Error ? err.message : 'Jeton invalide.' }, 401);
      }
      const iceConfig = await buildIceConfig(env);
      return jsonResponse({ ok: true, ...iceConfig });
    }

    if (pathname === '/api/calls/session' && method === 'POST') {
      const authHeader = request.headers.get('Authorization') || '';
      const bearer = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
      if (!bearer) {
        return jsonResponse({ ok: false, error: 'Authentification Firebase obligatoire pour lancer un appel.' }, 401);
      }
      let identity;
      try {
        identity = await verifyFirebaseIdToken(bearer, env.FIREBASE_PROJECT_ID || 'jittery-gauge-jdrm3');
      } catch (err) {
        return jsonResponse({ ok: false, error: err instanceof Error ? err.message : 'Identité non vérifiée.' }, 401);
      }

      const limitRes = checkRateLimit(`call_init:${identity.uid}`, 12, 60 * 1000);
      if (!limitRes.allowed) {
        return jsonResponse(
          { ok: false, error: `Trop d’appels initiés. Réessayez dans ${limitRes.retryAfterSec} s.` },
          429,
        );
      }

      const parsed = await readJsonSafe(request);
      if (!parsed.ok) return parsed.response;
      const calleeId = String(parsed.data.calleeId || '').trim();
      const salonId = String(parsed.data.salonId || '').trim().slice(0, 128);
      const requestedCallId = String(parsed.data.callId || '').trim();
      if (!calleeId || !/^[a-zA-Z0-9_-]{3,128}$/.test(calleeId)) {
        return jsonResponse({ ok: false, error: 'Destinataire invalide.' }, 400);
      }
      if (calleeId === identity.uid) {
        return jsonResponse({ ok: false, error: 'Impossible de vous appeler vous-même.' }, 400);
      }

      const callId =
        requestedCallId && /^[a-zA-Z0-9_-]{6,128}$/.test(requestedCallId)
          ? requestedCallId
          : `call_${Date.now()}_${crypto.randomUUID().slice(0, 8)}`;

      const signingSecret = env.CALL_SIGNING_SECRET?.trim() || '';
      const hasDO = Boolean(env.CALL_ROOMS && signingSecret.length >= 16);
      const iceConfig = await buildIceConfig(env);

      if (!hasDO) {
        return jsonResponse({
          ok: true,
          callId,
          callerUid: identity.uid,
          calleeUid: calleeId,
          roomType: 'p2p_1to1',
          signalingMode: 'firestore_fallback',
          wsUrl: null,
          callerToken: null,
          iceConfig,
          note: 'Durable Object ou CALL_SIGNING_SECRET non configuré : signalisation relayée par Firestore sécurisé.',
        });
      }

      const callerToken = await signEphemeralCallToken(
        {
          callId,
          uid: identity.uid,
          peerUid: calleeId,
          role: 'caller',
          salonId: salonId || undefined,
          roomType: 'p2p_1to1',
        },
        signingSecret,
        900,
      );

      const wsScheme = url.protocol === 'https:' ? 'wss:' : 'ws:';
      const wsBase = `${wsScheme}//${url.host}/api/calls/ws?callId=${encodeURIComponent(callId)}`;

      return jsonResponse({
        ok: true,
        callId,
        callerUid: identity.uid,
        calleeUid: calleeId,
        roomType: 'p2p_1to1',
        signalingMode: 'cloudflare_durable_objects',
        wsUrl: `${wsBase}&token=${encodeURIComponent(callerToken.token)}`,
        callerToken: callerToken.token,
        expiresAt: callerToken.expiresAt,
        iceConfig,
      });
    }

    // Authenticated callee/participant join route: issues fresh ephemeral DO WebSocket token
    if (pathname === '/api/calls/join' && method === 'POST') {
      const authHeader = request.headers.get('Authorization') || '';
      const bearer = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
      if (!bearer) {
        return jsonResponse({ ok: false, error: 'Authentification Firebase obligatoire.' }, 401);
      }
      let identity;
      try {
        identity = await verifyFirebaseIdToken(bearer, env.FIREBASE_PROJECT_ID || 'jittery-gauge-jdrm3');
      } catch (err) {
        return jsonResponse({ ok: false, error: err instanceof Error ? err.message : 'Identité non vérifiée.' }, 401);
      }

      const limitRes = checkRateLimit(`call_join:${identity.uid}`, 24, 60 * 1000);
      if (!limitRes.allowed) {
        return jsonResponse(
          { ok: false, error: `Trop de tentatives. Réessayez dans ${limitRes.retryAfterSec} s.` },
          429,
        );
      }

      const parsed = await readJsonSafe(request);
      if (!parsed.ok) return parsed.response;
      const callId = String(parsed.data.callId || '').trim();
      const peerId = String(parsed.data.peerId || '').trim();
      const salonId = String(parsed.data.salonId || '').trim().slice(0, 128);
      const role = parsed.data.role === 'caller' ? 'caller' : 'callee';

      if (!/^[a-zA-Z0-9_-]{6,128}$/.test(callId) || !/^[a-zA-Z0-9_-]{3,128}$/.test(peerId)) {
        return jsonResponse({ ok: false, error: 'Paramètres d’appel invalides.' }, 400);
      }
      if (peerId === identity.uid) {
        return jsonResponse({ ok: false, error: 'Correspondant invalide.' }, 400);
      }

      const iceConfig = await buildIceConfig(env);
      const signingSecret = env.CALL_SIGNING_SECRET?.trim() || '';
      const hasDO = Boolean(env.CALL_ROOMS && signingSecret.length >= 16);
      if (!hasDO) {
        return jsonResponse({
          ok: true,
          callId,
          signalingMode: 'firestore_fallback',
          wsUrl: null,
          token: null,
          iceConfig,
        });
      }

      const joinToken = await signEphemeralCallToken(
        {
          callId,
          uid: identity.uid,
          peerUid: peerId,
          role,
          salonId: salonId || undefined,
          roomType: 'p2p_1to1',
        },
        signingSecret,
        900,
      );
      const wsScheme = url.protocol === 'https:' ? 'wss:' : 'ws:';
      const wsUrl = `${wsScheme}//${url.host}/api/calls/ws?callId=${encodeURIComponent(callId)}&token=${encodeURIComponent(joinToken.token)}`;
      return jsonResponse({
        ok: true,
        callId,
        signalingMode: 'cloudflare_durable_objects',
        wsUrl,
        token: joinToken.token,
        expiresAt: joinToken.expiresAt,
        iceConfig,
      });
    }

    // Authenticated FCM HTTP v1 high-priority data wake-up push for native Android APK
    if (pathname === '/api/calls/push-notify' && method === 'POST') {
      const authHeader = request.headers.get('Authorization') || '';
      const bearer = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
      if (!bearer) {
        return jsonResponse({ ok: false, error: 'Authentification Firebase requise.' }, 401);
      }
      let identity;
      try {
        identity = await verifyFirebaseIdToken(bearer, env.FIREBASE_PROJECT_ID || 'jittery-gauge-jdrm3');
      } catch (err) {
        return jsonResponse({ ok: false, error: err instanceof Error ? err.message : 'Identité non vérifiée.' }, 401);
      }

      const limitRes = checkRateLimit(`call_push:${identity.uid}`, 12, 60 * 1000);
      if (!limitRes.allowed) {
        return jsonResponse({ ok: false, error: `Trop de notifications envoyées. Patientez ${limitRes.retryAfterSec} s.` }, 429);
      }

      const parsed = await readJsonSafe(request);
      if (!parsed.ok) return parsed.response;
      const callId = String(parsed.data.callId || '').trim();
      const callerName = String(parsed.data.callerName || identity.name || 'Appelant Bookly').slice(0, 100);
      const salonName = String(parsed.data.salonName || '').slice(0, 100);
      const tokens = Array.isArray(parsed.data.deviceTokens)
        ? parsed.data.deviceTokens.map((x) => String(x || ''))
        : [];
      if (!/^[a-zA-Z0-9_-]{6,128}$/.test(callId)) {
        return jsonResponse({ ok: false, error: 'Identifiant d’appel invalide.' }, 400);
      }

      const pushResult = await sendFcmCallPush({
        serviceAccountJson: env.FCM_SERVICE_ACCOUNT_JSON,
        deviceTokens: tokens,
        data: {
          type: 'bookly_incoming_call',
          callId,
          callerUid: identity.uid,
          callerName,
          salonName,
          transport: 'webrtc_p2p',
          createdAt: new Date().toISOString(),
        },
      });
      return jsonResponse(pushResult, pushResult.status === 'fcm_not_configured' ? 503 : pushResult.ok ? 200 : 400);
    }

    if (pathname === '/api/calls/ws' && method === 'GET') {
      if (!env.CALL_ROOMS) {
        return jsonResponse({ ok: false, error: 'Durable Objects CALL_ROOMS non activé sur cet environnement.' }, 503);
      }
      const callId = url.searchParams.get('callId') || '';
      if (!/^[a-zA-Z0-9_-]{6,128}$/.test(callId)) {
        return jsonResponse({ ok: false, error: 'Identifiant de salle invalide.' }, 400);
      }
      const stub = env.CALL_ROOMS.get(env.CALL_ROOMS.idFromName(callId));
      return stub.fetch(request);
    }

    return jsonResponse({ ok: false, error: 'Route API introuvable.' }, 404);
  },
};
