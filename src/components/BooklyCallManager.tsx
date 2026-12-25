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
  ShieldCheck,
  Wifi,
} from 'lucide-react';
import { db } from '../lib/firebase';
import {
  blockUserForCalls,
  createMissedCallNotification,
  detectIcePath,
  fetchCallIceConfig,
  formatCallDuration,
  isCallBlockedBetween,
  patchCallSession,
  reportCallAbuse,
  requestCallSessionFromServer,
  subscribeCallPresenceMap,
  subscribeMyCallBlocks,
  subscribeMyCallHistory,
  updateMyCallPresence,
} from '../lib/booklyCallService';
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

interface BooklyCallContextValue {
  activeCall: CallSession | null;
  incomingCall: CallSession | null;
  callHistory: CallSession[];
  presenceMap: Record<string, CallPresence>;
  blockedUsers: CallBlock[];
  icePath: CallIcePathType;
  muted: boolean;
  durationSec: number;
  callError: string | null;
  startCall: (target: StartCallInput) => Promise<void>;
  acceptIncomingCall: () => Promise<void>;
  rejectIncomingCall: () => Promise<void>;
  endActiveCall: (reason?: string) => Promise<void>;
  toggleMute: () => void;
  clearCallError: () => void;
}

const BooklyCallContext = createContext<BooklyCallContextValue | null>(null);

export function useBooklyCall(): BooklyCallContextValue | null {
  return useContext(BooklyCallContext);
}

const RING_TIMEOUT_MS = 45000;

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
  } catch {
    // Autoplay may be restricted until user interaction
  }
  return () => {
    stopped = true;
    if (intervalId !== null) window.clearInterval(intervalId);
    if (ctx && ctx.state !== 'closed') {
      ctx.close().catch(() => {});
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
  }
  return err instanceof Error ? err.message : 'Erreur d’accès au microphone.';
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
  const activeCallRef = useRef<CallSession | null>(null);
  const addedCandidatesRef = useRef<Set<string>>(new Set());
  const localCandidatesBufRef = useRef<string[]>([]);
  const answerSetRef = useRef<boolean>(false);

  useEffect(() => {
    activeCallRef.current = activeCall;
  }, [activeCall]);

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
    localCandidatesBufRef.current = [];
    answerSetRef.current = false;
    setMuted(false);
    setIcePath('unknown');
    setDurationSec(0);
  }, []);

  // Cleanup on unmount
  useEffect(() => {
    return () => {
      cleanupMedia();
    };
  }, [cleanupMedia]);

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
        // Ignore stale ringing calls older than 60s
        const ageMs = Date.now() - new Date(newest.createdAt).getTime();
        if (ageMs > 60000) {
          setIncomingCall(null);
          return;
        }
        // Auto-reject with busy if user already in another call
        if (activeCallRef.current && activeCallRef.current.id !== newest.id) {
          patchCallSession(newest.id, {
            status: 'busy',
            endedAt: new Date().toISOString(),
            endReason: 'callee_busy',
          });
          return;
        }
        // Auto-reject if caller is blocked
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

  const startDurationCounter = useCallback(() => {
    if (durationTimerRef.current !== null) return;
    const startedAt = Date.now();
    durationTimerRef.current = window.setInterval(() => {
      setDurationSec(Math.floor((Date.now() - startedAt) / 1000));
    }, 1000);
  }, []);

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
        if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
          wsRef.current.send(
            JSON.stringify({ type: 'webrtc:ice', candidate: ev.candidate.toJSON() }),
          );
        }
        if (localCandidatesBufRef.current.length < 35) {
          localCandidatesBufRef.current = [...localCandidatesBufRef.current, jsonCand];
          const field = role === 'caller' ? 'callerCandidates' : 'calleeCandidates';
          patchCallSession(callId, { [field]: localCandidatesBufRef.current } as Partial<CallSession>);
        }
      };

      pc.onconnectionstatechange = async () => {
        if (pc.connectionState === 'connected') {
          if (ringTimerRef.current !== null) {
            window.clearTimeout(ringTimerRef.current);
            ringTimerRef.current = null;
          }
          startDurationCounter();
          const detected = await detectIcePath(pc);
          setIcePath(detected);
          patchCallSession(callId, { status: 'active', icePath: detected });
          if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
            wsRef.current.send(JSON.stringify({ type: 'call:connected' }));
          }
        } else if (pc.connectionState === 'failed') {
          setCallError(
            'La connexion audio directe a échoué (réseau restrictif ou perte Internet). Un serveur relais TURN externe peut être nécessaire.',
          );
          patchCallSession(callId, {
            status: 'failed',
            endedAt: new Date().toISOString(),
            endReason: 'ice_failed',
            errorMessage: 'Échec ICE WebRTC (TURN requis ou hors ligne).',
          });
        } else if (pc.connectionState === 'disconnected') {
          setCallError('Connexion réseau instable…');
        }
      };
    },
    [startDurationCounter],
  );

  // Watch active call session document in Firestore for remote SDP / ICE / status updates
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

        // Caller applies remote answer once
        if (isCaller && remote.sdpAnswer && !answerSetRef.current && pc.signalingState === 'have-local-offer') {
          try {
            answerSetRef.current = true;
            await pc.setRemoteDescription(JSON.parse(remote.sdpAnswer) as RTCSessionDescriptionInit);
          } catch {
            answerSetRef.current = false;
          }
        }

        // Apply remote ICE candidates
        const remoteList = isCaller ? remote.calleeCandidates || [] : remote.callerCandidates || [];
        for (const raw of remoteList) {
          if (addedCandidatesRef.current.has(raw)) continue;
          addedCandidatesRef.current.add(raw);
          try {
            const init = JSON.parse(raw) as RTCIceCandidateInit;
            if (pc.remoteDescription) {
              await pc.addIceCandidate(new RTCIceCandidate(init));
            }
          } catch {
            // ignore malformed/early candidate
          }
        }
      },
      () => {},
    );
  }, [activeCall?.id, activeCall?.callerId, user, ownedSalonId, cleanupMedia]);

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

      // Anti-harassment check (both directions)
      const blocked = await isCallBlockedBetween(user.uid, target.calleeId);
      if (blocked) {
        setCallError('Impossible de passer cet appel : un blocage est actif entre vos comptes.');
        return;
      }

      // Request microphone permission first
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

        // Optional Cloudflare Durable Object WebSocket connection when deployed on Workers
        if (sessionMeta.wsUrl) {
          try {
            const ws = new WebSocket(sessionMeta.wsUrl);
            wsRef.current = ws;
            ws.onopen = () => {
              ws.send(JSON.stringify({ type: 'webrtc:offer', sdp: offer }));
            };
          } catch {
            // Firestore real-time fallback remains active
          }
        }

        // Honest 45s missed-call timeout
        ringTimerRef.current = window.setTimeout(() => {
          if (activeCallRef.current?.id === sessionMeta.callId && activeCallRef.current.status === 'ringing') {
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
    [user, ownedSalonId, attachPeerListeners, cleanupMedia],
  );

  const acceptIncomingCall = useCallback(async () => {
    if (!incomingCall || !user?.uid) return;
    setCallError(null);
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true, video: false });
    } catch (err) {
      setCallError(getMicErrorMessage(err));
      return;
    }
    localStreamRef.current = stream;

    try {
      const iceConfig = await fetchCallIceConfig();
      const pc = new RTCPeerConnection({ iceServers: iceConfig.iceServers });
      pcRef.current = pc;
      stream.getTracks().forEach((track) => pc.addTrack(track, stream));
      attachPeerListeners(pc, incomingCall.id, 'callee');

      if (incomingCall.sdpOffer) {
        await pc.setRemoteDescription(JSON.parse(incomingCall.sdpOffer) as RTCSessionDescriptionInit);
      }
      const answer = await pc.createAnswer();
      await pc.setLocalDescription(answer);

      const acceptedAt = new Date().toISOString();
      await patchCallSession(incomingCall.id, {
        status: 'accepted',
        acceptedAt,
        sdpAnswer: JSON.stringify(answer).slice(0, 20000),
      });
      setActiveCall({ ...incomingCall, status: 'accepted', acceptedAt });
      setIncomingCall(null);
      updateMyCallPresence(user, 'busy', ownedSalonId);
      startDurationCounter();
    } catch (err) {
      cleanupMedia();
      setCallError(err instanceof Error ? err.message : 'Impossible de décrocher l’appel.');
    }
  }, [incomingCall, user, ownedSalonId, attachPeerListeners, startDurationCounter, cleanupMedia]);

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
      const finalDuration = durationSec;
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
    [durationSec, cleanupMedia, user, ownedSalonId],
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
        muted,
        durationSec,
        callError,
        startCall,
        acceptIncomingCall,
        rejectIncomingCall,
        endActiveCall,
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

      {/* Incoming Call Modal Overlay */}
      {incomingCall && !activeCall && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4">
          <div className="w-full max-w-sm rounded-3xl bg-[#0B0714] border border-white/15 text-white p-6 text-center shadow-2xl space-y-5">
            <div className="mx-auto w-16 h-16 rounded-full bg-emerald-500/20 border border-emerald-400/40 flex items-center justify-center animate-pulse">
              <PhoneIncoming className="w-8 h-8 text-emerald-400" />
            </div>
            <div>
              <p className="text-xs font-semibold text-[#C4B5FD] uppercase tracking-wider">
                Appel entrant — Bookly Call
              </p>
              <h3 className="font-display font-extrabold text-xl mt-1">{incomingCall.callerName}</h3>
              {incomingCall.salonName && (
                <p className="text-xs text-white/70 mt-0.5">{incomingCall.salonName}</p>
              )}
              <p className="text-[11px] text-emerald-300 mt-2 flex items-center justify-center gap-1">
                <Wifi className="w-3 h-3" /> Audio chiffré 100 % Internet (WebRTC)
              </p>
            </div>
            <div className="flex items-center justify-center gap-4">
              <button
                type="button"
                onClick={rejectIncomingCall}
                className="flex-1 inline-flex items-center justify-center gap-2 rounded-2xl bg-rose-600 hover:bg-rose-700 py-3 px-4 text-sm font-semibold cursor-pointer"
              >
                <PhoneOff className="w-4 h-4" /> Refuser
              </button>
              <button
                type="button"
                onClick={acceptIncomingCall}
                className="flex-1 inline-flex items-center justify-center gap-2 rounded-2xl bg-emerald-600 hover:bg-emerald-700 py-3 px-4 text-sm font-semibold cursor-pointer"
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

      {/* Outgoing / Active Call Floating Panel */}
      {activeCall && (
        <div className="fixed bottom-5 right-5 z-50 w-full max-w-xs rounded-3xl bg-[#0B0714] border border-[#7C3AED]/50 text-white p-5 shadow-2xl space-y-4">
          <div className="flex items-start justify-between gap-2">
            <div>
              <p className="text-[11px] font-semibold text-[#C4B5FD]">
                {activeCall.status === 'ringing'
                  ? 'Appel en cours...'
                  : activeCall.status === 'active'
                    ? 'En communication'
                    : 'Connexion audio...'}
              </p>
              <h4 className="font-display font-bold text-base truncate max-w-[190px]">{peerName}</h4>
            </div>
            <span className="font-mono text-sm font-bold text-emerald-300 tabular-nums">
              {formatCallDuration(durationSec)}
            </span>
          </div>

          <div className="flex items-center justify-between text-[11px] text-white/75 bg-white/5 rounded-xl px-3 py-2">
            <span className="inline-flex items-center gap-1">
              <ShieldCheck className="w-3.5 h-3.5 text-emerald-400" />
              {icePath === 'direct_p2p'
                ? 'Direct P2P (chiffré)'
                : icePath === 'turn_relay'
                  ? 'Relais TURN (chiffré)'
                  : 'Négociation ICE...'}
            </span>
            <span className="text-[10px] text-white/50">0 GSM</span>
          </div>

          {reportNotice && (
            <p className="text-[11px] text-emerald-300">{reportNotice}</p>
          )}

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
              <PhoneOff className="w-4 h-4" /> Raccrocher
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
