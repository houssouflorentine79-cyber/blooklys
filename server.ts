import express from 'express';
import dotenv from 'dotenv';
import path from 'path';
import fs from 'fs';
import crypto from 'crypto';
import { fileURLToPath } from 'url';
import { createServer as createViteServer } from 'vite';
import { GoogleGenAI } from '@google/genai';
import {
  buildIceConfig,
  checkRateLimit,
  sendFcmCallPush,
  signEphemeralCallToken,
  verifyFirebaseIdToken,
} from './worker/firebaseJwt.ts';
import {
  buildServerVersionResponse,
  fetchPublicAppReleaseConfig,
  isVerifiedSuperAdminEmail,
  validateMediaUploadMetadata,
  validateReleasePayload,
} from './worker/appReleaseCheck.ts';

dotenv.config();

const DEV_CALL_SIGNING_SECRET =
  process.env.CALL_SIGNING_SECRET?.trim() || crypto.randomBytes(32).toString('hex');

function getGeminiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) return null;
  return new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
}

const ALLOWED_AD_DOMAINS = new Set([
  'untimely-hello.com',
  'bauval.org',
  'n6wxm.com',
  'pagead2.googlesyndication.com',
  'googleads.g.doubleclick.net',
  'connect.facebook.net',
]);

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const PORT = Number(process.env.PORT || 3000);

app.disable('x-powered-by');
app.use(express.json({ limit: '1mb' }));

// Security headers for iframe-compatible modern SPA/PWA (microphone allowed on self for Bookly Call WebRTC)
app.use((_req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(self), geolocation=(self)');
  next();
});

function isSafeHttpUrl(raw: unknown): boolean {
  if (typeof raw !== 'string' || !raw.trim() || raw.length > 1000) return false;
  try {
    const parsed = new URL(raw.trim());
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

// Health check (non-secret runtime & service readiness summary)
app.get('/api/health', (_req, res) => {
  const b2Ready = Boolean(
    process.env.B2_ENDPOINT?.trim() &&
      process.env.B2_BUCKET_NAME?.trim() &&
      process.env.B2_KEY_ID?.trim() &&
      process.env.B2_APPLICATION_KEY?.trim(),
  );
  const voiceReady = Boolean(
    process.env.LIVEKIT_URL?.trim() &&
      process.env.LIVEKIT_API_KEY?.trim() &&
      process.env.LIVEKIT_API_SECRET?.trim(),
  );
  res.json({
    status: 'ok',
    service: 'bookly-api',
    runtime: 'node-express',
    timestamp: new Date().toISOString(),
    readiness: {
      storageB2: b2Ready,
      paymentsStripe: Boolean(process.env.STRIPE_SECRET_KEY?.trim()),
      aiGemini: Boolean(process.env.GEMINI_API_KEY?.trim()),
      voipLivekit: voiceReady,
      gsmFallback: false,
      adDomainsAllowlisted: ALLOWED_AD_DOMAINS.size,
      appCheckClientEnvConfigured: Boolean(process.env.VITE_RECAPTCHA_SITE_KEY?.trim()),
    },
  });
});

// Centralized automation queue readiness status (idempotency & retry policy metadata)
app.get('/api/automations/queue-status', (_req, res) => {
  res.json({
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
});

function maskKey(val?: string | null): string | null {
  if (!val) return null;
  const trimmed = val.trim();
  if (trimmed.length < 6) return '••••••';
  return `${trimmed.slice(0, 2)}••••••••${trimmed.slice(-2)}`;
}

// Check real Backlabz / Backblaze B2 configuration status (never exposes secrets)
app.get('/api/storage/status', (_req, res) => {
  const endpoint = process.env.B2_ENDPOINT?.trim() || '';
  const bucket = process.env.B2_BUCKET_NAME?.trim() || '';
  const keyId = process.env.B2_KEY_ID?.trim() || '';
  const appKey = process.env.B2_APPLICATION_KEY?.trim() || '';
  const configured = Boolean(endpoint && bucket && keyId && appKey);
  res.json({
    provider: 'backblaze_b2',
    configured,
    b2Configured: configured,
    r2Configured: false,
    bucketName: bucket || null,
    region: process.env.B2_REGION?.trim() || null,
    endpoint: endpoint || null,
    publicBaseUrl: process.env.B2_PUBLIC_BASE_URL?.trim() || null,
    maskedKeyId: maskKey(keyId),
    maskedAppKey: maskKey(appKey),
    missingVars: [
      !endpoint && 'B2_ENDPOINT',
      !bucket && 'B2_BUCKET_NAME',
      !keyId && 'B2_KEY_ID',
      !appKey && 'B2_APPLICATION_KEY',
    ].filter(Boolean),
  });
});

// Live Backblaze B2 verification & usage check (strictly server-side, never stores/logs raw secrets)
app.post('/api/storage/b2/verify', async (req, res) => {
  const startedAt = Date.now();
  const body = req.body ?? {};
  const mode = body.mode === 'key_only' ? 'key_only' : 'full';
  const rawKeyId = (typeof body.keyId === 'string' && body.keyId.trim()) || process.env.B2_KEY_ID?.trim() || '';
  const rawAppKey =
    (typeof body.applicationKey === 'string' && body.applicationKey.trim()) ||
    process.env.B2_APPLICATION_KEY?.trim() ||
    '';
  const bucketName =
    (typeof body.bucketName === 'string' && body.bucketName.trim()) ||
    process.env.B2_BUCKET_NAME?.trim() ||
    '';
  const region =
    (typeof body.region === 'string' && body.region.trim()) ||
    process.env.B2_REGION?.trim() ||
    '';
  const endpoint =
    (typeof body.endpoint === 'string' && body.endpoint.trim()) ||
    process.env.B2_ENDPOINT?.trim() ||
    '';

  if (rawKeyId.length > 128 || rawAppKey.length > 200 || bucketName.length > 120 || region.length > 60) {
    res.status(400).json({ ok: false, error: 'Paramètres Backblaze B2 invalides.' });
    return;
  }
  if (!rawKeyId || !rawAppKey) {
    res.status(400).json({
      ok: false,
      configured: false,
      latencyMs: Date.now() - startedAt,
      error: 'Renseignez Key ID et Application Key (ou configurez B2_KEY_ID et B2_APPLICATION_KEY côté serveur).',
    });
    return;
  }

  try {
    const basicAuth = Buffer.from(`${rawKeyId}:${rawAppKey}`).toString('base64');
    const authResp = await fetch('https://api.backblazeb2.com/b2api/v2/b2_authorize_account', {
      method: 'GET',
      headers: { Authorization: `Basic ${basicAuth}` },
    });

    if (!authResp.ok) {
      res.status(200).json({
        ok: false,
        verified: false,
        maskedKeyId: maskKey(rawKeyId),
        maskedAppKey: maskKey(rawAppKey),
        latencyMs: Date.now() - startedAt,
        error: `Authentification Backblaze B2 refusée (HTTP ${authResp.status}). Vérifiez Key ID et Application Key.`,
      });
      return;
    }

    const authData = (await authResp.json()) as {
      accountId: string;
      authorizationToken: string;
      apiUrl: string;
      allowed?: { bucketId?: string; bucketName?: string; capabilities?: string[] };
    };

    let bucketId = authData.allowed?.bucketId || null;
    let resolvedBucketName = bucketName || authData.allowed?.bucketName || '';

    // Verify bucket access if apiUrl returned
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
        // non-blocking if key lacks listFiles
      }
    }

    res.json({
      ok: true,
      verified: true,
      bucketName: resolvedBucketName || bucketName || null,
      region: region || null,
      endpoint: endpoint || null,
      maskedKeyId: maskKey(rawKeyId),
      maskedAppKey: maskKey(rawAppKey),
      fileCount,
      usedBytes,
      latencyMs: Date.now() - startedAt,
      message: mode === 'key_only' ? 'Clé Backblaze B2 vérifiée.' : 'Connexion Backblaze B2 réussie.',
      usedServerEnv: !(typeof body.keyId === 'string' && body.keyId.trim()),
    });
  } catch (err) {
    res.status(200).json({
      ok: false,
      verified: false,
      maskedKeyId: maskKey(rawKeyId),
      maskedAppKey: maskKey(rawAppKey),
      latencyMs: Date.now() - startedAt,
      error: err instanceof Error ? err.message : 'Erreur réseau lors de la vérification Backblaze B2.',
    });
  }
});

// Validate media upload metadata before saving (ready for B2 S3 presigned URLs)
app.post('/api/media/validate-upload', (req, res) => {
  const check = validateMediaUploadMetadata(req.body ?? {});
  if (!check.ok) {
    res.status(400).json({ ok: false, error: check.error });
    return;
  }
  const configured = Boolean(
    process.env.B2_ENDPOINT?.trim() &&
      process.env.B2_BUCKET_NAME?.trim() &&
      process.env.B2_KEY_ID?.trim() &&
      process.env.B2_APPLICATION_KEY?.trim(),
  );

  res.json({
    ok: true,
    b2Configured: configured,
    safeFilename: check.safeFilename,
    targetPrefix: check.targetPrefix,
    contentType: check.contentType,
    sizeBytes: check.sizeBytes,
    message: configured
      ? 'Fichier validé et prêt pour téléversement B2.'
      : 'Validation réussie. Renseignez les variables B2 côté serveur pour activer le téléversement direct.',
  });
});

// Public authoritative app version & mandatory update check (non-secret)
app.get('/api/app/version', async (req, res) => {
  const config = await fetchPublicAppReleaseConfig({
    projectId: process.env.FIREBASE_PROJECT_ID,
    databaseId: process.env.FIRESTORE_DATABASE_ID,
  });
  res.json(
    buildServerVersionResponse({
      config,
      installedVersion: typeof req.query.version === 'string' ? req.query.version : null,
      platform: typeof req.query.platform === 'string' ? req.query.platform : null,
    }),
  );
});

// Super Admin server-side validation for publishing/rolling back an APK release
app.post('/api/app/validate-release', async (req, res) => {
  const authHeader = String(req.headers.authorization || '');
  const bearer = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  if (!bearer) {
    res.status(401).json({ ok: false, error: 'Authentification Super Admin requise.' });
    return;
  }
  try {
    const identity = await verifyFirebaseIdToken(bearer, process.env.FIREBASE_PROJECT_ID || 'jittery-gauge-jdrm3');
    if (!isVerifiedSuperAdminEmail(identity.email, identity.emailVerified)) {
      res.status(403).json({ ok: false, error: 'Accès réservé au Super Administrateur vérifié.' });
      return;
    }
  } catch (err) {
    res.status(401).json({ ok: false, error: err instanceof Error ? err.message : 'Jeton invalide.' });
    return;
  }
  const checked = validateReleasePayload((req.body ?? {}) as Record<string, unknown>);
  if (!checked.ok) {
    res.status(400).json({ ok: false, error: checked.error });
    return;
  }
  res.json({ ok: true, release: checked.release, checkedAt: new Date().toISOString() });
});

// Check Stripe readiness for Phase 2 monetization (never exposes secrets)
app.get('/api/payments/status', (_req, res) => {
  const configured = Boolean(process.env.STRIPE_SECRET_KEY?.trim());
  const webhookConfigured = Boolean(process.env.STRIPE_WEBHOOK_SECRET?.trim());
  const priceEur = Number(process.env.STRIPE_SUBSCRIPTION_PRICE_EUR || 15);
  res.json({
    provider: 'stripe',
    configured,
    webhookConfigured,
    priceEur: Number.isFinite(priceEur) && priceEur > 0 ? priceEur : 15,
    billingPeriodMonths: 3,
    trialDays: 30,
    cardStoragePolicy: 'never_stored_on_server',
  });
});

// Prepare Stripe Checkout intent for Phase 2 subscription (15 EUR / 3 months)
app.post('/api/payments/create-subscription-intent', (req, res) => {
  const { salonId, salonName } = req.body ?? {};
  if (typeof salonId !== 'string' || !/^[a-zA-Z0-9_-]{3,128}$/.test(salonId)) {
    res.status(400).json({ ok: false, error: 'Identifiant de salon invalide.' });
    return;
  }
  if (typeof salonName !== 'string' || !salonName.trim() || salonName.length > 120) {
    res.status(400).json({ ok: false, error: 'Nom de salon invalide.' });
    return;
  }
  const hasStripe = Boolean(process.env.STRIPE_SECRET_KEY?.trim());
  if (!hasStripe) {
    res.status(200).json({
      ok: false,
      configured: false,
      amountEur: 15,
      periodMonths: 3,
      message:
        'Stripe n’est pas encore configuré sur le serveur. Ajoutez STRIPE_SECRET_KEY et STRIPE_WEBHOOK_SECRET dans les secrets d’environnement pour activer le paiement en ligne sécurisé.',
    });
    return;
  }

  // Real Stripe API integration point (no card numbers ever touch this server)
  res.status(501).json({
    ok: false,
    configured: true,
    amountEur: 15,
    periodMonths: 3,
    message: 'Clé Stripe détectée : connectez le webhook /api/webhooks/stripe avec votre ID de prix récurrent.',
  });
});

// Server-side validation of booking time & slot format (paired with Firestore transaction lock)
app.post('/api/bookings/verify-slot', (req, res) => {
  const { salonId, staffId, date, time } = req.body ?? {};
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
    res.status(400).json({ ok: false, error: 'Paramètres de créneau invalides.' });
    return;
  }

  const slotDateTime = new Date(`${date}T${time}:00`);
  if (Number.isNaN(slotDateTime.getTime())) {
    res.status(400).json({ ok: false, error: 'Date ou heure invalide.' });
    return;
  }

  const now = new Date();
  const minBookingTime = new Date(now.getTime() - 15 * 60 * 1000);
  if (slotDateTime < minBookingTime) {
    res.status(400).json({ ok: false, error: 'Ce créneau est déjà passé.' });
    return;
  }

  const slotKey = `${salonId}__${staffId}__${date}__${time.replace(':', '-')}`;
  res.json({ ok: true, slotKey, verifiedAt: now.toISOString() });
});

// Server-side ad URL & embed snippet validator (defense-in-depth alongside sandboxed iframe)
app.post('/api/ads/sanitize-check', (req, res) => {
  const { targetUrl, imageUrl, network, embedCode } = req.body ?? {};
  const allowedNetworks = new Set(['direct', 'adsense', 'meta', 'hilltopads', 'monetag', 'other']);
  const errors: string[] = [];

  if (targetUrl && !isSafeHttpUrl(targetUrl)) {
    errors.push('L’URL cible doit commencer par https:// ou http://.');
  }
  if (imageUrl && !isSafeHttpUrl(imageUrl) && !(typeof imageUrl === 'string' && imageUrl.startsWith('/'))) {
    errors.push('L’URL de l’image doit être HTTPS/HTTP ou locale.');
  }
  if (network && !allowedNetworks.has(network)) {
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

  const detectedHosts: string[] = [];
  if (typeof embedCode === 'string' && embedCode.trim()) {
    const urlMatches = embedCode.match(/(?:https?:)?\/\/[a-zA-Z0-9.-]+/g) || [];
    for (const raw of urlMatches) {
      try {
        const normalized = raw.startsWith('//') ? `https:${raw}` : raw;
        const host = new URL(normalized).hostname.toLowerCase();
        detectedHosts.push(host);
        if (!ALLOWED_AD_DOMAINS.has(host) && !Array.from(ALLOWED_AD_DOMAINS).some((d) => host.endsWith(`.${d}`))) {
          errors.push(`Domaine externe non autorisé dans la liste blanche : ${host}.`);
        }
      } catch {
        // ignore malformed match
      }
    }
  }

  res.json({
    ok: errors.length === 0,
    sandboxMode: 'iframe-isolated-no-same-origin',
    allowedDomains: Array.from(ALLOWED_AD_DOMAINS),
    detectedHosts: Array.from(new Set(detectedHosts)),
    errors,
  });
});

// ==================== BOOKLY VOICE — 100% INTERNET VoIP / AI ====================

function isWithinAllowedHours(nowHHMM: string, start: string, end: string): boolean {
  if (!/^\d{2}:\d{2}$/.test(start) || !/^\d{2}:\d{2}$/.test(end)) return true;
  if (start <= end) {
    return nowHHMM >= start && nowHHMM <= end;
  }
  return nowHHMM >= start || nowHHMM <= end;
}

// Honest real readiness status (never fakes VoIP or GSM fallback)
app.get('/api/voice/status', (_req, res) => {
  const geminiConfigured = Boolean(process.env.GEMINI_API_KEY?.trim());
  const livekitUrl = process.env.LIVEKIT_URL?.trim() || '';
  const livekitKey = process.env.LIVEKIT_API_KEY?.trim() || '';
  const livekitSecret = process.env.LIVEKIT_API_SECRET?.trim() || '';
  const livekitConfigured = Boolean(livekitUrl && livekitKey && livekitSecret);
  const turnConfigured = Boolean(process.env.TURN_SERVER_URL?.trim());
  const fcmConfigured = Boolean(process.env.FCM_SERVER_KEY?.trim());
  const apnsVoipConfigured = Boolean(
    process.env.APNS_VOIP_KEY_ID?.trim() && process.env.APNS_VOIP_TEAM_ID?.trim(),
  );

  const missingVars = [
    !geminiConfigured && 'GEMINI_API_KEY',
    !livekitUrl && 'LIVEKIT_URL',
    !livekitKey && 'LIVEKIT_API_KEY',
    !livekitSecret && 'LIVEKIT_API_SECRET',
    !turnConfigured && 'TURN_SERVER_URL',
    !fcmConfigured && 'FCM_SERVER_KEY',
    !apnsVoipConfigured && 'APNS_VOIP_KEY_ID / APNS_VOIP_TEAM_ID',
  ].filter(Boolean);

  res.json({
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
    missingVars,
    costEstimatesEur: {
      voipPerMinute: 0.008,
      aiConversationalPerMinute: 0.025,
      estimatedPer30sReminderCall: 0.02,
      note: 'Estimations indicatives (LiveKit Cloud + STUN/TURN + IA vocale). Aucun coût externe tant que les clés serveur ne sont pas activées.',
    },
  });
});

// Real server-side Gemini AI conversational NLU for Bookly Voice (Interactions API, store: false)
app.post('/api/voice/respond', async (req, res) => {
  const {
    userMessage,
    role = 'client',
    salonName = 'votre salon',
    serviceName = 'votre prestation',
    appointmentDate = '',
    appointmentTime = '',
    language = 'fr',
  } = req.body ?? {};

  if (typeof userMessage !== 'string' || !userMessage.trim() || userMessage.length > 600) {
    res.status(400).json({ ok: false, error: 'Message vocal ou texte invalide (1 à 600 caractères).' });
    return;
  }

  const ai = getGeminiClient();
  if (!ai) {
    res.status(503).json({
      ok: false,
      error: 'GEMINI_API_KEY n’est pas configurée côté serveur. Ajoutez-la dans Settings > Secrets pour activer l’IA Bookly Voice.',
    });
    return;
  }

  const targetLang = language === 'en' ? 'anglais' : language === 'es' ? 'espagnol' : 'français';
  const systemInstruction = [
    `Tu es BOOKLY VOICE, l'assistant vocal IA officiel de Bookly (appels 100 % Internet VoIP/WebRTC, jamais GSM).`,
    `Réponds brièvement, chaleureusement et naturellement en ${targetLang} (max 2 phrases courtes adaptées à la lecture vocale).`,
    `Interlocuteur : ${role === 'salon' ? 'responsable du salon' : 'client'}.`,
    `Contexte rendez-vous : Salon "${String(salonName).slice(0, 100)}", prestation "${String(serviceName).slice(0, 100)}", date "${String(appointmentDate).slice(0, 20)}", heure "${String(appointmentTime).slice(0, 10)}".`,
    `Ne promets jamais une attente nulle. Ne modifie ou n'annule jamais un rendez-vous sans confirmation explicite.`,
    `Classe précisément l'intention de l'utilisateur dans le JSON demandé.`,
  ].join('\n');

  try {
    const interaction = await ai.interactions.create({
      model: 'gemini-helium',
      input: userMessage.trim(),
      system_instruction: systemInstruction,
      store: false,
      generation_config: { thinking_level: 'low' },
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            intent: {
              type: 'string',
              enum: [
                'confirm',
                'cancel',
                'late',
                'reschedule',
                'repeat',
                'question',
                'human_handoff',
                'acknowledge_salon',
                'unknown',
              ],
            },
            delayMinutes: { type: 'integer' },
            suggestedAction: { type: 'string' },
            spokenReply: { type: 'string' },
            confidence: { type: 'number' },
            requiresConfirmation: { type: 'boolean' },
          },
          required: ['intent', 'spokenReply', 'suggestedAction', 'requiresConfirmation'],
        },
      },
    });

    const rawText = interaction.output_text?.trim();
    if (!rawText) {
      res.status(502).json({ ok: false, error: 'Réponse vide reçue du modèle Bookly Voice.' });
      return;
    }

    const parsed = JSON.parse(rawText);
    res.json({
      ok: true,
      provider: 'gemini-helium',
      ...parsed,
    });
  } catch (err) {
    res.status(502).json({
      ok: false,
      error: err instanceof Error ? err.message : 'Erreur lors de l’appel à l’IA Bookly Voice.',
    });
  }
});

// Server-side Internet VoIP call dispatch guardrails (NO GSM fallback, honest readiness check)
app.post('/api/voice/call/dispatch', (req, res) => {
  const {
    idempotencyKey,
    targetRole = 'client',
    triggerEvent = 'reminder_30m',
    voiceConsent = false,
    enabled = false,
    allowedHoursStart = '08:00',
    allowedHoursEnd = '21:00',
    maxBudgetEur = 0,
    currentSpendEur = 0,
    autoPauseOnBudgetExceeded = true,
    deviceOnline = true,
    salonName = '',
    serviceName = '',
    appointmentTime = '',
  } = req.body ?? {};

  if (typeof idempotencyKey !== 'string' || idempotencyKey.length < 3 || idempotencyKey.length > 180) {
    res.status(400).json({ ok: false, error: 'Clé d’idempotence invalide.' });
    return;
  }

  const baseResult = {
    transport: 'voip_webrtc',
    gsmFallback: false,
    idempotencyKey,
    targetRole: targetRole === 'salon' ? 'salon' : 'client',
    triggerEvent: String(triggerEvent).slice(0, 60),
    estimatedCostEur: 0,
    checkedAt: new Date().toISOString(),
  };

  if (!enabled) {
    res.json({
      ok: false,
      status: 'failed',
      error: 'Bookly Voice est actuellement désactivé dans les paramètres globaux.',
      ...baseResult,
    });
    return;
  }

  if (!voiceConsent && targetRole === 'client') {
    res.json({
      ok: false,
      status: 'consent_denied',
      error: 'Le client n’a pas autorisé les appels vocaux VoIP Bookly Voice.',
      ...baseResult,
    });
    return;
  }

  if (!deviceOnline) {
    res.json({
      ok: false,
      status: 'offline_device',
      error: 'Appareil hors ligne ou inaccessible : appel VoIP impossible (aucun basculement GSM). Notification in-app recommandée.',
      ...baseResult,
    });
    return;
  }

  if (autoPauseOnBudgetExceeded && Number(currentSpendEur) >= Number(maxBudgetEur)) {
    res.json({
      ok: false,
      status: 'budget_blocked',
      error: 'Budget maximum Bookly Voice atteint : appels sortants suspendus automatiquement.',
      ...baseResult,
    });
    return;
  }

  const now = new Date();
  const hhmm = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
  if (!isWithinAllowedHours(hhmm, String(allowedHoursStart), String(allowedHoursEnd))) {
    res.json({
      ok: false,
      status: 'failed',
      error: `Hors plage horaire autorisée (${allowedHoursStart} – ${allowedHoursEnd}).`,
      ...baseResult,
    });
    return;
  }

  const livekitReady = Boolean(
    process.env.LIVEKIT_URL?.trim() &&
      process.env.LIVEKIT_API_KEY?.trim() &&
      process.env.LIVEKIT_API_SECRET?.trim(),
  );

  if (!livekitReady) {
    res.json({
      ok: false,
      status: 'voip_not_configured',
      error:
        'Infrastructure VoIP LiveKit non configurée côté serveur. Renseignez LIVEKIT_URL, LIVEKIT_API_KEY et LIVEKIT_API_SECRET (plus FCM/APNs PushKit pour réveiller une application fermée). Aucun appel simulé ni GSM déclenché.',
      scriptPreview:
        targetRole === 'salon'
          ? `Bonjour ! Nouvelle notification Bookly pour ${salonName || 'votre salon'} (${serviceName || 'prestation'} à ${appointmentTime || 'heure prévue'}).`
          : `Bonjour ! Ici Bookly Voice. Rappel pour votre rendez-vous au salon ${salonName || ''} à ${appointmentTime || ''} (${serviceName || ''}). Pouvez-vous confirmer votre présence ?`,
      ...baseResult,
    });
    return;
  }

  // Real LiveKit dispatch point when server secrets are configured
  res.status(501).json({
    ok: false,
    status: 'queued',
    error: 'Clés LiveKit détectées : connectez votre room webhook et les jetons PushKit/FCM natifs pour émettre la sonnerie VoIP.',
    ...baseResult,
  });
});

// Centralized idempotent automation event validator
app.post('/api/automations/dispatch', (req, res) => {
  const { eventType, idempotencyKey, payloadSummary } = req.body ?? {};
  const allowedEvents = new Set([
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
  ]);
  if (typeof eventType !== 'string' || !allowedEvents.has(eventType)) {
    res.status(400).json({ ok: false, error: 'Type d’événement inconnu.' });
    return;
  }
  if (typeof idempotencyKey !== 'string' || idempotencyKey.length < 3 || idempotencyKey.length > 180) {
    res.status(400).json({ ok: false, error: 'Clé d’idempotence invalide.' });
    return;
  }
  res.json({
    ok: true,
    eventType,
    idempotencyKey,
    status: 'processed',
    summary: typeof payloadSummary === 'string' ? payloadSummary.slice(0, 400) : '',
    processedAt: new Date().toISOString(),
  });
});

// ==================== BOOKLY CALL — PROPRIETARY WEBRTC VoIP ====================

app.get('/api/calls/status', (_req, res) => {
  const hasCfTurn = Boolean(
    process.env.CLOUDFLARE_TURN_KEY_ID?.trim() && process.env.CLOUDFLARE_TURN_API_TOKEN?.trim(),
  );
  const hasCoturnRest = Boolean(
    process.env.TURN_SERVER_URL?.trim() && process.env.TURN_STATIC_SECRET?.trim(),
  );
  const hasLegacyTurn = Boolean(
    process.env.TURN_SERVER_URL?.trim() &&
      process.env.TURN_USERNAME?.trim() &&
      process.env.TURN_CREDENTIAL?.trim(),
  );
  const hasFcmV1 = Boolean(process.env.FCM_SERVICE_ACCOUNT_JSON?.trim());
  const hasLegacyFcm = Boolean(process.env.FCM_SERVER_KEY?.trim());
  res.json({
    ok: true,
    service: 'bookly-call',
    transport: 'webrtc_p2p_with_optional_turn',
    gsmFallback: false,
    signalingEngine: 'firestore_realtime_fallback',
    durableObjectsReady: false,
    ephemeralTokenReady: true,
    iceRestartSupported: true,
    stunReady: true,
    turnConfigured: hasCfTurn || hasCoturnRest || hasLegacyTurn,
    turnProvider: hasCfTurn
      ? 'cloudflare_turn'
      : hasCoturnRest
        ? 'coturn_rest'
        : hasLegacyTurn
          ? 'static_env'
          : 'none',
    fcmConfigured: hasFcmV1 || hasLegacyFcm,
    fcmMode: hasFcmV1 ? 'http_v1' : hasLegacyFcm ? 'legacy_key_only' : 'none',
    closedAppRingingReady: false,
    closedAppNote:
      'En mode prévisualisation Node, la signalisation passe par Firestore sécurisé. En production Cloudflare, activez le Durable Object BooklyCallRoom.',
  });
});

app.get('/api/calls/ice-config', async (req, res) => {
  const authHeader = String(req.headers.authorization || '');
  const bearer = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  if (!bearer) {
    res.status(401).json({ ok: false, error: 'Authentification Firebase requise.' });
    return;
  }
  try {
    await verifyFirebaseIdToken(bearer, process.env.FIREBASE_PROJECT_ID || 'jittery-gauge-jdrm3');
  } catch (err) {
    res.status(401).json({ ok: false, error: err instanceof Error ? err.message : 'Jeton invalide.' });
    return;
  }
  const iceConfig = await buildIceConfig({
    TURN_SERVER_URL: process.env.TURN_SERVER_URL,
    TURN_STATIC_SECRET: process.env.TURN_STATIC_SECRET,
    TURN_USERNAME: process.env.TURN_USERNAME,
    TURN_CREDENTIAL: process.env.TURN_CREDENTIAL,
    CLOUDFLARE_TURN_KEY_ID: process.env.CLOUDFLARE_TURN_KEY_ID,
    CLOUDFLARE_TURN_API_TOKEN: process.env.CLOUDFLARE_TURN_API_TOKEN,
  });
  res.json({ ok: true, ...iceConfig });
});

app.post('/api/calls/session', async (req, res) => {
  const authHeader = String(req.headers.authorization || '');
  const bearer = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  if (!bearer) {
    res.status(401).json({ ok: false, error: 'Authentification Firebase obligatoire pour lancer un appel.' });
    return;
  }
  let identity;
  try {
    identity = await verifyFirebaseIdToken(bearer, process.env.FIREBASE_PROJECT_ID || 'jittery-gauge-jdrm3');
  } catch (err) {
    res.status(401).json({ ok: false, error: err instanceof Error ? err.message : 'Identité non vérifiée.' });
    return;
  }

  const limitRes = checkRateLimit(`call_init:${identity.uid}`, 12, 60 * 1000);
  if (!limitRes.allowed) {
    res.status(429).json({ ok: false, error: `Trop d’appels initiés. Réessayez dans ${limitRes.retryAfterSec} s.` });
    return;
  }

  const calleeId = String(req.body?.calleeId || '').trim();
  const salonId = String(req.body?.salonId || '').trim().slice(0, 128);
  const requestedCallId = String(req.body?.callId || '').trim();
  if (!calleeId || !/^[a-zA-Z0-9_-]{3,128}$/.test(calleeId)) {
    res.status(400).json({ ok: false, error: 'Destinataire invalide.' });
    return;
  }
  if (calleeId === identity.uid) {
    res.status(400).json({ ok: false, error: 'Impossible de vous appeler vous-même.' });
    return;
  }

  const callId =
    requestedCallId && /^[a-zA-Z0-9_-]{6,128}$/.test(requestedCallId)
      ? requestedCallId
      : `call_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;

  const callerToken = await signEphemeralCallToken(
    {
      callId,
      uid: identity.uid,
      peerUid: calleeId,
      role: 'caller',
      salonId: salonId || undefined,
      roomType: 'p2p_1to1',
    },
    DEV_CALL_SIGNING_SECRET,
    900,
  );
  const iceConfig = await buildIceConfig({
    TURN_SERVER_URL: process.env.TURN_SERVER_URL,
    TURN_STATIC_SECRET: process.env.TURN_STATIC_SECRET,
    TURN_USERNAME: process.env.TURN_USERNAME,
    TURN_CREDENTIAL: process.env.TURN_CREDENTIAL,
    CLOUDFLARE_TURN_KEY_ID: process.env.CLOUDFLARE_TURN_KEY_ID,
    CLOUDFLARE_TURN_API_TOKEN: process.env.CLOUDFLARE_TURN_API_TOKEN,
  });

  res.json({
    ok: true,
    callId,
    callerUid: identity.uid,
    calleeUid: calleeId,
    roomType: 'p2p_1to1',
    signalingMode: 'firestore_fallback',
    wsUrl: null,
    callerToken: callerToken.token,
    expiresAt: callerToken.expiresAt,
    iceConfig,
  });
});

app.post('/api/calls/join', async (req, res) => {
  const authHeader = String(req.headers.authorization || '');
  const bearer = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  if (!bearer) {
    res.status(401).json({ ok: false, error: 'Authentification Firebase obligatoire.' });
    return;
  }
  let identity;
  try {
    identity = await verifyFirebaseIdToken(bearer, process.env.FIREBASE_PROJECT_ID || 'jittery-gauge-jdrm3');
  } catch (err) {
    res.status(401).json({ ok: false, error: err instanceof Error ? err.message : 'Identité non vérifiée.' });
    return;
  }

  const limitRes = checkRateLimit(`call_join:${identity.uid}`, 24, 60 * 1000);
  if (!limitRes.allowed) {
    res.status(429).json({ ok: false, error: `Trop de tentatives. Réessayez dans ${limitRes.retryAfterSec} s.` });
    return;
  }

  const callId = String(req.body?.callId || '').trim();
  const peerId = String(req.body?.peerId || '').trim();
  const salonId = String(req.body?.salonId || '').trim().slice(0, 128);
  const role = req.body?.role === 'caller' ? 'caller' : 'callee';

  if (!/^[a-zA-Z0-9_-]{6,128}$/.test(callId) || !/^[a-zA-Z0-9_-]{3,128}$/.test(peerId) || peerId === identity.uid) {
    res.status(400).json({ ok: false, error: 'Paramètres d’appel invalides.' });
    return;
  }

  const token = await signEphemeralCallToken(
    { callId, uid: identity.uid, peerUid: peerId, role, salonId: salonId || undefined, roomType: 'p2p_1to1' },
    DEV_CALL_SIGNING_SECRET,
    900,
  );
  const iceConfig = await buildIceConfig({
    TURN_SERVER_URL: process.env.TURN_SERVER_URL,
    TURN_STATIC_SECRET: process.env.TURN_STATIC_SECRET,
    TURN_USERNAME: process.env.TURN_USERNAME,
    TURN_CREDENTIAL: process.env.TURN_CREDENTIAL,
    CLOUDFLARE_TURN_KEY_ID: process.env.CLOUDFLARE_TURN_KEY_ID,
    CLOUDFLARE_TURN_API_TOKEN: process.env.CLOUDFLARE_TURN_API_TOKEN,
  });

  res.json({
    ok: true,
    callId,
    signalingMode: 'firestore_fallback',
    wsUrl: null,
    token: token.token,
    expiresAt: token.expiresAt,
    iceConfig,
  });
});

app.post('/api/calls/push-notify', async (req, res) => {
  const authHeader = String(req.headers.authorization || '');
  const bearer = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  if (!bearer) {
    res.status(401).json({ ok: false, error: 'Authentification Firebase requise.' });
    return;
  }
  let identity;
  try {
    identity = await verifyFirebaseIdToken(bearer, process.env.FIREBASE_PROJECT_ID || 'jittery-gauge-jdrm3');
  } catch (err) {
    res.status(401).json({ ok: false, error: err instanceof Error ? err.message : 'Identité non vérifiée.' });
    return;
  }
  const limitRes = checkRateLimit(`call_push:${identity.uid}`, 12, 60 * 1000);
  if (!limitRes.allowed) {
    res.status(429).json({ ok: false, error: `Trop de notifications envoyées. Patientez ${limitRes.retryAfterSec} s.` });
    return;
  }
  const callId = String(req.body?.callId || '').trim();
  const callerName = String(req.body?.callerName || identity.name || 'Appelant Bookly').slice(0, 100);
  const salonName = String(req.body?.salonName || '').slice(0, 100);
  const tokens = Array.isArray(req.body?.deviceTokens)
    ? req.body.deviceTokens.map((x: unknown) => String(x || ''))
    : [];
  if (!/^[a-zA-Z0-9_-]{6,128}$/.test(callId)) {
    res.status(400).json({ ok: false, error: 'Identifiant d’appel invalide.' });
    return;
  }
  const pushResult = await sendFcmCallPush({
    serviceAccountJson: process.env.FCM_SERVICE_ACCOUNT_JSON,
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
  res.status(pushResult.status === 'fcm_not_configured' ? 503 : pushResult.ok ? 200 : 400).json(pushResult);
});

async function startServer() {
  const isProd = process.env.NODE_ENV === 'production';

  if (!isProd) {
    const enableHmr = process.env.ENABLE_HMR === 'true';
    if (!enableHmr) {
      app.get('/@vite/client', (_req, res) => {
        res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
        res.setHeader('Cache-Control', 'no-store');
        res.send(`
const sheetsMap = new Map();
const linkSheetsMap = new Map();
if (typeof document !== 'undefined') {
  document.querySelectorAll('style[data-vite-dev-id]').forEach((el) => {
    sheetsMap.set(el.getAttribute('data-vite-dev-id'), el);
  });
  document.querySelectorAll('link[rel="stylesheet"][data-vite-dev-id]').forEach((el) => {
    linkSheetsMap.set(el.getAttribute('data-vite-dev-id'), el);
  });
}
export function updateStyle(id, content) {
  if (typeof document === 'undefined' || linkSheetsMap.has(id)) return;
  let style = sheetsMap.get(id);
  if (!style) {
    style = document.createElement('style');
    style.setAttribute('type', 'text/css');
    style.setAttribute('data-vite-dev-id', id);
    style.textContent = content;
    document.head.appendChild(style);
    sheetsMap.set(id, style);
  } else if (style.textContent !== content) {
    style.textContent = content;
  }
}
export function removeStyle(id) {
  if (typeof document === 'undefined') return;
  if (linkSheetsMap.has(id)) {
    document.querySelectorAll('link[rel="stylesheet"][data-vite-dev-id="' + CSS.escape(id) + '"]').forEach((el) => el.remove());
    linkSheetsMap.delete(id);
  }
  const style = sheetsMap.get(id);
  if (style) {
    document.head.removeChild(style);
    sheetsMap.delete(id);
  }
}
export function injectQuery(url, queryToInject) {
  if (url[0] !== '.' && url[0] !== '/') return url;
  const pathname = url.replace(/[?#].*$/, '');
  const { search, hash } = new URL(url, 'http://vite.dev');
  return pathname + '?' + queryToInject + (search ? '&' + search.slice(1) : '') + hash;
}
export function createHotContext() {
  const noop = () => {};
  return {
    data: {},
    accept: noop,
    acceptExports: noop,
    dispose: noop,
    prune: noop,
    invalidate: noop,
    on: noop,
    off: noop,
    send: noop,
    decline: noop,
  };
}
export class ErrorOverlay extends HTMLElement {
  constructor() { super(); }
  close() {}
}
`);
      });
    }
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: enableHmr ? undefined : false,
        ws: enableHmr ? undefined : false,
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    if (fs.existsSync(distPath)) {
      app.use(express.static(distPath));
      app.get('*', (_req, res) => {
        res.sendFile(path.join(distPath, 'index.html'));
      });
    }
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Bookly server running on http://localhost:${PORT}`);
  });
}

startServer();
