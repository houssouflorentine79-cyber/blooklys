import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildSlotKey,
  canClientModifyBooking,
  generateSmartTimeSlots,
  generateTicketCode,
  generateTimeSlots,
  DEFAULT_HOURS,
} from '../src/lib/booklyService.ts';
import worker from '../worker/index.ts';
import {
  buildIceConfig,
  checkRateLimit,
  computeCallDurationSec,
  redactCallLogData,
  sendFcmCallPush,
  signEphemeralCallToken,
  verifyEphemeralCallToken,
  verifyFirebaseIdToken,
} from '../worker/firebaseJwt.ts';
import {
  buildBlockDocId,
  formatCallDuration,
  isPresenceOnline,
} from '../src/lib/booklyCallService.ts';
import { parseIncomingCallActionFromUrl } from '../src/lib/nativePushBridge.ts';
import {
  compareSemver,
  detectClientPlatform,
  evaluateAppUpdateStatus,
  isValidApkDownloadUrl,
} from '../src/lib/appVersion.ts';
import {
  evaluateSalonCompleteness,
  getRecoveryDaysRemaining,
  isSalonPubliclyVisible,
  isSalonRecoverable,
} from '../src/lib/salonProfile.ts';
import {
  isValidSemverString,
  validateMediaUploadMetadata,
  validateReleasePayload,
} from '../worker/appReleaseCheck.ts';
import type { Booking, Salon, ServiceItem, StaffMember } from '../src/types/bookly.ts';

function makeSalon(overrides: Partial<Salon> = {}): Salon {
  return {
    id: 'salon_1',
    slug: 'salon-test',
    name: 'Salon Test',
    city: 'Paris',
    ownerId: 'owner_1',
    status: 'active',
    subscriptionStatus: 'free_phase1',
    hours: DEFAULT_HOURS,
    closedDates: [],
    cancellationHoursBefore: 2,
    allowModification: true,
    prepBufferMin: 0,
    ...overrides,
  };
}

function makeStaff(overrides: Partial<StaffMember> = {}): StaffMember {
  return {
    id: 'staff_1',
    name: 'Nadia',
    role: 'Coiffeuse',
    available: true,
    workStart: '09:00',
    workEnd: '17:00',
    breakStart: '12:00',
    breakEnd: '13:00',
    offDays: [],
    unavailableDates: [],
    ...overrides,
  };
}

function makeService(overrides: Partial<ServiceItem> = {}): ServiceItem {
  return {
    id: 'srv_1',
    name: 'Coupe',
    category: 'Coupe',
    priceEur: 45,
    durationMin: 60,
    prepBufferMin: 0,
    active: true,
    ...overrides,
  };
}

function makeBooking(overrides: Partial<Booking> = {}): Booking {
  return {
    id: 'bk_1',
    ticketCode: 'BK-2026-ABCDEF',
    salonId: 'salon_1',
    salonName: 'Salon Test',
    salonOwnerId: 'owner_1',
    clientId: 'client_1',
    clientName: 'Claire',
    serviceId: 'srv_1',
    serviceName: 'Coupe',
    staffId: 'staff_1',
    staffName: 'Nadia',
    priceEur: 45,
    date: '2030-05-06',
    time: '14:00',
    slotKey: 'salon_1__staff_1__2030-05-06__14-00',
    status: 'confirmed',
    ...overrides,
  };
}

const dummyEnv = {
  ASSETS: {
    fetch: async () => new Response('OK', { status: 200 }),
  },
};

test('generateTicketCode generates unique formatted codes', () => {
  const c1 = generateTicketCode();
  const c2 = generateTicketCode();
  assert.match(c1, /^BK-\d{4}-[A-Z0-9]{6}$/);
  assert.match(c2, /^BK-\d{4}-[A-Z0-9]{6}$/);
  assert.notEqual(c1, c2);
});

test('buildSlotKey sanitizes special characters safely', () => {
  const key = buildSlotKey('salon/1', 'staff 2', '2030-05-06', '09:30');
  assert.equal(key, 'salon_1__staff_2__2030-05-06__09-30');
  assert.match(key, /^[a-zA-Z0-9_-]+$/);
});

test('generateTimeSlots produces exact 30-min intervals', () => {
  const slots = generateTimeSlots('09:00', '11:00', 30);
  assert.deepEqual(slots, ['09:00', '09:30', '10:00', '10:30']);
});

test('generateSmartTimeSlots blocks salon closed dates and Sundays', () => {
  const salon = makeSalon({ closedDates: ['2030-05-06'] });
  const closedRes = generateSmartTimeSlots({
    salon,
    staff: makeStaff(),
    service: makeService(),
    date: '2030-05-06',
    occupiedTimes: [],
  });
  assert.deepEqual(closedRes.slots, []);
  assert.match(closedRes.unavailableReason || '', /fermé exceptionnellement/i);

  // 2030-05-05 is a Sunday (closed in DEFAULT_HOURS)
  const sundayRes = generateSmartTimeSlots({
    salon: makeSalon(),
    staff: makeStaff(),
    service: makeService(),
    date: '2030-05-05',
    occupiedTimes: [],
  });
  assert.deepEqual(sundayRes.slots, []);
  assert.match(sundayRes.unavailableReason || '', /Dimanche/i);
});

test('generateSmartTimeSlots honors staff unavailability, offDays, break, duration and occupied overlaps', () => {
  // 2030-05-06 is a Monday
  const unavRes = generateSmartTimeSlots({
    salon: makeSalon(),
    staff: makeStaff({ unavailableDates: ['2030-05-06'] }),
    service: makeService(),
    date: '2030-05-06',
    occupiedTimes: [],
  });
  assert.deepEqual(unavRes.slots, []);

  const offDayRes = generateSmartTimeSlots({
    salon: makeSalon(),
    staff: makeStaff({ offDays: ['Lundi'] }),
    service: makeService(),
    date: '2030-05-06',
    occupiedTimes: [],
  });
  assert.deepEqual(offDayRes.slots, []);

  const res = generateSmartTimeSlots({
    salon: makeSalon(),
    staff: makeStaff(),
    service: makeService({ durationMin: 60, prepBufferMin: 0 }),
    date: '2030-05-06',
    occupiedTimes: ['10:00'],
  });
  // 10:00 occupied blocks 09:30 (60m overlaps 10:00) and 10:00
  assert.equal(res.slots.includes('09:30'), false);
  assert.equal(res.slots.includes('10:00'), false);
  // 11:30 would overlap 12:00-13:00 break for 60m service
  assert.equal(res.slots.includes('11:30'), false);
  assert.equal(res.slots.includes('12:00'), false);
  assert.equal(res.slots.includes('13:00'), true);
  // 16:30 would exceed 17:00 workEnd for 60m service
  assert.equal(res.slots.includes('16:00'), true);
  assert.equal(res.slots.includes('16:30'), false);
});

test('canClientModifyBooking enforces status, policy and cancellation delay', () => {
  assert.equal(canClientModifyBooking(makeBooking({ status: 'completed' }), makeSalon()).allowed, false);
  assert.equal(
    canClientModifyBooking(makeBooking(), makeSalon({ allowModification: false })).allowed,
    false,
  );
  // 2020 date is always past cancellation window
  assert.equal(canClientModifyBooking(makeBooking({ date: '2020-01-01' }), makeSalon()).allowed, false);
  assert.equal(canClientModifyBooking(makeBooking({ date: '2035-05-06' }), makeSalon()).allowed, true);
});

test('worker /api/health and /api/automations/queue-status return valid non-secret JSON', async () => {
  const healthResp = await worker.fetch(new Request('https://bookly.test/api/health'), dummyEnv);
  assert.equal(healthResp.status, 200);
  const health = (await healthResp.json()) as { status: string; readiness: { gsmFallback: boolean } };
  assert.equal(health.status, 'ok');
  assert.equal(health.readiness.gsmFallback, false);
  assert.equal(healthResp.headers.get('X-Content-Type-Options'), 'nosniff');

  const queueResp = await worker.fetch(
    new Request('https://bookly.test/api/automations/queue-status'),
    dummyEnv,
  );
  assert.equal(queueResp.status, 200);
  const queue = (await queueResp.json()) as { ok: boolean; defaultMaxAttempts: number };
  assert.equal(queue.ok, true);
  assert.equal(queue.defaultMaxAttempts, 3);
});

test('worker /api/bookings/verify-slot rejects past slots and validates future slots', async () => {
  const pastResp = await worker.fetch(
    new Request('https://bookly.test/api/bookings/verify-slot', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ salonId: 'salon_1', staffId: 'staff_1', date: '2020-01-01', time: '10:00' }),
    }),
    dummyEnv,
  );
  assert.equal(pastResp.status, 400);

  const futureResp = await worker.fetch(
    new Request('https://bookly.test/api/bookings/verify-slot', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ salonId: 'salon_1', staffId: 'staff_1', date: '2035-06-15', time: '14:30' }),
    }),
    dummyEnv,
  );
  assert.equal(futureResp.status, 200);
  const data = (await futureResp.json()) as { ok: boolean; slotKey: string };
  assert.equal(data.ok, true);
  assert.equal(data.slotKey, 'salon_1__staff_1__2035-06-15__14-30');
});

test('worker /api/ads/sanitize-check blocks unsafe scripts and allows clean HTML', async () => {
  const badResp = await worker.fetch(
    new Request('https://bookly.test/api/ads/sanitize-check', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        network: 'hilltopads',
        embedCode: '<script>window.top.location="https://evil.test";</script>',
      }),
    }),
    dummyEnv,
  );
  const badData = (await badResp.json()) as { ok: boolean; errors: string[] };
  assert.equal(badData.ok, false);
  assert.ok(badData.errors.length > 0);

  const okResp = await worker.fetch(
    new Request('https://bookly.test/api/ads/sanitize-check', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        network: 'direct',
        targetUrl: 'https://example.com',
        embedCode: '<div>Offre partenaire</div>',
      }),
    }),
    dummyEnv,
  );
  const okData = (await okResp.json()) as { ok: boolean; sandboxMode: string };
  assert.equal(okData.ok, true);
  assert.equal(okData.sandboxMode, 'iframe-isolated-no-same-origin');
});

test('worker /api/voice/call/dispatch never simulates calls or falls back to GSM', async () => {
  const resp = await worker.fetch(
    new Request('https://bookly.test/api/voice/call/dispatch', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ enabled: true, voiceConsent: true, deviceOnline: true }),
    }),
    dummyEnv,
  );
  const data = (await resp.json()) as { ok: boolean; status: string; gsmFallback: boolean };
  assert.equal(data.ok, false);
  assert.equal(data.status, 'voip_not_configured');
  assert.equal(data.gsmFallback, false);
});

function b64UrlJson(obj: unknown): string {
  return Buffer.from(JSON.stringify(obj), 'utf8')
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
}

async function signTestJwt(
  payload: Record<string, unknown>,
  privateKey: CryptoKey,
  kid = 'test-kid-1',
): Promise<string> {
  const header = b64UrlJson({ alg: 'RS256', typ: 'JWT', kid });
  const body = b64UrlJson(payload);
  const signingInput = new TextEncoder().encode(`${header}.${body}`);
  const sig = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', privateKey, signingInput);
  const sigB64 = Buffer.from(sig)
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
  return `${header}.${body}.${sigB64}`;
}

test('verifyFirebaseIdToken accepts valid RS256 token and rejects expired, wrong audience, or tampered tokens', async () => {
  const pair = await crypto.subtle.generateKey(
    {
      name: 'RSASSA-PKCS1-v1_5',
      modulusLength: 2048,
      publicExponent: new Uint8Array([1, 0, 1]),
      hash: 'SHA-256',
    },
    true,
    ['sign', 'verify'],
  );
  const publicJwk = (await crypto.subtle.exportKey('jwk', pair.publicKey)) as JsonWebKey & { kid?: string };
  publicJwk.kid = 'test-kid-1';
  const nowSec = Math.floor(Date.now() / 1000);
  const projectId = 'bookly-test-proj';

  const validJwt = await signTestJwt(
    {
      iss: `https://securetoken.google.com/${projectId}`,
      aud: projectId,
      sub: 'user_abc',
      email: 'client@example.com',
      email_verified: true,
      name: 'Claire',
      iat: nowSec - 10,
      exp: nowSec + 300,
    },
    pair.privateKey,
  );
  const verified = await verifyFirebaseIdToken(validJwt, projectId, { jwksOverride: [publicJwk] });
  assert.equal(verified.uid, 'user_abc');
  assert.equal(verified.emailVerified, true);

  const expiredJwt = await signTestJwt(
    {
      iss: `https://securetoken.google.com/${projectId}`,
      aud: projectId,
      sub: 'user_abc',
      iat: nowSec - 600,
      exp: nowSec - 10,
    },
    pair.privateKey,
  );
  await assert.rejects(
    () => verifyFirebaseIdToken(expiredJwt, projectId, { jwksOverride: [publicJwk] }),
    /expiré/i,
  );

  const wrongAudJwt = await signTestJwt(
    {
      iss: `https://securetoken.google.com/${projectId}`,
      aud: 'other-project',
      sub: 'user_abc',
      iat: nowSec - 10,
      exp: nowSec + 300,
    },
    pair.privateKey,
  );
  await assert.rejects(
    () => verifyFirebaseIdToken(wrongAudJwt, projectId, { jwksOverride: [publicJwk] }),
    /Audience/i,
  );

  const parts = validJwt.split('.');
  const tamperedJwt = `${parts[0]}.${parts[1]}.${parts[2].slice(0, -2)}AA`;
  await assert.rejects(
    () => verifyFirebaseIdToken(tamperedJwt, projectId, { jwksOverride: [publicJwk] }),
    /Signature/i,
  );
});

test('signEphemeralCallToken & verifyEphemeralCallToken enforce signature and expiry', async () => {
  const secret = 'bookly-test-signing-secret-32chars!';
  const { token, payload } = await signEphemeralCallToken(
    {
      callId: 'call_123',
      uid: 'u1',
      peerUid: 'u2',
      role: 'caller',
      roomType: 'p2p_1to1',
    },
    secret,
    120,
  );
  assert.equal(payload.callId, 'call_123');
  const verified = await verifyEphemeralCallToken(token, secret);
  assert.equal(verified.uid, 'u1');
  assert.equal(verified.role, 'caller');

  await assert.rejects(
    () => verifyEphemeralCallToken(token, 'wrong-secret-0123456789abcdef'),
    /Signature/i,
  );
  await assert.rejects(
    () => verifyEphemeralCallToken(`${token.slice(0, -3)}xxx`, secret),
    /Signature/i,
  );
});

test('checkRateLimit allows up to threshold and blocks excess with retryAfterSec', () => {
  const key = `test_rate_${Date.now()}_${Math.random()}`;
  assert.equal(checkRateLimit(key, 3, 10_000).allowed, true);
  assert.equal(checkRateLimit(key, 3, 10_000).allowed, true);
  assert.equal(checkRateLimit(key, 3, 10_000).allowed, true);
  const blocked = checkRateLimit(key, 3, 10_000);
  assert.equal(blocked.allowed, false);
  assert.ok(blocked.retryAfterSec >= 1);
});

test('buildIceConfig defaults to free STUN and generates ephemeral Coturn credentials without leaking secret', async () => {
  const stunOnly = await buildIceConfig({});
  assert.equal(stunOnly.turnConfigured, false);
  assert.equal(stunOnly.turnProvider, 'none');
  assert.ok(stunOnly.iceServers.length >= 1);

  const staticSecret = 'super-secret-coturn-hmac-key-do-not-leak';
  const coturn = await buildIceConfig({
    TURN_SERVER_URL: 'turns:turn.bookly.example:5349',
    TURN_STATIC_SECRET: staticSecret,
  });
  assert.equal(coturn.turnConfigured, true);
  assert.equal(coturn.turnProvider, 'coturn_rest');
  assert.equal(coturn.ttlSeconds, 600);
  const serialized = JSON.stringify(coturn.iceServers);
  assert.equal(serialized.includes(staticSecret), false);
  const turnEntry = coturn.iceServers.find((e) => e.username?.endsWith(':bookly'));
  assert.ok(turnEntry && turnEntry.credential);
});

test('worker /api/calls/* endpoints enforce Bearer auth and never fall back to GSM', async () => {
  const statusResp = await worker.fetch(new Request('https://bookly.test/api/calls/status'), dummyEnv);
  assert.equal(statusResp.status, 200);
  const status = (await statusResp.json()) as {
    ok: boolean;
    gsmFallback: boolean;
    stunReady: boolean;
    signalingEngine: string;
  };
  assert.equal(status.ok, true);
  assert.equal(status.gsmFallback, false);
  assert.equal(status.stunReady, true);
  assert.equal(status.signalingEngine, 'firestore_realtime_fallback');
  assert.match(statusResp.headers.get('Permissions-Policy') || '', /microphone=\(self\)/);

  const iceNoAuth = await worker.fetch(new Request('https://bookly.test/api/calls/ice-config'), dummyEnv);
  assert.equal(iceNoAuth.status, 401);

  const sessNoAuth = await worker.fetch(
    new Request('https://bookly.test/api/calls/session', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ calleeUid: 'u2' }),
    }),
    dummyEnv,
  );
  assert.equal(sessNoAuth.status, 401);

  const wsNoDo = await worker.fetch(
    new Request('https://bookly.test/api/calls/ws?callId=c1&token=t1'),
    dummyEnv,
  );
  assert.equal(wsNoDo.status, 503);
});

test('Bookly Call client helpers format durations, detect stale presence, and sanitize block IDs', () => {
  assert.equal(formatCallDuration(0), '00:00');
  assert.equal(formatCallDuration(75), '01:15');
  assert.equal(formatCallDuration(-5), '00:00');

  const nowIso = new Date().toISOString();
  const staleIso = new Date(Date.now() - 5 * 60 * 1000).toISOString();
  assert.equal(
    isPresenceOnline({ uid: 'u1', displayName: 'Claire', role: 'client', status: 'online', lastSeenAt: nowIso }),
    true,
  );
  assert.equal(
    isPresenceOnline({ uid: 'u1', displayName: 'Claire', role: 'client', status: 'online', lastSeenAt: staleIso }),
    false,
  );
  assert.equal(
    isPresenceOnline({ uid: 'u1', displayName: 'Claire', role: 'client', status: 'busy', lastSeenAt: nowIso }),
    false,
  );
  assert.equal(isPresenceOnline(null), false);

  const blkId = buildBlockDocId('uid/1', 'uid 2');
  assert.equal(blkId, 'blk_uid_1_uid_2');
  assert.match(blkId, /^[a-zA-Z0-9_-]+$/);
});

test('worker /api/calls/join and /api/calls/push-notify require Firebase Bearer auth and /status reports iceRestartSupported', async () => {
  const statusResp = await worker.fetch(new Request('https://bookly.test/api/calls/status'), dummyEnv);
  const status = (await statusResp.json()) as { iceRestartSupported: boolean; fcmMode: string };
  assert.equal(status.iceRestartSupported, true);
  assert.equal(status.fcmMode, 'none');

  const joinNoAuth = await worker.fetch(
    new Request('https://bookly.test/api/calls/join', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ callId: 'call_123456', peerId: 'peer_1', role: 'callee' }),
    }),
    dummyEnv,
  );
  assert.equal(joinNoAuth.status, 401);

  const pushNoAuth = await worker.fetch(
    new Request('https://bookly.test/api/calls/push-notify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ callId: 'call_123456', deviceTokens: [] }),
    }),
    dummyEnv,
  );
  assert.equal(pushNoAuth.status, 401);
});

test('sendFcmCallPush fails honestly when unconfigured, computeCallDurationSec and redactCallLogData behave safely', async () => {
  const fcmRes = await sendFcmCallPush({
    serviceAccountJson: '',
    deviceTokens: ['fake_token_longer_than_20_chars'],
    data: { type: 'bookly_incoming_call', callId: 'call_1' },
  });
  assert.equal(fcmRes.ok, false);
  assert.equal(fcmRes.status, 'fcm_not_configured');

  assert.equal(computeCallDurationSec(null), 0);
  assert.equal(computeCallDurationSec(1000, 16500), 15);
  assert.equal(computeCallDurationSec(5000, 1000), 0);

  const redacted = redactCallLogData({
    callId: 'call_1',
    status: 'active',
    sdpOffer: 'v=0 secret sdp',
    callerToken: 'eyJhbGciOi',
    deviceToken: 'fcm_xyz',
    email: 'user@example.com',
  });
  assert.equal(redacted.callId, 'call_1');
  assert.equal(redacted.sdpOffer, '[REDACTED]');
  assert.equal(redacted.callerToken, '[REDACTED]');
  assert.equal(redacted.deviceToken, '[REDACTED]');
  assert.equal(redacted.email, '[REDACTED]');
});

test('parseIncomingCallActionFromUrl parses valid native Android intents and ignores invalid values', () => {
  assert.deepEqual(parseIncomingCallActionFromUrl('?booklyCallAction=accept&callId=call_abc123'), {
    action: 'accept',
    callId: 'call_abc123',
  });
  assert.deepEqual(parseIncomingCallActionFromUrl('?booklyCallAction=reject&callId=call_xyz789'), {
    action: 'reject',
    callId: 'call_xyz789',
  });
  assert.equal(parseIncomingCallActionFromUrl('?booklyCallAction=invalid&callId=call_abc123'), null);
  assert.equal(parseIncomingCallActionFromUrl('?booklyCallAction=accept&callId=bad!id'), null);
  assert.equal(parseIncomingCallActionFromUrl(''), null);
});

test('appVersion semver, APK URL validation, update evaluation, and platform detection behave safely', () => {
  assert.equal(compareSemver('1.0.0', '1.0.0'), 0);
  assert.equal(compareSemver('1.0.0', '1.2.0'), -1);
  assert.equal(compareSemver('v2.1.0', '1.9.9'), 1);
  assert.equal(compareSemver('not-a-version', '1.0.0'), null);

  assert.equal(
    isValidApkDownloadUrl('https://github.com/org/bookly/releases/latest/download/bookly-latest.apk').ok,
    true,
  );
  assert.equal(isValidApkDownloadUrl('http://github.com/org/bookly/releases/bookly.apk').ok, false);
  assert.equal(isValidApkDownloadUrl('javascript:alert(1)').ok, false);
  assert.equal(isValidApkDownloadUrl('https://localhost/bookly.apk').ok, false);
  assert.equal(isValidApkDownloadUrl('https://127.0.0.1/bookly.apk').ok, false);
  assert.equal(isValidApkDownloadUrl('https://192.168.1.10/bookly.apk').ok, false);

  const cfg = {
    latestVersion: '1.3.0',
    minMandatoryVersion: '1.2.0',
    recommendedVersion: '1.3.0',
    blockingEnabled: true,
  };
  assert.equal(evaluateAppUpdateStatus('1.1.0', cfg).status, 'mandatory');
  assert.equal(evaluateAppUpdateStatus('1.1.0', cfg).blockingActive, true);
  assert.equal(evaluateAppUpdateStatus('1.2.0', cfg).status, 'recommended');
  assert.equal(evaluateAppUpdateStatus('1.2.0', cfg).blockingActive, false);
  assert.equal(evaluateAppUpdateStatus('1.3.0', cfg).status, 'up_to_date');
  assert.equal(
    evaluateAppUpdateStatus('1.0.0', { ...cfg, blockingEnabled: false }).blockingActive,
    false,
  );
  // Rollback simulation: lowering minMandatoryVersion unblocks older clients
  assert.equal(
    evaluateAppUpdateStatus('1.0.0', { ...cfg, minMandatoryVersion: '1.0.0', blockingEnabled: true })
      .blockingActive,
    false,
  );

  assert.equal(detectClientPlatform('Mozilla/5.0 (Linux; Android 14; Pixel 8)'), 'android');
  assert.equal(detectClientPlatform('Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X)'), 'ios');
  assert.equal(detectClientPlatform('Mozilla/5.0 (iPad; CPU OS 17_4 like Mac OS X)'), 'ios');
  assert.equal(detectClientPlatform('Mozilla/5.0 (Windows NT 10.0; Win64; x64)'), 'desktop');
});

test('salonProfile completeness hides incomplete, inactive, deleted, and suspended salons and tracks recovery', () => {
  const incomplete = makeSalon({ description: 'Trop court', galleryUrls: [], activeServiceCount: 0 });
  const incompleteReport = evaluateSalonCompleteness(incomplete);
  assert.equal(incompleteReport.isComplete, false);
  assert.equal(isSalonPubliclyVisible(incomplete), false);

  const complete = makeSalon({
    description: 'Salon de coiffure moderne spécialisé en coupes, soins profonds et colorations naturelles.',
    logoUrl: 'https://cdn.example.com/logo.jpg',
    galleryUrls: ['https://cdn.example.com/g1.jpg', 'https://cdn.example.com/g2.jpg'],
    address: '12 rue de la Paix',
    city: 'Paris',
    phone: '+33123456789',
    activeServiceCount: 3,
    profileComplete: true,
    status: 'active',
  });
  assert.equal(evaluateSalonCompleteness(complete).isComplete, true);
  assert.equal(isSalonPubliclyVisible(complete), true);
  assert.equal(isSalonPubliclyVisible({ ...complete, status: 'inactive' }), false);
  assert.equal(isSalonPubliclyVisible({ ...complete, status: 'suspended' }), false);
  assert.equal(
    isSalonPubliclyVisible({ ...complete, status: 'deleted', deletedAt: new Date().toISOString() }),
    false,
  );

  const now = Date.now();
  const futureDeadline = new Date(now + 10 * 24 * 60 * 60 * 1000).toISOString();
  const pastDeadline = new Date(now - 2 * 24 * 60 * 60 * 1000).toISOString();
  assert.equal(isSalonRecoverable({ status: 'deleted', recoveryDeadline: futureDeadline }, now), true);
  assert.equal(isSalonRecoverable({ status: 'deleted', recoveryDeadline: pastDeadline }, now), false);
  assert.equal(isSalonRecoverable({ status: 'active', recoveryDeadline: futureDeadline }, now), false);
  assert.ok(getRecoveryDaysRemaining({ recoveryDeadline: futureDeadline }, now) >= 9);
  assert.equal(getRecoveryDaysRemaining({ recoveryDeadline: pastDeadline }, now), 0);
});

test('validateMediaUploadMetadata and validateReleasePayload block unsafe inputs', () => {
  assert.equal(isValidSemverString('1.2.3'), true);
  assert.equal(isValidSemverString('1.2'), false);

  const okUpload = validateMediaUploadMetadata({
    filename: 'coupe-ete.jpg',
    contentType: 'image/jpeg',
    sizeBytes: 240_000,
    folder: 'galleries',
    salonId: 'salon_42',
  });
  assert.equal(okUpload.ok, true);
  if (okUpload.ok) {
    assert.equal(okUpload.targetPrefix, 'bookly/galleries/salon_42/');
  }

  assert.equal(
    validateMediaUploadMetadata({
      filename: 'xss.svg',
      contentType: 'image/svg+xml',
      sizeBytes: 1200,
    }).ok,
    false,
  );
  assert.equal(
    validateMediaUploadMetadata({
      filename: '../evil.jpg',
      contentType: 'image/jpeg',
      sizeBytes: 1200,
    }).ok,
    false,
  );
  assert.equal(
    validateMediaUploadMetadata({
      filename: 'evil.exe',
      contentType: 'image/jpeg',
      sizeBytes: 1200,
    }).ok,
    false,
  );
  assert.equal(
    validateMediaUploadMetadata({
      filename: 'huge.jpg',
      contentType: 'image/jpeg',
      sizeBytes: 20 * 1024 * 1024,
    }).ok,
    false,
  );

  assert.equal(
    validateReleasePayload({
      version: '1.2.0',
      minMandatoryVersion: '1.1.0',
      recommendedVersion: '1.2.0',
      downloadUrl: 'https://github.com/org/bookly/releases/latest/download/bookly-latest.apk',
      releaseNotes: 'Correctifs sécurité et stabilité.',
      blockingEnabled: true,
    }).ok,
    true,
  );
  assert.equal(
    validateReleasePayload({
      version: '1.2.0',
      minMandatoryVersion: '2.0.0',
      recommendedVersion: '1.2.0',
      downloadUrl: 'https://github.com/org/bookly/releases/bookly.apk',
      blockingEnabled: true,
    }).ok,
    false,
  );
  assert.equal(
    validateReleasePayload({
      version: '1.2.0',
      minMandatoryVersion: '1.0.0',
      recommendedVersion: '1.2.0',
      downloadUrl: 'http://insecure.example/bookly.apk',
      blockingEnabled: false,
    }).ok,
    false,
  );
});

test('worker /api/app/version, /api/app/validate-release, and /api/media/validate-upload enforce security checks', async () => {
  const versionResp = await worker.fetch(
    new Request('https://bookly.test/api/app/version?version=0.9.0&platform=android'),
    dummyEnv,
  );
  assert.equal(versionResp.status, 200);
  const versionJson = (await versionResp.json()) as {
    ok: boolean;
    platform: string;
    silentInstallSupported: boolean;
    installedVersion: string;
  };
  assert.equal(versionJson.ok, true);
  assert.equal(versionJson.platform, 'android');
  assert.equal(versionJson.installedVersion, '0.9.0');
  assert.equal(versionJson.silentInstallSupported, false);

  const relNoAuth = await worker.fetch(
    new Request('https://bookly.test/api/app/validate-release', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        version: '1.2.0',
        minMandatoryVersion: '1.1.0',
        recommendedVersion: '1.2.0',
      }),
    }),
    dummyEnv,
  );
  assert.equal(relNoAuth.status, 401);

  const svgUpload = await worker.fetch(
    new Request('https://bookly.test/api/media/validate-upload', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ filename: 'bad.svg', contentType: 'image/svg+xml', sizeBytes: 512 }),
    }),
    dummyEnv,
  );
  assert.equal(svgUpload.status, 400);

  const travUpload = await worker.fetch(
    new Request('https://bookly.test/api/media/validate-upload', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ filename: '../bad.jpg', contentType: 'image/jpeg', sizeBytes: 512 }),
    }),
    dummyEnv,
  );
  assert.equal(travUpload.status, 400);

  const okUpload = await worker.fetch(
    new Request('https://bookly.test/api/media/validate-upload', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        filename: 'portfolio.jpg',
        contentType: 'image/jpeg',
        sizeBytes: 120_000,
        folder: 'galleries',
        salonId: 'salon_1',
      }),
    }),
    dummyEnv,
  );
  assert.equal(okUpload.status, 200);
});


