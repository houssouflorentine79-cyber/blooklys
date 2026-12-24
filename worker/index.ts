// Native Cloudflare Workers API handler for BOOKLY (Vite + React + Firebase architecture)
// Keeps full parity with server.ts without Express or Node-only runtime assumptions.

interface AssetsBinding {
  fetch: (request: Request | URL | string) => Promise<Response>;
}

interface R2BucketLike {
  put?: (key: string, value: unknown) => Promise<unknown>;
}

export interface Env {
  ASSETS: AssetsBinding;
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
}

const SECURITY_HEADERS: Record<string, string> = {
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=(self)',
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

    // Health check
    if (pathname === '/api/health' && method === 'GET') {
      return jsonResponse({
        status: 'ok',
        service: 'bookly-worker-api',
        runtime: 'cloudflare-workers',
        timestamp: new Date().toISOString(),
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

      const { filename, contentType, sizeBytes, folder } = parsed.data;
      const allowedTypes = new Set([
        'image/jpeg',
        'image/png',
        'image/webp',
        'image/gif',
        'video/mp4',
        'video/webm',
        'application/pdf',
      ]);
      const allowedFolders = new Set(['logos', 'galleries', 'posts', 'tickets', 'ads']);

      if (typeof filename !== 'string' || !filename.trim() || filename.length > 180) {
        return jsonResponse({ ok: false, error: 'Nom de fichier invalide.' }, 400);
      }
      if (typeof contentType !== 'string' || !allowedTypes.has(contentType)) {
        return jsonResponse({ ok: false, error: 'Type de fichier non autorisé.' }, 400);
      }
      if (
        typeof sizeBytes !== 'number' ||
        !Number.isFinite(sizeBytes) ||
        sizeBytes <= 0 ||
        sizeBytes > 50 * 1024 * 1024
      ) {
        return jsonResponse({ ok: false, error: 'Taille maximale autorisée : 50 Mo.' }, 400);
      }

      const safeFolder = typeof folder === 'string' && allowedFolders.has(folder) ? folder : 'galleries';
      const b2Configured = isB2Configured(env);
      const r2Configured = Boolean(env.BOOKLY_MEDIA);

      return jsonResponse({
        ok: true,
        b2Configured,
        r2Configured,
        targetPrefix: `bookly/${safeFolder}/`,
        message:
          b2Configured || r2Configured
            ? 'Fichier validé et prêt pour téléversement sécurisé.'
            : 'Validation réussie. Configurez B2 ou activez le binding R2 côté serveur pour le stockage externe direct.',
      });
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

    return jsonResponse({ ok: false, error: 'Route API introuvable.' }, 404);
  },
};
