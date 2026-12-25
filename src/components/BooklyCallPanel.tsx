import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  Ban,
  CheckCircle2,
  Flag,
  Mic,
  Phone,
  PhoneIncoming,
  PhoneMissed,
  PhoneOutgoing,
  ShieldCheck,
  Trash2,
  Wifi,
} from 'lucide-react';
import {
  blockUserForCalls,
  fetchCallReadiness,
  formatCallDuration,
  getMicrophonePermissionState,
  isPresenceOnline,
  reportCallAbuse,
  unblockUserForCalls,
  type BooklyCallStatusResponse,
} from '../lib/booklyCallService';
import { useBooklyCall } from './BooklyCallManager';
import type { CallSession, UserProfile } from '../types/bookly';

export interface CallContactOption {
  uid: string;
  name: string;
  subtitle?: string;
  salonId?: string;
  salonName?: string;
  bookingId?: string;
}

interface BooklyCallPanelProps {
  user: UserProfile;
  contacts: CallContactOption[];
  title?: string;
}

const CALL_STATUS_FR: Record<CallSession['status'], string> = {
  ringing: 'Sonnerie',
  accepted: 'Accepté',
  active: 'En cours',
  rejected: 'Refusé',
  busy: 'Occupé',
  missed: 'Manqué',
  ended: 'Terminé',
  failed: 'Échec réseau',
  blocked: 'Bloqué',
  offline: 'Hors ligne',
};

export const BooklyCallPanel: React.FC<BooklyCallPanelProps> = ({
  user,
  contacts,
  title = 'BOOKLY CALL — Appels audio WebRTC (100 % Internet)',
}) => {
  const callCtx = useBooklyCall();
  const [readiness, setReadiness] = useState<BooklyCallStatusResponse | null>(null);
  const [micPerm, setMicPerm] = useState<'granted' | 'denied' | 'prompt' | 'unknown'>('unknown');
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    let mounted = true;
    fetchCallReadiness().then((data) => {
      if (mounted) setReadiness(data);
    });
    getMicrophonePermissionState().then((state) => {
      if (mounted) setMicPerm(state);
    });
    return () => {
      mounted = false;
    };
  }, []);

  if (!callCtx) return null;

  const uniqueContacts = contacts.filter(
    (c, idx, arr) => c.uid && c.uid !== user.uid && arr.findIndex((x) => x.uid === c.uid) === idx,
  );

  return (
    <div className="space-y-4">
      {/* Honest Infrastructure Readiness Header */}
      <div className="rounded-2xl bg-[#0B0714] text-white p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <h3 className="font-display font-bold text-base flex items-center gap-2">
              <Phone className="w-4 h-4 text-emerald-400" />
              <span>{title}</span>
            </h3>
            <p className="text-xs text-white/70 mt-0.5 flex items-center gap-1.5">
              <Wifi className="w-3.5 h-3.5 text-emerald-400" />
              <span>Audio chiffré WebRTC direct (P2P) · Relais TURN optionnel · 0 GSM · 0 VPS requis</span>
            </p>
          </div>
          <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold px-3 py-1.5 rounded-xl bg-white/10 text-emerald-300 shrink-0">
            <ShieldCheck className="w-3.5 h-3.5" />
            {readiness?.durableObjectsReady ? 'Durable Object actif' : 'Signalisation Firestore'}
          </span>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 text-[11px]">
          {[
            { label: 'STUN public (P2P)', ok: readiness?.stunReady !== false },
            { label: 'Durable Objects (CF)', ok: Boolean(readiness?.durableObjectsReady) },
            {
              label: `TURN (${readiness?.turnProvider || 'non config.'})`,
              ok: Boolean(readiness?.turnConfigured),
            },
            {
              label: `FCM (${readiness?.fcmMode || 'non config.'})`,
              ok: Boolean(readiness?.fcmConfigured),
            },
            {
              label: micPerm === 'granted' ? 'Micro autorisé' : micPerm === 'denied' ? 'Micro refusé' : 'Micro (à autoriser)',
              ok: micPerm === 'granted',
            },
          ].map((item) => (
            <div key={item.label} className="rounded-xl bg-white/5 border border-white/10 px-3 py-2">
              <div className="flex items-center gap-1.5">
                {item.ok ? (
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                ) : (
                  <AlertCircle className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                )}
                <span className={item.ok ? 'text-emerald-300 font-semibold' : 'text-amber-200 font-medium'}>
                  {item.ok ? 'Prêt' : 'En attente'}
                </span>
              </div>
              <p className="text-white/75 mt-1 leading-tight">{item.label}</p>
            </div>
          ))}
        </div>

        {micPerm === 'denied' && (
          <p className="text-[11px] text-rose-200 bg-rose-500/15 border border-rose-400/30 rounded-xl px-3 py-2 flex items-center gap-2">
            <Mic className="w-4 h-4 text-rose-300 shrink-0" />
            <span>
              Le microphone est bloqué par votre navigateur ou votre téléphone. Réactivez-le dans les paramètres du site pour passer ou recevoir des appels Bookly Call.
            </span>
          </p>
        )}

        {!readiness?.turnConfigured && (
          <p className="text-[11px] text-amber-200/90 bg-amber-500/10 border border-amber-400/20 rounded-xl px-3 py-2 leading-relaxed">
            Mode STUN uniquement : les appels directs entre deux appareils fonctionnent sur les réseaux compatibles. Derrière certains réseaux 4G/5G ou pare-feux stricts, un fournisseur TURN externe sera nécessaire (voir <code className="font-mono">docs/BOOKLY_CALL_ARCHITECTURE.md</code>). Aucun service payant n’a été activé automatiquement.
          </p>
        )}
      </div>

      {notice && (
        <div className="rounded-xl bg-emerald-50 border border-emerald-200 px-4 py-2.5 text-xs font-semibold text-emerald-800">
          {notice}
        </div>
      )}

      {/* Contacts & Quick-Call with Real Presence */}
      <div className="rounded-2xl bg-white border border-[#E8E5F2] p-5 space-y-3">
        <div className="flex items-center justify-between">
          <h4 className="font-display font-bold text-sm text-[#120D1F]">
            Contacts disponibles ({uniqueContacts.length})
          </h4>
          <span className="text-[11px] text-[#5E5475]">Présence temps réel</span>
        </div>

        {uniqueContacts.length === 0 ? (
          <p className="text-xs text-[#5E5475]">
            Aucun contact appelable pour le moment. Dès qu’une réservation ou un salon est actif, vous pourrez l’appeler en un clic par Internet.
          </p>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            {uniqueContacts.map((contact) => {
              const pres = callCtx.presenceMap[contact.uid];
              const online = isPresenceOnline(pres);
              const busy = pres?.status === 'busy';
              const blocked = callCtx.blockedUsers.some((b) => b.blockedUid === contact.uid);

              return (
                <div
                  key={contact.uid}
                  className="flex items-center justify-between gap-3 rounded-xl border border-[#E8E5F2] bg-[#F7F6FB] p-3"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span
                        className={`w-2 h-2 rounded-full shrink-0 ${
                          busy ? 'bg-amber-500' : online ? 'bg-emerald-500' : 'bg-slate-400'
                        }`}
                      />
                      <p className="font-semibold text-xs text-[#120D1F] truncate">{contact.name}</p>
                    </div>
                    <p className="text-[11px] text-[#5E5475] truncate mt-0.5">
                      {blocked
                        ? 'Bloqué'
                        : busy
                          ? 'Occupé'
                          : online
                            ? 'En ligne'
                            : 'Hors ligne'}
                      {contact.subtitle ? ` · ${contact.subtitle}` : ''}
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={blocked || Boolean(callCtx.activeCall)}
                    onClick={() =>
                      callCtx.startCall({
                        calleeId: contact.uid,
                        calleeName: contact.name,
                        salonId: contact.salonId,
                        salonName: contact.salonName,
                        bookingId: contact.bookingId,
                      })
                    }
                    className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-40 text-white px-3 py-2 text-xs font-semibold cursor-pointer shrink-0"
                  >
                    <Phone className="w-3.5 h-3.5" /> Appeler
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Call History */}
      <div className="rounded-2xl bg-white border border-[#E8E5F2] overflow-hidden">
        <div className="px-5 py-3.5 border-b border-[#E8E5F2] flex items-center justify-between">
          <h4 className="font-display font-bold text-sm text-[#120D1F]">
            Historique Bookly Call ({callCtx.callHistory.length})
          </h4>
          <span className="text-[11px] text-[#5E5475]">Direct P2P / TURN · Durée réelle</span>
        </div>
        {callCtx.callHistory.length === 0 ? (
          <p className="p-5 text-xs text-[#5E5475]">Aucun appel passé ou reçu pour le moment.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="bg-[#F7F6FB] text-[#5E5475]">
                <tr>
                  <th className="text-left px-4 py-2.5 font-semibold">Date</th>
                  <th className="text-left px-4 py-2.5 font-semibold">Correspondant</th>
                  <th className="text-left px-4 py-2.5 font-semibold">Statut</th>
                  <th className="text-left px-4 py-2.5 font-semibold">Chemin</th>
                  <th className="text-right px-4 py-2.5 font-semibold">Durée</th>
                  <th className="text-right px-4 py-2.5 font-semibold">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#F1EEF8]">
                {callCtx.callHistory.map((c) => {
                  const isOut = c.callerId === user.uid;
                  const peerUid = isOut ? c.calleeId : c.callerId;
                  const peerName = isOut ? c.calleeName : c.callerName;
                  return (
                    <tr key={c.id} className="hover:bg-[#F5F3FF]/40">
                      <td className="px-4 py-2.5 font-mono tabular-nums whitespace-nowrap">
                        {(c.createdAt || '').slice(0, 16).replace('T', ' ')}
                      </td>
                      <td className="px-4 py-2.5 font-medium text-[#120D1F]">
                        <span className="inline-flex items-center gap-1.5">
                          {c.status === 'missed' ? (
                            <PhoneMissed className="w-3.5 h-3.5 text-rose-600" />
                          ) : isOut ? (
                            <PhoneOutgoing className="w-3.5 h-3.5 text-[#6D28D9]" />
                          ) : (
                            <PhoneIncoming className="w-3.5 h-3.5 text-emerald-600" />
                          )}
                          <span>{peerName}</span>
                        </span>
                      </td>
                      <td className="px-4 py-2.5 font-semibold text-[#5B21B6]">
                        {CALL_STATUS_FR[c.status] || c.status}
                      </td>
                      <td className="px-4 py-2.5 font-mono text-[11px] text-[#5E5475]">
                        {c.icePath === 'direct_p2p'
                          ? 'Direct P2P'
                          : c.icePath === 'turn_relay'
                            ? 'TURN'
                            : '—'}
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono tabular-nums">
                        {formatCallDuration(c.durationSec)}
                      </td>
                      <td className="px-4 py-2.5 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() =>
                              callCtx.startCall({
                                calleeId: peerUid,
                                calleeName: peerName,
                                salonId: c.salonId,
                                salonName: c.salonName,
                              })
                            }
                            className="p-1.5 rounded-lg bg-emerald-50 hover:bg-emerald-100 text-emerald-700 cursor-pointer"
                            title="Rappeler"
                          >
                            <Phone className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={async () => {
                              await blockUserForCalls(user.uid, peerUid, peerName);
                              setNotice(`${peerName} a été bloqué pour Bookly Call.`);
                            }}
                            className="p-1.5 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-600 cursor-pointer"
                            title="Bloquer"
                          >
                            <Ban className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={async () => {
                              await reportCallAbuse({
                                reporterUid: user.uid,
                                reporterName: user.displayName || 'Utilisateur',
                                targetUid: peerUid,
                                targetName: peerName,
                                callId: c.id,
                                reason: 'Signalement depuis historique Bookly Call',
                              });
                              setNotice(`Signalement envoyé concernant ${peerName}.`);
                            }}
                            className="p-1.5 rounded-lg bg-amber-50 hover:bg-amber-100 text-amber-700 cursor-pointer"
                            title="Signaler"
                          >
                            <Flag className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Blocked Users */}
      {callCtx.blockedUsers.length > 0 && (
        <div className="rounded-2xl bg-white border border-[#E8E5F2] p-5 space-y-2.5">
          <h4 className="font-display font-bold text-sm text-[#120D1F]">
            Utilisateurs bloqués ({callCtx.blockedUsers.length})
          </h4>
          <div className="divide-y divide-[#F1EEF8]">
            {callCtx.blockedUsers.map((blk) => (
              <div key={blk.id} className="py-2 flex items-center justify-between text-xs">
                <span className="font-medium text-[#120D1F]">{blk.blockedName || blk.blockedUid}</span>
                <button
                  type="button"
                  onClick={async () => {
                    await unblockUserForCalls(blk.id);
                    setNotice(`${blk.blockedName || 'Contact'} débloqué.`);
                  }}
                  className="inline-flex items-center gap-1 text-rose-600 hover:underline cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" /> Débloquer
                </button>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};
