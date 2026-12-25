import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  getDocs,
  limit,
  onSnapshot,
  query,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import { auth, db } from './firebase';
import type {
  CallBlock,
  CallIcePathType,
  CallPresence,
  CallSession,
  UserProfile,
} from '../types/bookly';

export interface BooklyCallStatusResponse {
  ok: boolean;
  service: string;
  transport: string;
  gsmFallback: boolean;
  signalingEngine: 'cloudflare_durable_objects' | 'firestore_realtime_fallback';
  durableObjectsReady: boolean;
  ephemeralTokenReady: boolean;
  iceRestartSupported?: boolean;
  stunReady: boolean;
  turnConfigured: boolean;
  turnProvider: 'cloudflare_turn' | 'coturn_rest' | 'static_env' | 'none';
  fcmConfigured: boolean;
  fcmMode?: 'http_v1' | 'legacy_key_only' | 'none';
  closedAppRingingReady: boolean;
  closedAppNote: string;
}

export interface BooklyIceConfig {
  iceServers: RTCIceServer[];
  turnConfigured: boolean;
  turnProvider: string;
  ttlSeconds: number;
  note: string;
}

const DEFAULT_FALLBACK_ICE: BooklyIceConfig = {
  iceServers: [{ urls: ['stun:stun.cloudflare.com:3478', 'stun:stun.l.google.com:19302'] }],
  turnConfigured: false,
  turnProvider: 'none',
  ttlSeconds: 0,
  note: 'STUN public gratuit uniquement (connexion directe P2P). Un relais TURN externe peut être nécessaire derrière 4G/5G.',
};

export function formatCallDuration(sec: number): string {
  const safe = Math.max(0, Math.floor(sec || 0));
  const m = String(Math.floor(safe / 60)).padStart(2, '0');
  const s = String(safe % 60).padStart(2, '0');
  return `${m}:${s}`;
}

export function isPresenceOnline(p?: CallPresence | null, maxAgeMs = 120000): boolean {
  if (!p || p.status !== 'online') return false;
  const ms = new Date(p.lastSeenAt).getTime();
  if (Number.isNaN(ms)) return false;
  return Date.now() - ms <= maxAgeMs;
}

export function buildBlockDocId(blockerUid: string, blockedUid: string): string {
  return `blk_${blockerUid}_${blockedUid}`.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 170);
}

export async function fetchCallReadiness(): Promise<BooklyCallStatusResponse | null> {
  try {
    const res = await fetch('/api/calls/status');
    if (!res.ok) return null;
    return (await res.json()) as BooklyCallStatusResponse;
  } catch {
    return null;
  }
}

async function getBearerHeaders(): Promise<Record<string, string>> {
  const fbUser = auth.currentUser;
  if (!fbUser) throw new Error('Connectez-vous pour utiliser Bookly Call.');
  const idToken = await fbUser.getIdToken();
  return {
    Authorization: `Bearer ${idToken}`,
    'Content-Type': 'application/json',
  };
}

export async function fetchCallIceConfig(): Promise<BooklyIceConfig> {
  try {
    const headers = await getBearerHeaders();
    const res = await fetch('/api/calls/ice-config', { headers });
    if (!res.ok) return DEFAULT_FALLBACK_ICE;
    const data = (await res.json()) as BooklyIceConfig & { ok?: boolean };
    if (!data.ok || !Array.isArray(data.iceServers)) return DEFAULT_FALLBACK_ICE;
    return {
      iceServers: data.iceServers,
      turnConfigured: Boolean(data.turnConfigured),
      turnProvider: data.turnProvider || 'none',
      ttlSeconds: Number(data.ttlSeconds || 0),
      note: data.note || '',
    };
  } catch {
    return DEFAULT_FALLBACK_ICE;
  }
}

export async function updateMyCallPresence(
  user: UserProfile,
  status: 'online' | 'busy' | 'offline',
  salonId?: string,
): Promise<void> {
  if (!user.uid) return;
  const payload: CallPresence = {
    uid: user.uid,
    displayName: (user.displayName || 'Utilisateur Bookly').slice(0, 120),
    role: user.role,
    status,
    lastSeenAt: new Date().toISOString(),
    ...(salonId ? { salonId: salonId.slice(0, 128) } : {}),
  };
  await setDoc(doc(db, 'callPresence', user.uid), payload).catch(() => {});
}

export function subscribeCallPresenceMap(
  onUpdate: (map: Record<string, CallPresence>) => void,
): () => void {
  const q = query(collection(db, 'callPresence'), limit(100));
  return onSnapshot(
    q,
    (snap) => {
      const next: Record<string, CallPresence> = {};
      snap.docs.forEach((d) => {
        const data = d.data() as CallPresence;
        if (data?.uid) next[data.uid] = data;
      });
      onUpdate(next);
    },
    () => {},
  );
}

export function subscribeMyCallBlocks(
  uid: string,
  onUpdate: (blocks: CallBlock[]) => void,
): () => void {
  const q = query(collection(db, 'callBlocks'), where('blockerUid', '==', uid), limit(50));
  return onSnapshot(
    q,
    (snap) => {
      onUpdate(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<CallBlock, 'id'>) })));
    },
    () => {},
  );
}

export async function isCallBlockedBetween(uidA: string, uidB: string): Promise<boolean> {
  try {
    const [q1, q2] = await Promise.all([
      getDocs(
        query(
          collection(db, 'callBlocks'),
          where('blockerUid', '==', uidA),
          where('blockedUid', '==', uidB),
          limit(1),
        ),
      ),
      getDocs(
        query(
          collection(db, 'callBlocks'),
          where('blockerUid', '==', uidB),
          where('blockedUid', '==', uidA),
          limit(1),
        ),
      ),
    ]);
    return !q1.empty || !q2.empty;
  } catch {
    return false;
  }
}

export async function blockUserForCalls(
  blockerUid: string,
  blockedUid: string,
  blockedName?: string,
  reason?: string,
): Promise<void> {
  if (!blockerUid || !blockedUid || blockerUid === blockedUid) return;
  const id = buildBlockDocId(blockerUid, blockedUid);
  await setDoc(doc(db, 'callBlocks', id), {
    blockerUid,
    blockedUid,
    blockedName: (blockedName || 'Utilisateur').slice(0, 120),
    reason: (reason || 'Blocage d’appels').slice(0, 240),
    createdAt: new Date().toISOString(),
  });
}

export async function unblockUserForCalls(blockId: string): Promise<void> {
  await deleteDoc(doc(db, 'callBlocks', blockId));
}

export async function reportCallAbuse(params: {
  reporterUid: string;
  reporterName: string;
  targetUid: string;
  targetName: string;
  callId?: string;
  reason: string;
}): Promise<void> {
  await addDoc(collection(db, 'reports'), {
    reporterUid: params.reporterUid,
    reporterName: params.reporterName.slice(0, 120),
    salonId: params.callId || '',
    salonName: `Bookly Call — ${params.targetName}`.slice(0, 120),
    reason: params.reason.slice(0, 200),
    details: `Signalement Bookly Call contre UID ${params.targetUid}${params.callId ? ` (appel ${params.callId})` : ''}`.slice(
      0,
      600,
    ),
    status: 'open',
    createdAt: new Date().toISOString(),
  });
}

export async function requestCallSessionFromServer(params: {
  calleeId: string;
  salonId?: string;
  callId?: string;
}): Promise<{
  callId: string;
  signalingMode: 'cloudflare_durable_objects' | 'firestore_fallback';
  wsUrl: string | null;
  callerToken: string | null;
  calleeToken?: string | null;
  iceConfig: BooklyIceConfig;
}> {
  const headers = await getBearerHeaders();
  const res = await fetch('/api/calls/session', {
    method: 'POST',
    headers,
    body: JSON.stringify(params),
  });
  const data = await res.json();
  if (!res.ok || !data.ok) {
    throw new Error(data.error || 'Autorisation d’appel refusée par le serveur.');
  }
  return {
    callId: data.callId,
    signalingMode: data.signalingMode || 'firestore_fallback',
    wsUrl: data.wsUrl || null,
    callerToken: data.callerToken || null,
    iceConfig: data.iceConfig || DEFAULT_FALLBACK_ICE,
  };
}

export async function joinCallSessionOnServer(params: {
  callId: string;
  peerId: string;
  salonId?: string;
  role: 'caller' | 'callee';
}): Promise<{
  signalingMode: 'cloudflare_durable_objects' | 'firestore_fallback';
  wsUrl: string | null;
  token: string | null;
  iceConfig: BooklyIceConfig;
}> {
  try {
    const headers = await getBearerHeaders();
    const res = await fetch('/api/calls/join', {
      method: 'POST',
      headers,
      body: JSON.stringify(params),
    });
    if (!res.ok) {
      return {
        signalingMode: 'firestore_fallback',
        wsUrl: null,
        token: null,
        iceConfig: await fetchCallIceConfig(),
      };
    }
    const data = await res.json();
    return {
      signalingMode: data.signalingMode || 'firestore_fallback',
      wsUrl: data.wsUrl || null,
      token: data.token || null,
      iceConfig: data.iceConfig || DEFAULT_FALLBACK_ICE,
    };
  } catch {
    return {
      signalingMode: 'firestore_fallback',
      wsUrl: null,
      token: null,
      iceConfig: await fetchCallIceConfig(),
    };
  }
}

export async function getMicrophonePermissionState(): Promise<'granted' | 'denied' | 'prompt' | 'unknown'> {
  try {
    if (typeof navigator === 'undefined' || !navigator.permissions?.query) return 'unknown';
    const status = await navigator.permissions.query({ name: 'microphone' as PermissionName });
    return status.state;
  } catch {
    return 'unknown';
  }
}

export async function registerMyDevicePushToken(params: {
  uid: string;
  token: string;
  platform: 'android' | 'ios' | 'web';
  deviceLabel?: string;
}): Promise<void> {
  const clean = params.token.trim();
  if (!params.uid || clean.length < 20) return;
  const docId = `dt_${params.uid}_${params.platform}`.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 150);
  await setDoc(doc(db, 'deviceTokens', docId), {
    uid: params.uid,
    token: clean.slice(0, 4096),
    platform: params.platform,
    deviceLabel: (params.deviceLabel || params.platform).slice(0, 80),
    updatedAt: new Date().toISOString(),
  });
}

export async function requestCallPushWakeup(params: {
  callId: string;
  callerName: string;
  salonName?: string;
  deviceTokens: string[];
}): Promise<{ ok: boolean; status: string }> {
  if (!params.deviceTokens.length) return { ok: false, status: 'no_tokens' };
  try {
    const headers = await getBearerHeaders();
    const res = await fetch('/api/calls/push-notify', {
      method: 'POST',
      headers,
      body: JSON.stringify(params),
    });
    const data = (await res.json()) as { ok?: boolean; status?: string };
    return { ok: Boolean(data.ok), status: data.status || 'unknown' };
  } catch {
    return { ok: false, status: 'network_error' };
  }
}

export async function detectIcePath(pc: RTCPeerConnection): Promise<CallIcePathType> {
  try {
    const stats = await pc.getStats();
    let selectedPairId: string | null = null;
    const candidates = new Map<string, { candidateType?: string }>();
    let selectedLocalId: string | null = null;
    let selectedRemoteId: string | null = null;

    stats.forEach((report) => {
      if (report.type === 'transport' && report.selectedCandidatePairId) {
        selectedPairId = String(report.selectedCandidatePairId);
      }
      if (report.type === 'local-candidate' || report.type === 'remote-candidate') {
        candidates.set(report.id, { candidateType: report.candidateType });
      }
    });

    stats.forEach((report) => {
      if (
        report.type === 'candidate-pair' &&
        (report.id === selectedPairId || (report.state === 'succeeded' && report.nominated))
      ) {
        selectedLocalId = String(report.localCandidateId || '');
        selectedRemoteId = String(report.remoteCandidateId || '');
      }
    });

    const localType = selectedLocalId ? candidates.get(selectedLocalId)?.candidateType : undefined;
    const remoteType = selectedRemoteId ? candidates.get(selectedRemoteId)?.candidateType : undefined;

    if (localType === 'relay' || remoteType === 'relay') {
      return 'turn_relay';
    }
    if (localType || remoteType) {
      return 'direct_p2p';
    }
    return 'unknown';
  } catch {
    return 'unknown';
  }
}

export async function createMissedCallNotification(params: {
  recipientUid: string;
  callerName: string;
  callId: string;
}): Promise<void> {
  await setDoc(doc(db, 'notifications', `missed_call_${params.callId}`), {
    recipientUid: params.recipientUid,
    type: 'voice_call',
    title: 'Appel manqué — Bookly Call',
    message: `${params.callerName} a essayé de vous appeler par Internet via Bookly Call.`,
    read: false,
    createdAt: new Date().toISOString(),
  }).catch(() => {});
}

export async function patchCallSession(
  callId: string,
  patch: Partial<CallSession>,
): Promise<void> {
  await updateDoc(doc(db, 'callSessions', callId), {
    ...patch,
    updatedAt: new Date().toISOString(),
  }).catch(() => {});
}

export function subscribeMyCallHistory(
  uid: string,
  onUpdate: (sessions: CallSession[]) => void,
): () => void {
  let outCalls: CallSession[] = [];
  let inCalls: CallSession[] = [];
  const emit = () => {
    const map = new Map<string, CallSession>();
    [...outCalls, ...inCalls].forEach((c) => map.set(c.id, c));
    const sorted = Array.from(map.values()).sort((a, b) =>
      (b.createdAt || '').localeCompare(a.createdAt || ''),
    );
    onUpdate(sorted.slice(0, 60));
  };
  const u1 = onSnapshot(
    query(collection(db, 'callSessions'), where('callerId', '==', uid), limit(30)),
    (snap) => {
      outCalls = snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<CallSession, 'id'>) }));
      emit();
    },
    () => {},
  );
  const u2 = onSnapshot(
    query(collection(db, 'callSessions'), where('calleeId', '==', uid), limit(30)),
    (snap) => {
      inCalls = snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<CallSession, 'id'>) }));
      emit();
    },
    () => {},
  );
  return () => {
    u1();
    u2();
  };
}
