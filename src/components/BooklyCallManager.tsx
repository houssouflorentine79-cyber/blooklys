import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import {
  collection,
  doc,
  limit,
  onSnapshot,
  query,
  setDoc,
  where,
} from 'firebase/firestore';
import {
  AlertTriangle,
  Ban,
  Flag,
  Mic,
  MicOff,
  Phone,
  PhoneIncoming,
  PhoneOff,
  RefreshCw,
  ShieldCheck,
  Wifi,
} from 'lucide-react';
import { db } from '../lib/firebase';
import {
  blockUserForCalls,
  createMissedCallNotification,
  detectIcePath,
  formatCallDuration,
  isCallBlockedBetween,
  joinCallSessionOnServer,
  patchCallSession,
  reportCallAbuse,
  requestCallSessionFromServer,
  subscribeCallPresenceMap,
  subscribeMyCallBlocks,
  subscribeMyCallHistory,
  updateMyCallPresence,
} from '../lib/booklyCallService';
import { attachNativeCallBridgeListeners } from '../lib/nativePushBridge';
import type {
  CallBlock,
  CallIcePathType,
  CallPresence,
  CallSession,
  UserProfile,
} from '../types/bookly';

interface StartCallInput {
  calleeId: string;
  calleeName: string;
  salonId?: string;
  salonName?: string;
  bookingId?: string;
}

export type CallConnectionQuality = 'connecting' | 'excellent' | 'relay' | 'reconnecting' | 'failed';

interface BooklyCallContextValue {
  activeCall: CallSession | null;
  incomingCall: CallSession | null;
  callHistory: CallSession[];
  presenceMap: Record<string, CallPresence>;
  blockedUsers: CallBlock[];
  icePath: CallIcePathType;
  connectionQuality: CallConnectionQuality;
  reconnecting: boolean;
  muted: boolean;
  durationSec: number;
  callError: string | null;
  startCall: (target: StartCallInput) => Promise<void>;
  acceptIncomingCall: () => Promise<void>;
  rejectIncomingCall: () => Promise<void>;
  endActiveCall: (reason?: string) => Promise<void>;
  retryReconnect: () => Promise<void>;
  toggleMute: () => void;
  clearCallError: () => void;
}

const BooklyCallContext = createContext<BooklyCallContextValue | null>(null);

export function useBooklyCall(): BooklyCallContextValue | null {
  return useContext(BooklyCallContext);
}

const RING_TIMEOUT_MS = 45000;
const RECONNECT_GRACE_MS = 12000;
const MAX_ICE_RESTARTS = 2;

function startRingtone(): () => void {
  let stopped = false;
  let ctx: AudioContext | null = null;
  let intervalId: number | null = null;
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return () => {};
    ctx = new AudioCtx();
    const playBeep = () => {
      if (stopped || !ctx || ctx.state === 'closed') return;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(520, ctx.currentTime);
      gain.gain.setValueAtTime(0.0001, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.08, ctx.currentTime + 0.05);
      gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 0.55);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start();
      osc.stop(ctx.currentTime + 0.6);
    };
    playBeep();
    intervalId = window.setInterval(playBeep, 2000);
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      navigator.vibrate([260, 140, 260]);
    }
  } catch {
    // Autoplay may be restricted until user interaction
  }
  return () => {
    stopped = true;
    if (intervalId !== null) window.clearInterval(intervalId);
    if (ctx && ctx.state !== 'closed') {
      ctx.close().catch(() => {});
    }
    try {
      if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
        navigator.vibrate(0);
      }
    } catch {
      // ignore
    }
  };
}

function getMicErrorMessage(err: unknown): string {
  if (err && typeof err === 'object' && 'name' in err) {
    const name = String((err as { name?: string }).name);
    if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
      return 'Accès au microphone refusé. Autorisez le micro dans votre navigateur ou les réglages Android.';
    }
    if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
      return 'Aucun microphone détecté sur cet appareil.';
    }
    if (name === 'NotReadableError') {
      return 'Le microphone est déjà utilisé par une autre application.';
    }
  }
  return err instanceof Error ? err.message : 'Erreur d’accès au microphone.';
}

function computeElapsedSec(connectedAtMs: number | null): number {
  if (!connectedAtMs || connectedAtMs <= 0) return 0;
  return Math.max(0, Math.floor((Date.now() - connectedAtMs) / 1000));
}

interface BooklyCallProviderProps {
  user: UserProfile | null;
  ownedSalonId?: string;
  children: React.ReactNode;
}

export const BooklyCallProvider: React.FC<BooklyCallProviderProps> = ({
  user,
  ownedSalonId,
  children,
}) => {
  const [activeCall, setActiveCall] = useState<CallSession | null>(null);
  const [incomingCall, setIncomingCall] = useState<CallSession | null>(null);
  const [callHistory, setCallHistory] = useState<CallSession[]>([]);
  const [presenceMap, setPresenceMap] = useState<Record<string, CallPresence>>({});
  const [blockedUsers, setBlockedUsers] = useState<CallBlock[]>([]);
  const [icePath, setIcePath] = useState<CallIcePathType>('unknown');
  const [connectionQuality, setConnectionQuality] = useState<CallConnectionQuality>('connecting');
  const [reconnecting, setReconnecting] = useState(false);
  const [muted, setMuted] = useState(false);
  const [durationSec, setDurationSec] = useState(0);
  const [callError, setCallError] = useState<string | null>(null);
  const [reportNotice, setReportNotice] = useState<string | null>(null);

  const pcRef = useRef<RTCPeerConnection | null>(null);
  const localStreamRef = useRef<MediaStream | null>(null);
  const remoteAudioRef = useRef<HTMLAudioElement | null>(null);
  const wsRef = useRef<WebSocket | null>(null);
  const stopRingRef = useRef<(() => void) | null>(null);
  const ringTimerRef = useRef<number | null>(null);
  const durationTimerRef = useRef<number | null>(null);
  const reconnectTimerRef = useRef<number | null>(null);
  const connectedAtMsRef = useRef<number | null>(null);
  const iceRestartCountRef = useRef(0);
  const activeCallRef = useRef<CallSession | null>(null);
  const addedCandidatesRef = useRef<Set<string>>(new Set());
  const pendingRemoteCandidatesRef = useRef<RTCIceCandidateInit[]>([]);
  const localCandidatesBufRef = useRef<string[]>([]);
  const appliedOfferSdpRef = useRef<string>('');
  const appliedAnswerSdpRef = useRef<string>('');

  useEffect(() => {
    activeCallRef.current = activeCall;
  }, [activeCall]);

  const sendWs = useCallback((payload: Record<string, unknown>) => {
    if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
      try {
        wsRef.current.send(JSON.stringify(payload));
      } catch {
        // Firestore remains authoritative fallback
      }
    }
  }, []);

  const clearReconnectTimer = useCallback(() => {
    if (reconnectTimerRef.current !== null) {
      window.clearTimeout(reconnectTimerRef.current);
      reconnectTimerRef.current = null;
    }
  }, []);

  const cleanupMedia = useCallback(() => {
    stopRingRef.current?.();
    stopRingRef.current = null;
    if (ringTimerRef.current !== null) {
      window.clearTimeout(ringTimerRef.current);
      ringTimerRef.current = null;
    }
    if (durationTimerRef.current !== null) {
      window.clearInterval(durationTimerRef.current);
      durationTimerRef.current = null;
    }
    clearReconnectTimer();
    if (wsRef.current) {
      try {
        wsRef.current.close();
      } catch {
        // ignore
      }
      wsRef.current = null;
    }
    if (pcRef.current) {
      try {
        pcRef.current.close();
      } catch {
        // ignore
      }
      pcRef.current = null;
    }
    if (localStreamRef.current) {
      localStreamRef.current.getTracks().forEach((t) => t.stop());
      localStreamRef.current = null;
    }
    if (remoteAudioRef.current) {
      remoteAudioRef.current.srcObject = null;
    }
    addedCandidatesRef.current.clear();
    pendingRemoteCandidatesRef.current = [];
    localCandidatesBufRef.current = [];
    appliedOfferSdpRef.current = '';
    appliedAnswerSdpRef.current = '';
    connectedAtMsRef.current = null;
    iceRestartCountRef.current = 0;
    setMuted(false);
    setReconnecting(false);
    setConnectionQuality('connecting');
    setIcePath('unknown');
    setDurationSec(0);
  }, [clearReconnectTimer]);

  const flushPendingRemoteCandidates = useCallback(async (pc: RTCPeerConnection) => {
    if (!pc.remoteDescription) return;
    const queued = pendingRemoteCandidatesRef.current;
    pendingRemoteCandidatesRef.current = [];
    for (const init of queued) {
      try {
        await pc.addIceCandidate(new RTCIceCandidate(init));
      } catch {
        // ignore stale/incompatible candidate
      }
    }
  }, []);

  const queueOrAddRemoteCandidate = useCallback(
    async (pc: RTCPeerConnection, rawOrInit: string | RTCIceCandidateInit) => {
      const key = typeof rawOrInit === 'string' ? rawOrInit : JSON.stringify(rawOrInit);
      if (addedCandidatesRef.current.has(key)) return;
      addedCandidatesRef.current.add(key);
      let init: RTCIceCandidateInit;
      try {
        init = typeof rawOrInit === 'string' ? (JSON.parse(rawOrInit) as RTCIceCandidateInit) : rawOrInit;
      } catch {
        return;
      }
      if (!pc.remoteDescription) {
        if (pendingRemoteCandidatesRef.current.length < 40) {
          pendingRemoteCandidatesRef.current.push(init);
        }
        return;
      }
      try {
        await pc.addIceCandidate(new RTCIceCandidate(init));
      } catch {
        // ignore incompatible candidate
      }
    },
    [],
  );

  const startDurationCounter = useCallback(() => {
    if (durationTimerRef.current !== null) return;
    if (!connectedAtMsRef.current) {
      connectedAtMsRef.current = Date.now();
    }
    durationTimerRef.current = window.setInterval(() => {
      setDurationSec(computeElapsedSec(connectedAtMsRef.current));
    }, 1000);
  }, []);

  const attemptIceRestart = useCallback(
    async (callId: string, isCaller: boolean) => {
      const pc = pcRef.current;
      if (!pc || pc.connectionState === 'closed') return;
      if (iceRestartCountRef.current >= MAX_ICE_RESTARTS) return;
      iceRestartCountRef.current += 1;
      setReconnecting(true);
      setConnectionQuality('reconnecting');
      setCallError('Réseau instable — tentative de reconnexion audio…');

      try {
        if (isCaller) {
          const offer = await pc.createOffer({
            iceRestart: true,
            offerToReceiveAudio: true,
            offerToReceiveVideo: false,
          });
          await pc.setLocalDescription(offer);
          appliedOfferSdpRef.current = offer.sdp || '';
          sendWs({ type: 'webrtc:offer', sdp: offer });
          await patchCallSession(callId, { sdpOffer: JSON.stringify(offer).slice(0, 20000) });
        } else if (typeof pc.restartIce === 'function') {
          pc.restartIce();
        }
      } catch {
        // graceful fallback to timer below
      }
    },
    [sendWs],
  );

  const retryReconnect = useCallback(async () => {
    const current = activeCallRef.current;
    if (!current || !user?.uid) return;
    iceRestartCountRef.current = 0;
    await attemptIceRestart(current.id, current.callerId === user.uid);
  }, [user?.uid, attemptIceRestart]);

  // Connect WebSocket signaling channel to Cloudflare Durable Object when available
  const connectSignalingWs = useCallback(
    (wsUrl: string | null, callId: string, role: 'caller' | 'callee', onOpenSend?: () => void) => {
      if (!wsUrl) return;
      if (wsRef.current) {
        try {
          wsRef.current.close();
        } catch {
          // ignore
        }
      }
      try {
        const ws = new WebSocket(wsUrl);
        wsRef.current = ws;

        ws.onopen = () => {
          onOpenSend?.();
        };

        ws.onmessage = async (event) => {
          try {
            const msg = JSON.parse(String(event.data || '{}')) as {
              type?: string;
              sdp?: RTCSessionDescriptionInit;
              candidate?: RTCIceCandidateInit;
              reason?: string;
            };
            const pc = pcRef.current;
            switch (msg.type) {
              case 'webrtc:offer':
                if (role === 'callee' && pc && msg.sdp?.sdp && msg.sdp.sdp !== appliedOfferSdpRef.current) {
                  appliedOfferSdpRef.current = msg.sdp.sdp;
                  await pc.setRemoteDescription(msg.sdp);
                  await flushPendingRemoteCandidates(pc);
                  const answer = await pc.createAnswer();
                  await pc.setLocalDescription(answer);
                  sendWs({ type: 'webrtc:answer', sdp: answer });
                  patchCallSession(callId, { sdpAnswer: JSON.stringify(answer).slice(0, 20000) });
                }
                break;

              case 'webrtc:answer':
                if (role === 'caller' && pc && msg.sdp?.sdp && msg.sdp.sdp !== appliedAnswerSdpRef.current) {
                  appliedAnswerSdpRef.current = msg.sdp.sdp;
                  await pc.setRemoteDescription(msg.sdp);
                  await flushPendingRemoteCandidates(pc);
                }
                break;

              case 'webrtc:ice':
                if (pc && msg.candidate) {
                  await queueOrAddRemoteCandidate(pc, msg.candidate);
                }
                break;

              case 'call:rejected':
              case 'call:busy':
              case 'call:missed':
              case 'call:ended': {
                const dur = computeElapsedSec(connectedAtMsRef.current);
                cleanupMedia();
                setActiveCall(null);
                if (msg.type === 'call:rejected') setCallError('Appel refusé.');
                else if (msg.type === 'call:busy') setCallError('Votre correspondant est déjà en ligne.');
                else if (msg.type === 'call:missed') setCallError('Aucune réponse (appel manqué).');
                else if (dur > 0) setCallError(null);
                if (user) updateMyCallPresence(user, 'online', ownedSalonId);
                break;
              }

              default:
                break;
            }
          } catch {
            // Firestore snapshot handles resilient delivery
          }
        };
      } catch {
        // Firestore real-time fallback remains active
      }
    },
    [cleanupMedia, flushPendingRemoteCandidates, ownedSalonId, queueOrAddRemoteCandidate, sendWs, user],
  );

  // Cleanup on unmount
  useEffect(() => {
    return () => {
      cleanupMedia();
    };
  }, [cleanupMedia]);

  // Trigger automatic ICE restart when browser regains connectivity mid-call
  useEffect(() => {
    const handleOnline = () => {
      const current = activeCallRef.current;
      if (current && user?.uid && (current.status === 'active' || current.status === 'accepted')) {
        attemptIceRestart(current.id, current.callerId === user.uid);
      }
    };
    window.addEventListener('online', handleOnline);
    return () => window.removeEventListener('online', handleOnline);
  }, [user?.uid, attemptIceRestart]);

  // Presence heartbeat (every 30s while signed in)
  useEffect(() => {
    if (!user?.uid) return;
    const publish = () => {
      const status = activeCallRef.current ? 'busy' : 'online';
      updateMyCallPresence(user, status, ownedSalonId);
    };
    publish();
    const timer = window.setInterval(publish, 30000);
    const onBeforeUnload = () => {
      updateMyCallPresence(user, 'offline', ownedSalonId);
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('beforeunload', onBeforeUnload);
      updateMyCallPresence(user, 'offline', ownedSalonId);
    };
  }, [user, ownedSalonId]);

  // Subscribe to presence map, block list, and call history
  useEffect(() => {
    if (!user?.uid) {
      setCallHistory([]);
      setPresenceMap({});
      setBlockedUsers([]);
      return;
    }
    const u1 = subscribeCallPresenceMap(setPresenceMap);
    const u2 = subscribeMyCallBlocks(user.uid, setBlockedUsers);
    const u3 = subscribeMyCallHistory(user.uid, setCallHistory);
    return () => {
      u1();
      u2();
      u3();
    };
  }, [user?.uid]);

  // Real-time incoming call listener (strictly scoped to calleeId == user.uid)
  useEffect(() => {
    if (!user?.uid) {
      setIncomingCall(null);
      return;
    }
    const q = query(
      collection(db, 'callSessions'),
      where('calleeId', '==', user.uid),
      limit(15),
    );
    return onSnapshot(
      q,
      (snap) => {
        const ringing = snap.docs
          .map((d) => ({ id: d.id, ...(d.data() as Omit<CallSession, 'id'>) }))
          .filter((c) => c.status === 'ringing')
          .sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));

        const newest = ringing[0];
        if (!newest) {
          setIncomingCall(null);
          return;
        }
        const ageMs = Date.now() - new Date(newest.createdAt).getTime();
        if (ageMs > 60000) {
          setIncomingCall(null);
          return;
        }
        if (activeCallRef.current && activeCallRef.current.id !== newest.id) {
          patchCallSession(newest.id, {
            status: 'busy',
            endedAt: new Date().toISOString(),
            endReason: 'callee_busy',
          });
          return;
        }
        if (blockedUsers.some((b) => b.blockedUid === newest.callerId)) {
          patchCallSession(newest.id, {
            status: 'blocked',
            endedAt: new Date().toISOString(),
            endReason: 'caller_blocked',
          });
          return;
        }
        setIncomingCall(newest);
      },
      () => {},
    );
  }, [user?.uid, blockedUsers]);

  // Synthesized ringtone while incoming or outgoing call is ringing
  useEffect(() => {
    const shouldRing = Boolean(incomingCall) || activeCall?.status === 'ringing';
    if (shouldRing) {
      if (!stopRingRef.current) {
        stopRingRef.current = startRingtone();
      }
    } else if (stopRingRef.current) {
      stopRingRef.current();
      stopRingRef.current = null;
    }
  }, [incomingCall, activeCall?.status]);

  const attachPeerListeners = useCallback(
    (pc: RTCPeerConnection, callId: string, role: 'caller' | 'callee') => {
      pc.ontrack = (ev) => {
        if (remoteAudioRef.current && ev.streams[0]) {
          remoteAudioRef.current.srcObject = ev.streams[0];
          remoteAudioRef.current.play().catch(() => {});
        }
      };

      pc.onicecandidate = async (ev) => {
        if (!ev.candidate) return;
        const jsonCand = JSON.stringify(ev.candidate.toJSON());
        if (jsonCand.length > 2000) return;
        sendWs({ type: 'webrtc:ice', candidate: ev.candidate.toJSON() });
        if (localCandidatesBufRef.current.length < 35) {
          localCandidatesBufRef.current = [...localCandidatesBufRef.current, jsonCand];
          const field = role === 'caller' ? 'callerCandidates' : 'calleeCandidates';
          patchCallSession(callId, { [field]: localCandidatesBufRef.current } as Partial<CallSession>);
        }
      };

      pc.onconnectionstatechange = async () => {
        if (pc.connectionState === 'connected') {
          clearReconnectTimer();
          if (ringTimerRef.current !== null) {
            window.clearTimeout(ringTimerRef.current);
            ringTimerRef.current = null;
          }
          setReconnecting(false);
          setCallError(null);
          startDurationCounter();
          const detected = await detectIcePath(pc);
          setIcePath(detected);
          setConnectionQuality(detected === 'turn_relay' ? 'relay' : 'excellent');
          patchCallSession(callId, { status: 'active', icePath: detected });
          sendWs({ type: 'call:connected' });
        } else if (pc.connectionState === 'disconnected') {
          setReconnecting(true);
          setConnectionQuality('reconnecting');
          attemptIceRestart(callId, role === 'caller');
          clearReconnectTimer();
          reconnectTimerRef.current = window.setTimeout(() => {
            if (pcRef.current && pcRef.current.connectionState !== 'connected') {
              setConnectionQuality('failed');
              setReconnecting(false);
              setCallError(
                'Connexion audio perdue (réseau instable ou hors ligne). Vérifiez votre connexion Internet.',
              );
              patchCallSession(callId, {
                status: 'failed',
                durationSec: computeElapsedSec(connectedAtMsRef.current),
                endedAt: new Date().toISOString(),
                endReason: 'connection_lost',
                errorMessage: 'Perte réseau pendant l’appel.',
              });
            }
          }, RECONNECT_GRACE_MS);
        } else if (pc.connectionState === 'failed') {
          if (iceRestartCountRef.current < MAX_ICE_RESTARTS) {
            attemptIceRestart(callId, role === 'caller');
            return;
          }
          clearReconnectTimer();
          setConnectionQuality('failed');
          setReconnecting(false);
          setCallError(
            'La connexion audio directe a échoué (réseau 4G/5G ou pare-feu restrictif). Un relais TURN externe peut être nécessaire.',
          );
          patchCallSession(callId, {
            status: 'failed',
            durationSec: computeElapsedSec(connectedAtMsRef.current),
            endedAt: new Date().toISOString(),
            endReason: 'ice_failed',
            errorMessage: 'Échec ICE WebRTC (TURN requis ou hors ligne).',
          });
        }
      };
    },
    [attemptIceRestart, clearReconnectTimer, sendWs, startDurationCounter],
  );

  // Watch active call session document in Firestore for remote SDP / ICE / renegotiation / status updates
  useEffect(() => {
    const callId = activeCall?.id;
    if (!callId || !user?.uid) return;
    const isCaller = activeCall.callerId === user.uid;

    return onSnapshot(
      doc(db, 'callSessions', callId),
      async (snap) => {
        if (!snap.exists()) return;
        const remote = { id: snap.id, ...(snap.data() as Omit<CallSession, 'id'>) };
        setActiveCall(remote);

        if (['rejected', 'busy', 'missed', 'ended', 'failed', 'blocked'].includes(remote.status)) {
          cleanupMedia();
          if (remote.status === 'rejected') setCallError('Appel refusé.');
          else if (remote.status === 'busy') setCallError('Votre correspondant est déjà en ligne.');
          else if (remote.status === 'missed') setCallError('Aucune réponse (appel manqué).');
          else if (remote.status === 'blocked') setCallError('Appel non autorisé (contact bloqué).');
          setActiveCall(null);
          if (user) updateMyCallPresence(user, 'online', ownedSalonId);
          return;
        }

        const pc = pcRef.current;
        if (!pc) return;

        // Caller applies initial or ICE-restart answer
        if (isCaller && remote.sdpAnswer) {
          try {
            const answerObj = JSON.parse(remote.sdpAnswer) as RTCSessionDescriptionInit;
            if (answerObj.sdp && answerObj.sdp !== appliedAnswerSdpRef.current && pc.signalingState === 'have-local-offer') {
              appliedAnswerSdpRef.current = answerObj.sdp;
              await pc.setRemoteDescription(answerObj);
              await flushPendingRemoteCandidates(pc);
            }
          } catch {
            // retry on next snapshot if needed
          }
        }

        // Callee handles ICE-restart offer renegotiation from caller
        if (!isCaller && remote.sdpOffer) {
          try {
            const offerObj = JSON.parse(remote.sdpOffer) as RTCSessionDescriptionInit;
            if (offerObj.sdp && offerObj.sdp !== appliedOfferSdpRef.current && pc.signalingState === 'stable') {
              appliedOfferSdpRef.current = offerObj.sdp;
              await pc.setRemoteDescription(offerObj);
              await flushPendingRemoteCandidates(pc);
              const answer = await pc.createAnswer();
              await pc.setLocalDescription(answer);
              sendWs({ type: 'webrtc:answer', sdp: answer });
              patchCallSession(callId, { sdpAnswer: JSON.stringify(answer).slice(0, 20000) });
            }
          } catch {
            // ignore out-of-order renegotiation
          }
        }

        // Queue or apply remote ICE candidates without ever dropping early ones
        const remoteList = isCaller ? remote.calleeCandidates || [] : remote.callerCandidates || [];
        for (const raw of remoteList) {
          await queueOrAddRemoteCandidate(pc, raw);
        }
      },
      () => {},
    );
  }, [activeCall?.id, activeCall?.callerId, user, ownedSalonId, cleanupMedia, flushPendingRemoteCandidates, queueOrAddRemoteCandidate, sendWs]);

  const startCall = useCallback(
    async (target: StartCallInput) => {
      if (!user?.uid) {
        setCallError('Connectez-vous pour passer un appel Bookly Call.');
        return;
      }
      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        setCallError('Connexion Internet requise : impossible de passer un appel hors ligne.');
        return;
      }
      if (target.calleeId === user.uid) {
        setCallError('Vous ne pouvez pas vous appeler vous-même.');
        return;
      }
      if (activeCallRef.current) {
        setCallError('Un appel est déjà en cours.');
        return;
      }

      setCallError(null);
      setReportNotice(null);
      setConnectionQuality('connecting');

      const blocked = await isCallBlockedBetween(user.uid, target.calleeId);
      if (blocked) {
        setCallError('Impossible de passer cet appel : un blocage est actif entre vos comptes.');
        return;
      }

      let stream: MediaStream;
      try {
        stream = await navigator.mediaDevices.getUserMedia({ audio: true, video: false });
      } catch (err) {
        setCallError(getMicErrorMessage(err));
        return;
      }
      localStreamRef.current = stream;

      try {
        const sessionMeta = await requestCallSessionFromServer({
          calleeId: target.calleeId,
          salonId: target.salonId,
        });

        const pc = new RTCPeerConnection({ iceServers: sessionMeta.iceConfig.iceServers });
        pcRef.current = pc;
        stream.getTracks().forEach((track) => pc.addTrack(track, stream));
        attachPeerListeners(pc, sessionMeta.callId, 'caller');

        const offer = await pc.createOffer({ offerToReceiveAudio: true, offerToReceiveVideo: false });
        await pc.setLocalDescription(offer);
        appliedOfferSdpRef.current = offer.sdp || '';

        const now = new Date().toISOString();
        const sessionDoc: Omit<CallSession, 'id'> = {
          roomType: 'p2p_1to1',
          maxParticipants: 2,
          transport: 'webrtc_p2p',
          signalingMode: sessionMeta.signalingMode,
          callerId: user.uid,
          callerName: (user.displayName || 'Client Bookly').slice(0, 120),
          calleeId: target.calleeId,
          calleeName: target.calleeName.slice(0, 120),
          ...(target.salonId ? { salonId: target.salonId } : {}),
          ...(target.salonName ? { salonName: target.salonName } : {}),
          ...(target.bookingId ? { bookingId: target.bookingId } : {}),
          participantKind: 'human',
          status: 'ringing',
          icePath: 'unknown',
          sdpOffer: JSON.stringify(offer).slice(0, 20000),
          callerCandidates: [],
          calleeCandidates: [],
          durationSec: 0,
          createdAt: now,
          updatedAt: now,
        };

        await setDoc(doc(db, 'callSessions', sessionMeta.callId), sessionDoc);
        setActiveCall({ id: sessionMeta.callId, ...sessionDoc });
        updateMyCallPresence(user, 'busy', ownedSalonId);

        connectSignalingWs(sessionMeta.wsUrl, sessionMeta.callId, 'caller', () => {
          sendWs({ type: 'webrtc:offer', sdp: offer });
        });

        ringTimerRef.current = window.setTimeout(() => {
          if (activeCallRef.current?.id === sessionMeta.callId && activeCallRef.current.status === 'ringing') {
            sendWs({ type: 'call:end', reason: 'timeout_no_answer' });
            patchCallSession(sessionMeta.callId, {
              status: 'missed',
              endedAt: new Date().toISOString(),
              endReason: 'timeout_no_answer',
            });
            createMissedCallNotification({
              recipientUid: target.calleeId,
              callerName: user.displayName || 'Un utilisateur Bookly',
              callId: sessionMeta.callId,
            });
          }
        }, RING_TIMEOUT_MS);
      } catch (err) {
        cleanupMedia();
        setCallError(err instanceof Error ? err.message : 'Impossible d’initier l’appel.');
      }
    },
    [user, ownedSalonId, attachPeerListeners, cleanupMedia, connectSignalingWs, sendWs],
  );

  const acceptIncomingCall = useCallback(async () => {
    if (!incomingCall || !user?.uid) return;
    setCallError(null);
    setConnectionQuality('connecting');
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true, video: false });
    } catch (err) {
      setCallError(getMicErrorMessage(err));
      return;
    }
    localStreamRef.current = stream;

    try {
      const joinMeta = await joinCallSessionOnServer({
        callId: incomingCall.id,
        peerId: incomingCall.callerId,
        salonId: incomingCall.salonId,
        role: 'callee',
      });
      const pc = new RTCPeerConnection({ iceServers: joinMeta.iceConfig.iceServers });
      pcRef.current = pc;
      stream.getTracks().forEach((track) => pc.addTrack(track, stream));
      attachPeerListeners(pc, incomingCall.id, 'callee');

      if (incomingCall.sdpOffer) {
        const offerObj = JSON.parse(incomingCall.sdpOffer) as RTCSessionDescriptionInit;
        appliedOfferSdpRef.current = offerObj.sdp || '';
        await pc.setRemoteDescription(offerObj);
        await flushPendingRemoteCandidates(pc);
      }
      const answer = await pc.createAnswer();
      await pc.setLocalDescription(answer);

      const acceptedAt = new Date().toISOString();
      await patchCallSession(incomingCall.id, {
        status: 'accepted',
        acceptedAt,
        sdpAnswer: JSON.stringify(answer).slice(0, 20000),
      });

      connectSignalingWs(joinMeta.wsUrl, incomingCall.id, 'callee', () => {
        sendWs({ type: 'call:accept' });
        sendWs({ type: 'webrtc:answer', sdp: answer });
      });

      setActiveCall({ ...incomingCall, status: 'accepted', acceptedAt });
      setIncomingCall(null);
      updateMyCallPresence(user, 'busy', ownedSalonId);
    } catch (err) {
      cleanupMedia();
      setCallError(err instanceof Error ? err.message : 'Impossible de décrocher l’appel.');
    }
  }, [incomingCall, user, ownedSalonId, attachPeerListeners, cleanupMedia, connectSignalingWs, flushPendingRemoteCandidates, sendWs]);

  const rejectIncomingCall = useCallback(async () => {
    if (!incomingCall) return;
    const callId = incomingCall.id;
    setIncomingCall(null);
    stopRingRef.current?.();
    stopRingRef.current = null;
    await patchCallSession(callId, {
      status: 'rejected',
      endedAt: new Date().toISOString(),
      endReason: 'callee_rejected',
    });
  }, [incomingCall]);

  const endActiveCall = useCallback(
    async (reason = 'hangup') => {
      const current = activeCallRef.current;
      const finalDuration = computeElapsedSec(connectedAtMsRef.current);
      sendWs({ type: 'call:end', reason });
      cleanupMedia();
      setActiveCall(null);
      if (user) updateMyCallPresence(user, 'online', ownedSalonId);
      if (current) {
        await patchCallSession(current.id, {
          status: 'ended',
          durationSec: finalDuration,
          endedAt: new Date().toISOString(),
          endReason: reason,
        });
      }
    },
    [cleanupMedia, ownedSalonId, sendWs, user],
  );

  const toggleMute = useCallback(() => {
    const stream = localStreamRef.current;
    if (!stream) return;
    const next = !muted;
    stream.getAudioTracks().forEach((t) => {
      t.enabled = !next;
    });
    setMuted(next);
  }, [muted]);

  // Listen for native Android Capacitor FCM token updates & lock-screen Accept/Reject intents
  const pendingNativeActionRef = useRef<{ action: 'accept' | 'reject'; callId: string } | null>(null);
  useEffect(() => {
    if (!user?.uid) return;
    return attachNativeCallBridgeListeners({
      uid: user.uid,
      onCallAction: (intent) => {
        pendingNativeActionRef.current = intent;
      },
    });
  }, [user?.uid]);

  useEffect(() => {
    const pending = pendingNativeActionRef.current;
    if (!pending || !incomingCall || incomingCall.id !== pending.callId) return;
    pendingNativeActionRef.current = null;
    if (pending.action === 'accept') {
      acceptIncomingCall();
    } else if (pending.action === 'reject') {
      rejectIncomingCall();
    }
  }, [incomingCall, acceptIncomingCall, rejectIncomingCall]);

  const peerUid = activeCall
    ? activeCall.callerId === user?.uid
      ? activeCall.calleeId
      : activeCall.callerId
    : incomingCall?.callerId || '';
  const peerName = activeCall
    ? activeCall.callerId === user?.uid
      ? activeCall.calleeName
      : activeCall.callerName
    : incomingCall?.callerName || '';

  return (
    <BooklyCallContext.Provider
      value={{
        activeCall,
        incomingCall,
        callHistory,
        presenceMap,
        blockedUsers,
        icePath,
        connectionQuality,
        reconnecting,
        muted,
        durationSec,
        callError,
        startCall,
        acceptIncomingCall,
        rejectIncomingCall,
        endActiveCall,
        retryReconnect,
        toggleMute,
        clearCallError: () => setCallError(null),
      }}
    >
      {children}
      <audio ref={remoteAudioRef} autoPlay playsInline className="hidden" />

      {/* Transient error banner */}
      {callError && !activeCall && !incomingCall && (
        <div className="fixed bottom-20 right-4 z-50 max-w-sm rounded-2xl bg-rose-950/95 border border-rose-500/40 text-white px-4 py-3 text-xs shadow-2xl flex items-start gap-2.5">
          <AlertTriangle className="w-4 h-4 text-rose-300 shrink-0 mt-0.5" />
          <div className="flex-1">
            <p className="font-semibold">Bookly Call</p>
            <p className="text-rose-100 mt-0.5">{callError}</p>
          </div>
          <button
            type="button"
            onClick={() => setCallError(null)}
            className="text-rose-200 hover:text-white cursor-pointer text-xs font-bold"
          >
            ✕
          </button>
        </div>
      )}

      {/* Incoming Call Modal Screen */}
      {incomingCall && !activeCall && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4">
          <div className="w-full max-w-sm rounded-3xl bg-[#0B0714] border border-emerald-500/35 text-white p-6 text-center shadow-2xl space-y-5">
            <div className="mx-auto w-20 h-20 rounded-full bg-emerald-500/20 border-2 border-emerald-400/50 flex items-center justify-center animate-pulse">
              <PhoneIncoming className="w-9 h-9 text-emerald-400" />
            </div>
            <div>
              <p className="text-[11px] font-semibold text-[#C4B5FD] uppercase tracking-wider">
                Appel entrant — Bookly Call
              </p>
              <h3 className="font-display font-extrabold text-2xl mt-1.5">{incomingCall.callerName}</h3>
              {incomingCall.salonName && (
                <p className="text-xs text-white/75 mt-1">{incomingCall.salonName}</p>
              )}
              {incomingCall.bookingId && (
                <p className="text-[11px] text-[#C4B5FD] mt-0.5">Lié à un rendez-vous Bookly</p>
              )}
              <p className="text-[11px] text-emerald-300 mt-2.5 flex items-center justify-center gap-1.5">
                <Wifi className="w-3.5 h-3.5" /> Audio chiffré WebRTC · 0 GSM
              </p>
            </div>
            <div className="flex items-center justify-center gap-3">
              <button
                type="button"
                onClick={rejectIncomingCall}
                className="flex-1 inline-flex items-center justify-center gap-2 rounded-2xl bg-rose-600 hover:bg-rose-700 py-3.5 px-4 text-sm font-semibold cursor-pointer"
              >
                <PhoneOff className="w-4 h-4" /> Refuser
              </button>
              <button
                type="button"
                onClick={acceptIncomingCall}
                className="flex-1 inline-flex items-center justify-center gap-2 rounded-2xl bg-emerald-600 hover:bg-emerald-700 py-3.5 px-4 text-sm font-semibold cursor-pointer"
              >
                <Phone className="w-4 h-4" /> Décrocher
              </button>
            </div>
            {user && (
              <button
                type="button"
                onClick={async () => {
                  await blockUserForCalls(user.uid, incomingCall.callerId, incomingCall.callerName, 'Appel bloqué');
                  await rejectIncomingCall();
                }}
                className="inline-flex items-center gap-1.5 text-[11px] text-white/60 hover:text-rose-300 cursor-pointer"
              >
                <Ban className="w-3.5 h-3.5" /> Bloquer cet appelant
              </button>
            )}
          </div>
        </div>
      )}

      {/* Outgoing / Active / Reconnecting Call Screen */}
      {activeCall && (
        <div className="fixed bottom-5 right-5 left-5 sm:left-auto z-50 sm:w-80 rounded-3xl bg-[#0B0714] border border-[#7C3AED]/60 text-white p-5 shadow-2xl space-y-4">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <p className="text-[11px] font-semibold text-[#C4B5FD] flex items-center gap-1.5">
                {reconnecting ? (
                  <>
                    <RefreshCw className="w-3 h-3 text-amber-400 animate-spin" />
                    <span className="text-amber-300">Reconnexion réseau…</span>
                  </>
                ) : activeCall.status === 'ringing' ? (
                  'Appel sortant…'
                ) : activeCall.status === 'active' ? (
                  'En communication'
                ) : (
                  'Connexion audio…'
                )}
              </p>
              <h4 className="font-display font-bold text-lg truncate">{peerName}</h4>
              {activeCall.salonName && (
                <p className="text-[11px] text-white/60 truncate">{activeCall.salonName}</p>
              )}
            </div>
            <span className="font-mono text-sm font-bold text-emerald-300 tabular-nums shrink-0">
              {formatCallDuration(durationSec)}
            </span>
          </div>

          <div className="flex items-center justify-between text-[11px] text-white/80 bg-white/5 rounded-xl px-3 py-2">
            <span className="inline-flex items-center gap-1.5">
              <ShieldCheck
                className={`w-3.5 h-3.5 ${
                  connectionQuality === 'failed'
                    ? 'text-rose-400'
                    : reconnecting
                      ? 'text-amber-400'
                      : 'text-emerald-400'
                }`}
              />
              {icePath === 'direct_p2p'
                ? 'Direct P2P (chiffré)'
                : icePath === 'turn_relay'
                  ? 'Relais TURN (chiffré)'
                  : reconnecting
                    ? 'Relance ICE…'
                    : 'Négociation ICE…'}
            </span>
            <span className="text-[10px] text-white/50">0 GSM</span>
          </div>

          {callError && (
            <div className="rounded-xl bg-amber-500/15 border border-amber-400/30 px-3 py-2 text-[11px] text-amber-200 flex items-center justify-between gap-2">
              <span className="leading-snug">{callError}</span>
              <button
                type="button"
                onClick={retryReconnect}
                className="shrink-0 rounded-lg bg-amber-400/20 hover:bg-amber-400/30 px-2 py-1 text-[10px] font-semibold text-amber-100 cursor-pointer"
              >
                Réessayer
              </button>
            </div>
          )}

          {reportNotice && <p className="text-[11px] text-emerald-300">{reportNotice}</p>}

          <div className="flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={toggleMute}
              className={`flex-1 inline-flex items-center justify-center gap-1.5 rounded-xl py-2.5 text-xs font-semibold cursor-pointer ${
                muted ? 'bg-amber-500 text-[#0B0714]' : 'bg-white/10 hover:bg-white/20 text-white'
              }`}
            >
              {muted ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
              <span>{muted ? 'Muet' : 'Micro'}</span>
            </button>
            <button
              type="button"
              onClick={() => endActiveCall('hangup')}
              className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-xl bg-rose-600 hover:bg-rose-700 py-2.5 text-xs font-semibold cursor-pointer"
            >
              <PhoneOff className="w-4 h-4" /> {activeCall.status === 'ringing' ? 'Annuler' : 'Raccrocher'}
            </button>
          </div>

          {user && peerUid && (
            <div className="flex items-center justify-between text-[10px] text-white/55 pt-1 border-t border-white/10">
              <button
                type="button"
                onClick={async () => {
                  await blockUserForCalls(user.uid, peerUid, peerName);
                  await endActiveCall('blocked');
                }}
                className="inline-flex items-center gap-1 hover:text-rose-300 cursor-pointer"
              >
                <Ban className="w-3 h-3" /> Bloquer
              </button>
              <button
                type="button"
                onClick={async () => {
                  await reportCallAbuse({
                    reporterUid: user.uid,
                    reporterName: user.displayName || 'Utilisateur',
                    targetUid: peerUid,
                    targetName: peerName,
                    callId: activeCall.id,
                    reason: 'Comportement abusif pendant un appel Bookly Call',
                  });
                  setReportNotice('Signalement envoyé au Super Admin.');
                }}
                className="inline-flex items-center gap-1 hover:text-amber-300 cursor-pointer"
              >
                <Flag className="w-3 h-3" /> Signaler
              </button>
            </div>
          )}
        </div>
      )}
    </BooklyCallContext.Provider>
  );
};
