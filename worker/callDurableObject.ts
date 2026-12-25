// Cloudflare Durable Object managing authoritative Bookly Call WebRTC signaling state
// Handles ONLY signaling (SDP Offer/Answer, ICE candidates, call lifecycle & presence).
// Does NOT relay audio/media — direct P2P WebRTC or external TURN handles media.

import { verifyEphemeralCallToken, type EphemeralCallTokenPayload } from './firebaseJwt';

export type SignalingCallState =
  | 'idle'
  | 'ringing'
  | 'accepted'
  | 'active'
  | 'rejected'
  | 'busy'
  | 'missed'
  | 'ended'
  | 'failed';

export interface CallRoomMetadata {
  callId: string;
  roomType: 'p2p_1to1' | 'group_sfu_reserved';
  maxParticipants: number;
  state: SignalingCallState;
  callerUid?: string;
  calleeUid?: string;
  createdAt?: string;
  acceptedAt?: string;
  endedAt?: string;
  endReason?: string;
  lastError?: string;
}

interface AttachedClient {
  socket: WebSocket;
  uid: string;
  role: 'caller' | 'callee' | 'ai';
}

interface DurableObjectStateLike {
  storage: {
    get: <T = unknown>(key: string) => Promise<T | undefined>;
    put: (key: string, value: unknown) => Promise<void>;
    setAlarm?: (scheduledTime: number) => Promise<void>;
  };
}

export class BooklyCallRoom {
  private state: DurableObjectStateLike;
  private env: { CALL_SIGNING_SECRET?: string };
  private clients = new Map<string, AttachedClient>();

  constructor(state: DurableObjectStateLike, env: { CALL_SIGNING_SECRET?: string }) {
    this.state = state;
    this.env = env;
  }

  private async getMeta(defaultCallId = 'room'): Promise<CallRoomMetadata> {
    const saved = await this.state.storage.get<CallRoomMetadata>('meta');
    if (saved) return saved;
    return {
      callId: defaultCallId,
      roomType: 'p2p_1to1',
      maxParticipants: 2,
      state: 'idle',
    };
  }

  private async saveMeta(meta: CallRoomMetadata): Promise<void> {
    await this.state.storage.put('meta', meta);
  }

  private broadcast(payload: Record<string, unknown>, excludeUid?: string): void {
    const raw = JSON.stringify(payload);
    for (const [uid, client] of this.clients.entries()) {
      if (excludeUid && uid === excludeUid) continue;
      try {
        client.socket.send(raw);
      } catch {
        this.clients.delete(uid);
      }
    }
  }

  async alarm(): Promise<void> {
    const meta = await this.getMeta();
    if (meta.state === 'ringing') {
      meta.state = 'missed';
      meta.endedAt = new Date().toISOString();
      meta.endReason = 'timeout_no_answer';
      await this.saveMeta(meta);
      this.broadcast({ type: 'call:missed', callId: meta.callId, reason: 'Aucune réponse (45 s).' });
    }
  }

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);
    const callId = url.searchParams.get('callId') || 'room';
    const token = url.searchParams.get('token') || '';

    if (request.method === 'GET' && url.pathname.endsWith('/state')) {
      const meta = await this.getMeta(callId);
      return new Response(
        JSON.stringify({
          ok: true,
          ...meta,
          connectedParticipants: Array.from(this.clients.keys()),
        }),
        { headers: { 'Content-Type': 'application/json; charset=utf-8' } },
      );
    }

    if (request.headers.get('Upgrade') !== 'websocket') {
      return new Response('Connexion WebSocket attendue.', { status: 426 });
    }

    const secret = this.env.CALL_SIGNING_SECRET?.trim() || '';
    let verified: EphemeralCallTokenPayload;
    try {
      verified = await verifyEphemeralCallToken(token, secret);
    } catch (err) {
      return new Response(
        JSON.stringify({ ok: false, error: err instanceof Error ? err.message : 'Jeton invalide.' }),
        { status: 401, headers: { 'Content-Type': 'application/json; charset=utf-8' } },
      );
    }

    if (verified.callId !== callId) {
      return new Response(JSON.stringify({ ok: false, error: 'Jeton non valide pour cet appel.' }), {
        status: 403,
        headers: { 'Content-Type': 'application/json; charset=utf-8' },
      });
    }

    const meta = await this.getMeta(callId);
    if (!this.clients.has(verified.uid) && this.clients.size >= meta.maxParticipants) {
      return new Response(JSON.stringify({ ok: false, error: 'Salle d’appel complète (max atteint).' }), {
        status: 409,
        headers: { 'Content-Type': 'application/json; charset=utf-8' },
      });
    }

    // Create Cloudflare WebSocketPair at runtime
    const WsPairCtor = (globalThis as unknown as { WebSocketPair?: new () => { 0: WebSocket; 1: WebSocket } })
      .WebSocketPair;
    if (!WsPairCtor) {
      return new Response('WebSocketPair indisponible dans ce runtime.', { status: 500 });
    }
    const pair = new WsPairCtor();
    const clientSocket = pair[0];
    const serverSocket = pair[1] as WebSocket & { accept?: () => void };
    serverSocket.accept?.();

    this.clients.set(verified.uid, {
      socket: serverSocket,
      uid: verified.uid,
      role: verified.role,
    });

    if (verified.role === 'caller' && !meta.callerUid) {
      meta.callerUid = verified.uid;
      meta.calleeUid = verified.peerUid;
      meta.createdAt = meta.createdAt || new Date().toISOString();
      if (meta.state === 'idle') {
        meta.state = 'ringing';
        // Arm 45s real missed-call alarm in Durable Object storage
        await this.state.storage.setAlarm?.(Date.now() + 45000);
      }
      await this.saveMeta(meta);
    }

    serverSocket.send(
      JSON.stringify({
        type: 'room:init',
        callId: meta.callId,
        roomType: meta.roomType,
        state: meta.state,
        participants: Array.from(this.clients.keys()),
      }),
    );
    this.broadcast(
      { type: 'peer:joined', callId: meta.callId, uid: verified.uid, role: verified.role },
      verified.uid,
    );

    serverSocket.addEventListener('message', async (ev: MessageEvent) => {
      try {
        const rawText = typeof ev.data === 'string' ? ev.data : '';
        if (!rawText || rawText.length > 65536) return;
        const msg = JSON.parse(rawText) as {
          type?: string;
          sdp?: unknown;
          candidate?: unknown;
          reason?: string;
        };
        const current = await this.getMeta(callId);

        switch (msg.type) {
          case 'webrtc:offer':
          case 'webrtc:answer':
          case 'webrtc:ice':
            this.broadcast(
              {
                type: msg.type,
                callId,
                from: verified.uid,
                sdp: msg.sdp,
                candidate: msg.candidate,
              },
              verified.uid,
            );
            break;

          case 'call:accept':
            if (current.state === 'ringing' || current.state === 'idle') {
              current.state = 'accepted';
              current.acceptedAt = new Date().toISOString();
              await this.saveMeta(current);
              this.broadcast({ type: 'call:accepted', callId, by: verified.uid, acceptedAt: current.acceptedAt });
            }
            break;

          case 'call:connected':
            current.state = 'active';
            await this.saveMeta(current);
            this.broadcast({ type: 'call:active', callId, by: verified.uid });
            break;

          case 'call:reject':
            current.state = 'rejected';
            current.endedAt = new Date().toISOString();
            current.endReason = String(msg.reason || 'rejected').slice(0, 80);
            await this.saveMeta(current);
            this.broadcast({ type: 'call:rejected', callId, by: verified.uid, reason: current.endReason });
            break;

          case 'call:busy':
            current.state = 'busy';
            current.endedAt = new Date().toISOString();
            current.endReason = 'busy';
            await this.saveMeta(current);
            this.broadcast({ type: 'call:busy', callId, by: verified.uid });
            break;

          case 'call:end':
            current.state = 'ended';
            current.endedAt = new Date().toISOString();
            current.endReason = String(msg.reason || 'hangup').slice(0, 80);
            await this.saveMeta(current);
            this.broadcast({ type: 'call:ended', callId, by: verified.uid, reason: current.endReason });
            break;

          case 'call:ping':
            serverSocket.send(JSON.stringify({ type: 'call:pong', ts: Date.now() }));
            break;

          default:
            break;
        }
      } catch (err) {
        const current = await this.getMeta(callId);
        current.lastError = err instanceof Error ? err.message.slice(0, 200) : 'Erreur signalisation';
        await this.saveMeta(current);
      }
    });

    const handleDisconnect = () => {
      this.clients.delete(verified.uid);
      this.broadcast({ type: 'peer:left', callId, uid: verified.uid }, verified.uid);
    };
    serverSocket.addEventListener('close', handleDisconnect);
    serverSocket.addEventListener('error', handleDisconnect);

    return new Response(null, { status: 101, webSocket: clientSocket } as ResponseInit);
  }
}
