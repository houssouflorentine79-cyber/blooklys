// Pure Web Crypto utilities shared by Cloudflare Workers & Node.js 22+
// - Verifies Firebase ID tokens (RS256) against Google's public JWKs (no firebase-admin / no IAM required)
// - Issues & verifies short-lived HMAC-SHA256 ephemeral call session tokens
// - Generates short-lived TURN REST credentials (RFC draft-uberti-behave-turn-rest) without exposing secrets
// - Lightweight sliding-window rate limiter

const FIREBASE_JWKS_URL =
  'https://www.googleapis.com/robot/v1/metadata/jwk/securetoken@system.gserviceaccount.com';

const DEFAULT_FIREBASE_PROJECT_ID = 'jittery-gauge-jdrm3';

interface CachedJwks {
  keys: JsonWebKey[];
  expiresAt: number;
}

let jwksCache: CachedJwks | null = null;

function base64UrlToUint8Array(input: string): Uint8Array {
  const padded = input.replace(/-/g, '+').replace(/_/g, '/');
  const padLen = (4 - (padded.length % 4)) % 4;
  const binary = atob(padded + '='.repeat(padLen));
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function uint8ArrayToBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
}

function parseJsonBase64Url<T>(segment: string): T {
  const text = new TextDecoder().decode(base64UrlToUint8Array(segment));
  return JSON.parse(text) as T;
}

async function getFirebasePublicKeys(forceRefresh = false): Promise<JsonWebKey[]> {
  const now = Date.now();
  if (!forceRefresh && jwksCache && jwksCache.expiresAt > now) {
    return jwksCache.keys;
  }
  const resp = await fetch(FIREBASE_JWKS_URL);
  if (!resp.ok) {
    throw new Error(`Impossible de récupérer les clés publiques Firebase (HTTP ${resp.status}).`);
  }
  const data = (await resp.json()) as { keys?: JsonWebKey[] };
  if (!Array.isArray(data.keys) || data.keys.length === 0) {
    throw new Error('Jeu de clés publiques Firebase invalide.');
  }
  const cc = resp.headers.get('cache-control') || '';
  const maxAgeMatch = cc.match(/max-age=(\d+)/i);
  const ttlMs = maxAgeMatch ? Math.min(Number(maxAgeMatch[1]) * 1000, 6 * 3600 * 1000) : 3600 * 1000;
  jwksCache = {
    keys: data.keys,
    expiresAt: now + Math.max(60 * 1000, ttlMs),
  };
  return data.keys;
}

export interface VerifiedFirebaseIdentity {
  uid: string;
  email: string;
  emailVerified: boolean;
  name: string;
  exp: number;
}

export async function verifyFirebaseIdToken(
  token: string,
  projectId = DEFAULT_FIREBASE_PROJECT_ID,
  options?: { jwksOverride?: JsonWebKey[] },
): Promise<VerifiedFirebaseIdentity> {
  if (!token || typeof token !== 'string' || token.length > 8192) {
    throw new Error('Jeton Firebase absent ou trop long.');
  }
  const parts = token.split('.');
  if (parts.length !== 3) {
    throw new Error('Format de jeton Firebase invalide.');
  }
  const [headerB64, payloadB64, sigB64] = parts;
  const header = parseJsonBase64Url<{ alg?: string; kid?: string }>(headerB64);
  if (header.alg !== 'RS256' || !header.kid) {
    throw new Error('Algorithme de jeton non autorisé.');
  }

  const payload = parseJsonBase64Url<{
    iss?: string;
    aud?: string;
    sub?: string;
    user_id?: string;
    email?: string;
    email_verified?: boolean;
    name?: string;
    iat?: number;
    exp?: number;
  }>(payloadB64);

  const nowSec = Math.floor(Date.now() / 1000);
  const expectedIss = `https://securetoken.google.com/${projectId}`;
  if (payload.iss !== expectedIss) {
    throw new Error('Émetteur du jeton Firebase invalide.');
  }
  if (payload.aud !== projectId) {
    throw new Error('Audience du jeton Firebase invalide.');
  }
  if (!payload.exp || payload.exp <= nowSec) {
    throw new Error('Jeton Firebase expiré.');
  }
  if (!payload.iat || payload.iat > nowSec + 300) {
    throw new Error('Horodatage de jeton Firebase invalide.');
  }
  const uid = String(payload.sub || payload.user_id || '').trim();
  if (!uid || uid.length > 128) {
    throw new Error('Identifiant utilisateur absent du jeton.');
  }

  const keys = options?.jwksOverride ?? (await getFirebasePublicKeys(false));
  let matchedJwk = keys.find((k) => (k as JsonWebKey & { kid?: string }).kid === header.kid);
  if (!matchedJwk && !options?.jwksOverride) {
    const refreshed = await getFirebasePublicKeys(true);
    matchedJwk = refreshed.find((k) => (k as JsonWebKey & { kid?: string }).kid === header.kid);
  }
  if (!matchedJwk) {
    throw new Error('Clé de signature Firebase introuvable.');
  }

  const cryptoKey = await crypto.subtle.importKey(
    'jwk',
    matchedJwk,
    { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
    false,
    ['verify'],
  );

  const signingInput = new TextEncoder().encode(`${headerB64}.${payloadB64}`);
  const signature = base64UrlToUint8Array(sigB64);
  const valid = await crypto.subtle.verify(
    'RSASSA-PKCS1-v1_5',
    cryptoKey,
    toArrayBuffer(signature),
    toArrayBuffer(signingInput),
  );
  if (!valid) {
    throw new Error('Signature du jeton Firebase invalide.');
  }

  return {
    uid,
    email: String(payload.email || ''),
    emailVerified: Boolean(payload.email_verified),
    name: String(payload.name || '').slice(0, 120),
    exp: payload.exp,
  };
}

export interface EphemeralCallTokenPayload {
  callId: string;
  uid: string;
  peerUid: string;
  role: 'caller' | 'callee' | 'ai';
  salonId?: string;
  roomType: 'p2p_1to1' | 'group_sfu_reserved';
  iat: number;
  exp: number;
  jti: string;
}

async function importHmacKey(secret: string): Promise<CryptoKey> {
  return crypto.subtle.importKey(
    'raw',
    toArrayBuffer(new TextEncoder().encode(secret)),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign', 'verify'],
  );
}

export async function signEphemeralCallToken(
  payload: Omit<EphemeralCallTokenPayload, 'iat' | 'exp' | 'jti'>,
  secret: string,
  ttlSeconds = 900,
): Promise<{ token: string; expiresAt: string; payload: EphemeralCallTokenPayload }> {
  if (!secret || secret.length < 16) {
    throw new Error('Secret de signature Bookly Call manquant ou trop court (min 16 caractères).');
  }
  const nowSec = Math.floor(Date.now() / 1000);
  const boundedTtl = Math.max(60, Math.min(3600, ttlSeconds));
  const randomBytes = new Uint8Array(12);
  crypto.getRandomValues(randomBytes);
  const fullPayload: EphemeralCallTokenPayload = {
    ...payload,
    iat: nowSec,
    exp: nowSec + boundedTtl,
    jti: uint8ArrayToBase64Url(randomBytes),
  };

  const bodyB64 = uint8ArrayToBase64Url(new TextEncoder().encode(JSON.stringify(fullPayload)));
  const key = await importHmacKey(secret);
  const sigBuf = await crypto.subtle.sign(
    'HMAC',
    key,
    toArrayBuffer(new TextEncoder().encode(bodyB64)),
  );
  const token = `${bodyB64}.${uint8ArrayToBase64Url(new Uint8Array(sigBuf))}`;
  return {
    token,
    expiresAt: new Date(fullPayload.exp * 1000).toISOString(),
    payload: fullPayload,
  };
}

export async function verifyEphemeralCallToken(
  token: string,
  secret: string,
): Promise<EphemeralCallTokenPayload> {
  if (!secret || secret.length < 16) {
    throw new Error('Secret de signature non configuré.');
  }
  const parts = String(token || '').split('.');
  if (parts.length !== 2) {
    throw new Error('Format de jeton d’appel invalide.');
  }
  const [bodyB64, sigB64] = parts;
  const key = await importHmacKey(secret);
  const sigBytes = base64UrlToUint8Array(sigB64);
  const valid = await crypto.subtle.verify(
    'HMAC',
    key,
    toArrayBuffer(sigBytes),
    toArrayBuffer(new TextEncoder().encode(bodyB64)),
  );
  if (!valid) {
    throw new Error('Signature du jeton d’appel invalide.');
  }
  const payload = parseJsonBase64Url<EphemeralCallTokenPayload>(bodyB64);
  const nowSec = Math.floor(Date.now() / 1000);
  if (!payload.exp || payload.exp <= nowSec) {
    throw new Error('Jeton d’appel expiré.');
  }
  if (!payload.callId || !payload.uid) {
    throw new Error('Contenu du jeton d’appel incomplet.');
  }
  return payload;
}

export interface IceServerEntry {
  urls: string | string[];
  username?: string;
  credential?: string;
}

export interface BuiltIceConfig {
  iceServers: IceServerEntry[];
  turnConfigured: boolean;
  turnProvider: 'none' | 'cloudflare_turn' | 'coturn_rest' | 'static_env';
  ttlSeconds: number;
  note: string;
}

export const FREE_PUBLIC_STUN_SERVERS: IceServerEntry[] = [
  { urls: ['stun:stun.cloudflare.com:3478', 'stun:stun.l.google.com:19302'] },
];

export async function buildIceConfig(env: {
  TURN_SERVER_URL?: string;
  TURN_STATIC_SECRET?: string;
  TURN_USERNAME?: string;
  TURN_CREDENTIAL?: string;
  CLOUDFLARE_TURN_KEY_ID?: string;
  CLOUDFLARE_TURN_API_TOKEN?: string;
}): Promise<BuiltIceConfig> {
  const ttlSeconds = 600;
  const iceServers: IceServerEntry[] = [...FREE_PUBLIC_STUN_SERVERS];

  // Option 1: Cloudflare Realtime TURN API (ephemeral credentials generated server-side)
  const cfKeyId = env.CLOUDFLARE_TURN_KEY_ID?.trim();
  const cfToken = env.CLOUDFLARE_TURN_API_TOKEN?.trim();
  if (cfKeyId && cfToken) {
    try {
      const resp = await fetch(
        `https://rtc.live.cloudflare.com/v1/turn/keys/${encodeURIComponent(cfKeyId)}/credentials/generate-ice-servers`,
        {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${cfToken}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({ ttl: ttlSeconds }),
        },
      );
      if (resp.ok) {
        const data = (await resp.json()) as { iceServers?: IceServerEntry[] };
        if (Array.isArray(data.iceServers) && data.iceServers.length > 0) {
          return {
            iceServers: data.iceServers,
            turnConfigured: true,
            turnProvider: 'cloudflare_turn',
            ttlSeconds,
            note: 'Identifiants TURN Cloudflare éphémères générés côté serveur (10 min).',
          };
        }
      }
    } catch {
      // Fallback honestly to STUN or Coturn if configured
    }
  }

  // Option 2: Coturn REST API (HMAC-SHA1 time-limited credentials, secret NEVER exposed)
  const turnUrl = env.TURN_SERVER_URL?.trim();
  const turnSecret = env.TURN_STATIC_SECRET?.trim();
  if (turnUrl && turnSecret) {
    const expiry = Math.floor(Date.now() / 1000) + ttlSeconds;
    const username = `${expiry}:bookly`;
    const key = await crypto.subtle.importKey(
      'raw',
      toArrayBuffer(new TextEncoder().encode(turnSecret)),
      { name: 'HMAC', hash: 'SHA-1' },
      false,
      ['sign'],
    );
    const sigBuf = await crypto.subtle.sign(
      'HMAC',
      key,
      toArrayBuffer(new TextEncoder().encode(username)),
    );
    const sigBytes = new Uint8Array(sigBuf);
    let bin = '';
    for (let i = 0; i < sigBytes.length; i++) bin += String.fromCharCode(sigBytes[i]);
    const credential = btoa(bin);
    iceServers.push({
      urls: turnUrl.split(',').map((u) => u.trim()).filter(Boolean),
      username,
      credential,
    });
    return {
      iceServers,
      turnConfigured: true,
      turnProvider: 'coturn_rest',
      ttlSeconds,
      note: 'Identifiants TURN Coturn temporaires (HMAC-SHA1, 10 min).',
    };
  }

  // Option 3: Legacy static env fallback (discouraged in favor of ephemeral TURN)
  if (turnUrl && env.TURN_USERNAME?.trim() && env.TURN_CREDENTIAL?.trim()) {
    iceServers.push({
      urls: turnUrl.split(',').map((u) => u.trim()).filter(Boolean),
      username: env.TURN_USERNAME.trim(),
      credential: env.TURN_CREDENTIAL.trim(),
    });
    return {
      iceServers,
      turnConfigured: true,
      turnProvider: 'static_env',
      ttlSeconds: 0,
      note: 'Relais TURN configuré via variables serveur (recommandation : passer aux jetons temporaires Cloudflare TURN ou Coturn HMAC).',
    };
  }

  return {
    iceServers,
    turnConfigured: false,
    turnProvider: 'none',
    ttlSeconds: 0,
    note: 'Mode STUN public gratuit uniquement (connexion directe P2P). Un relais TURN externe est nécessaire derrière les réseaux 4G/5G ou pare-feux stricts.',
  };
}

// Simple sliding-window in-memory rate limiter (best-effort per isolate / process)
const rateBuckets = new Map<string, number[]>();

export function checkRateLimit(key: string, maxRequests: number, windowMs: number): { allowed: boolean; retryAfterSec: number } {
  const now = Date.now();
  const cutoff = now - windowMs;
  const list = (rateBuckets.get(key) || []).filter((ts) => ts > cutoff);
  if (list.length >= maxRequests) {
    const oldest = list[0] || now;
    return {
      allowed: false,
      retryAfterSec: Math.max(1, Math.ceil((oldest + windowMs - now) / 1000)),
    };
  }
  list.push(now);
  rateBuckets.set(key, list);
  if (rateBuckets.size > 2000) {
    // Bound memory usage
    for (const [k, v] of rateBuckets.entries()) {
      if (v.every((ts) => ts <= cutoff)) rateBuckets.delete(k);
    }
  }
  return { allowed: true, retryAfterSec: 0 };
}

export function computeCallDurationSec(connectedAtMs: number | null | undefined, nowMs = Date.now()): number {
  if (!connectedAtMs || !Number.isFinite(connectedAtMs) || connectedAtMs <= 0) return 0;
  return Math.max(0, Math.min(14400, Math.floor((nowMs - connectedAtMs) / 1000)));
}

export function redactCallLogData(input: Record<string, unknown>): Record<string, unknown> {
  const blockedKeys = new Set([
    'sdpOffer',
    'sdpAnswer',
    'sdp',
    'callerToken',
    'calleeToken',
    'token',
    'authorization',
    'credential',
    'password',
    'email',
    'phone',
    'deviceToken',
  ]);
  const safe: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(input)) {
    if (blockedKeys.has(k) || blockedKeys.has(k.toLowerCase())) {
      safe[k] = '[REDACTED]';
    } else if (typeof v === 'string') {
      safe[k] = v.slice(0, 160);
    } else if (typeof v === 'number' || typeof v === 'boolean' || v === null) {
      safe[k] = v;
    }
  }
  return safe;
}

function pemToArrayBuffer(pem: string): ArrayBuffer {
  const cleaned = pem
    .replace(/-----BEGIN PRIVATE KEY-----/g, '')
    .replace(/-----END PRIVATE KEY-----/g, '')
    .replace(/\s+/g, '');
  const binary = atob(cleaned);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
}

export interface FcmPushResult {
  ok: boolean;
  status: 'sent' | 'fcm_not_configured' | 'invalid_input' | 'fcm_error';
  sentCount: number;
  failedCount: number;
  error?: string;
}

// Pure Web Crypto FCM HTTP v1 sender (works on Cloudflare Workers & Node 22+, zero firebase-admin)
export async function sendFcmCallPush(params: {
  serviceAccountJson?: string;
  deviceTokens: string[];
  data: Record<string, string>;
}): Promise<FcmPushResult> {
  const rawSa = params.serviceAccountJson?.trim();
  if (!rawSa) {
    return {
      ok: false,
      status: 'fcm_not_configured',
      sentCount: 0,
      failedCount: 0,
      error: 'FCM_SERVICE_ACCOUNT_JSON non configuré côté serveur (aucun push envoyé).',
    };
  }
  const cleanTokens = params.deviceTokens
    .map((t) => String(t || '').trim())
    .filter((t) => t.length >= 20 && t.length <= 4096)
    .slice(0, 5);
  if (cleanTokens.length === 0) {
    return {
      ok: false,
      status: 'invalid_input',
      sentCount: 0,
      failedCount: 0,
      error: 'Aucun jeton d’appareil Android valide fourni.',
    };
  }

  let sa: { client_email?: string; private_key?: string; project_id?: string };
  try {
    sa = JSON.parse(rawSa);
  } catch {
    return {
      ok: false,
      status: 'fcm_error',
      sentCount: 0,
      failedCount: cleanTokens.length,
      error: 'FCM_SERVICE_ACCOUNT_JSON invalide.',
    };
  }
  if (!sa.client_email || !sa.private_key || !sa.project_id) {
    return {
      ok: false,
      status: 'fcm_error',
      sentCount: 0,
      failedCount: cleanTokens.length,
      error: 'Champs client_email, private_key ou project_id manquants dans FCM_SERVICE_ACCOUNT_JSON.',
    };
  }

  try {
    const nowSec = Math.floor(Date.now() / 1000);
    const enc = new TextEncoder();
    const headerB64 = uint8ArrayToBase64Url(enc.encode(JSON.stringify({ alg: 'RS256', typ: 'JWT' })));
    const claimB64 = uint8ArrayToBase64Url(
      enc.encode(
        JSON.stringify({
          iss: sa.client_email,
          scope: 'https://www.googleapis.com/auth/firebase.messaging',
          aud: 'https://oauth2.googleapis.com/token',
          iat: nowSec,
          exp: nowSec + 300,
        }),
      ),
    );
    const key = await crypto.subtle.importKey(
      'pkcs8',
      pemToArrayBuffer(sa.private_key),
      { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
      false,
      ['sign'],
    );
    const sigBuf = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', key, toArrayBuffer(enc.encode(`${headerB64}.${claimB64}`)));
    const assertion = `${headerB64}.${claimB64}.${uint8ArrayToBase64Url(new Uint8Array(sigBuf))}`;

    const tokenResp = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: `grant_type=urn:ietf:params:oauth:grant-type:jwt-bearer&assertion=${encodeURIComponent(assertion)}`,
    });
    if (!tokenResp.ok) {
      return {
        ok: false,
        status: 'fcm_error',
        sentCount: 0,
        failedCount: cleanTokens.length,
        error: `Échec OAuth2 Google pour FCM (HTTP ${tokenResp.status}).`,
      };
    }
    const tokenJson = (await tokenResp.json()) as { access_token?: string };
    if (!tokenJson.access_token) {
      return {
        ok: false,
        status: 'fcm_error',
        sentCount: 0,
        failedCount: cleanTokens.length,
        error: 'Jeton OAuth2 FCM vide.',
      };
    }

    let sentCount = 0;
    let failedCount = 0;
    const fcmUrl = `https://fcm.googleapis.com/v1/projects/${encodeURIComponent(sa.project_id)}/messages:send`;
    for (const token of cleanTokens) {
      const resp = await fetch(fcmUrl, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${tokenJson.access_token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          message: {
            token,
            data: params.data,
            android: {
              priority: 'high',
              ttl: '45s',
            },
          },
        }),
      });
      if (resp.ok) sentCount++;
      else failedCount++;
    }

    return {
      ok: sentCount > 0,
      status: sentCount > 0 ? 'sent' : 'fcm_error',
      sentCount,
      failedCount,
      ...(sentCount === 0 ? { error: 'Aucun appareil n’a accepté la notification FCM.' } : {}),
    };
  } catch (err) {
    return {
      ok: false,
      status: 'fcm_error',
      sentCount: 0,
      failedCount: cleanTokens.length,
      error: err instanceof Error ? err.message : 'Erreur d’envoi FCM.',
    };
  }
}

