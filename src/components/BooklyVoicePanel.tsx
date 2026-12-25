import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Headphones,
  Mic,
  MicOff,
  PhoneOff,
  Send,
  ShieldCheck,
  Volume2,
  Wifi,
} from 'lucide-react';
import type { VoiceCallRecord, VoiceIntent } from '../types/bookly';

interface VoiceStatusPayload {
  transport: string;
  gsmFallback: boolean;
  aiConfigured: boolean;
  voipConfigured: boolean;
  turnConfigured: boolean;
  androidFcmConfigured: boolean;
  iosPushKitConfigured: boolean;
  closedAppNativeReady: boolean;
  message?: string;
  estimatedCostsEur?: {
    aiPerMinute?: number;
    voipPerMinute?: number;
    totalPer30sReminder?: number;
  };
}

interface BooklyVoicePanelProps {
  title?: string;
  role: 'client' | 'salon' | 'super_admin';
  language?: 'fr' | 'en' | 'es';
  contextBooking?: {
    salonName?: string;
    serviceName?: string;
    date?: string;
    time?: string;
    ticketCode?: string;
  };
  calls?: VoiceCallRecord[];
  onIntentDetected?: (intent: VoiceIntent, userText: string, aiReply: string) => void;
}

interface SpeechRecognitionInstance {
  lang: string;
  interimResults: boolean;
  maxAlternatives: number;
  onresult: ((ev: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onerror: (() => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

export const BooklyVoicePanel: React.FC<BooklyVoicePanelProps> = ({
  title = 'BOOKLY VOICE — Assistant IA Vocal (100 % Internet)',
  role,
  language = 'fr',
  contextBooking,
  calls = [],
  onIntentDetected,
}) => {
  const [status, setStatus] = useState<VoiceStatusPayload | null>(null);
  const [statusError, setStatusError] = useState<string | null>(null);
  const [prompt, setPrompt] = useState('');
  const [sending, setSending] = useState(false);
  const [listening, setListening] = useState(false);
  const [speakEnabled, setSpeakEnabled] = useState(true);
  const [lastError, setLastError] = useState<string | null>(null);
  const [history, setHistory] = useState<
    Array<{ from: 'user' | 'ai'; text: string; intent?: VoiceIntent }>
  >([]);

  useEffect(() => {
    let active = true;
    fetch('/api/voice/status')
      .then((r) => r.json())
      .then((data) => {
        if (active) setStatus(data);
      })
      .catch(() => {
        if (active) setStatusError('Impossible de vérifier le statut serveur Bookly Voice.');
      });
    return () => {
      active = false;
    };
  }, []);

  const speakText = (text: string) => {
    if (!speakEnabled || typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    try {
      window.speechSynthesis.cancel();
      const utter = new SpeechSynthesisUtterance(text);
      utter.lang = language === 'en' ? 'en-US' : language === 'es' ? 'es-ES' : 'fr-FR';
      utter.rate = 1.02;
      window.speechSynthesis.speak(utter);
    } catch {
      // Ignore TTS failures on restricted devices
    }
  };

  const sendMessage = async (textOverride?: string) => {
    const clean = (textOverride ?? prompt).trim();
    if (!clean) return;
    setSending(true);
    setLastError(null);
    setHistory((prev) => [...prev, { from: 'user', text: clean }]);
    setPrompt('');
    try {
      const res = await fetch('/api/voice/respond', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          utterance: clean,
          language,
          role: role === 'super_admin' ? 'salon' : role,
          context: contextBooking,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        setLastError(data.error || 'Assistant IA momentanément indisponible.');
        return;
      }
      const aiReply = String(data.reply || '');
      const intent: VoiceIntent = data.intent || 'unknown';
      setHistory((prev) => [...prev, { from: 'ai', text: aiReply, intent }]);
      speakText(aiReply);
      onIntentDetected?.(intent, clean, aiReply);
    } catch {
      setLastError('Connexion serveur Bookly Voice interrompue.');
    } finally {
      setSending(false);
    }
  };

  const toggleMic = () => {
    if (typeof window === 'undefined') return;
    const win = window as unknown as {
      SpeechRecognition?: new () => SpeechRecognitionInstance;
      webkitSpeechRecognition?: new () => SpeechRecognitionInstance;
    };
    const SR = win.SpeechRecognition || win.webkitSpeechRecognition;
    if (!SR) {
      setLastError('Reconnaissance vocale non prise en charge sur ce navigateur : utilisez la saisie texte.');
      return;
    }
    if (listening) {
      setListening(false);
      return;
    }
    setLastError(null);
    const rec = new SR();
    rec.lang = language === 'en' ? 'en-US' : language === 'es' ? 'es-ES' : 'fr-FR';
    rec.interimResults = false;
    rec.maxAlternatives = 1;
    rec.onresult = (ev) => {
      const transcript = ev.results?.[0]?.[0]?.transcript || '';
      if (transcript) {
        sendMessage(transcript);
      }
    };
    rec.onerror = () => {
      setListening(false);
      setLastError('Micro refusé ou silence détecté.');
    };
    rec.onend = () => setListening(false);
    setListening(true);
    rec.start();
  };

  const readinessItems = [
    { label: 'Moteur IA (Gemini)', ok: Boolean(status?.aiConfigured) },
    { label: 'VoIP WebRTC (LiveKit)', ok: Boolean(status?.voipConfigured) },
    { label: 'Relais STUN/TURN', ok: Boolean(status?.turnConfigured) },
    { label: 'Push VoIP Android (FCM)', ok: Boolean(status?.androidFcmConfigured) },
    { label: 'PushKit / CallKit iOS', ok: Boolean(status?.iosPushKitConfigured) },
  ];

  const CALL_STATUS_LABEL: Record<string, string> = {
    queued: 'En file',
    ringing: 'Sonnerie VoIP',
    answered: 'Décroché',
    completed: 'Terminé',
    missed: 'Manqué',
    failed: 'Échec',
    offline_device: 'Appareil hors ligne',
    budget_blocked: 'Plafond budget',
    consent_denied: 'Sans consentement',
    voip_not_configured: 'VoIP non configuré',
  };

  return (
    <div className="space-y-4">
      <div className="rounded-2xl bg-[#0B0714] text-white p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-[#7C3AED] flex items-center justify-center shrink-0">
              <Headphones className="w-5 h-5" />
            </div>
            <div>
              <h3 className="font-display font-bold text-base">{title}</h3>
              <p className="text-xs text-white/70 flex items-center gap-1.5 mt-0.5">
                <Wifi className="w-3.5 h-3.5 text-emerald-400" />
                <span>Appels 100 % Internet (WebRTC / LiveKit)</span>
                <span className="text-white/40">·</span>
                <PhoneOff className="w-3.5 h-3.5 text-rose-400" />
                <span>Aucun appel GSM</span>
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setSpeakEnabled((v) => !v)}
            className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-semibold cursor-pointer ${
              speakEnabled ? 'bg-emerald-500/20 text-emerald-300' : 'bg-white/10 text-white/60'
            }`}
          >
            <Volume2 className="w-3.5 h-3.5" />
            <span>{speakEnabled ? 'Voix ON' : 'Voix OFF'}</span>
          </button>
        </div>

        {/* Honest Infrastructure Readiness Matrix */}
        <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
          {readinessItems.map((item) => (
            <div
              key={item.label}
              className="rounded-xl bg-white/5 border border-white/10 px-3 py-2 text-[11px]"
            >
              <div className="flex items-center gap-1.5">
                {item.ok ? (
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                ) : (
                  <AlertCircle className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                )}
                <span className={item.ok ? 'text-emerald-300 font-semibold' : 'text-amber-200 font-medium'}>
                  {item.ok ? 'Prêt' : 'À config.'}
                </span>
              </div>
              <p className="text-white/75 mt-1 leading-tight">{item.label}</p>
            </div>
          ))}
        </div>

        {statusError && (
          <p className="text-xs text-rose-300">{statusError}</p>
        )}
        {status && !status.closedAppNativeReady && (
          <p className="text-[11px] text-amber-200/90 bg-amber-500/10 border border-amber-400/20 rounded-xl px-3 py-2 leading-relaxed">
            <ShieldCheck className="w-3.5 h-3.5 inline mr-1.5 -mt-0.5" />
            Mode honnête : une simple PWA ne peut pas garantir une sonnerie d’appel lorsque le téléphone est verrouillé ou fermé. Les clés LiveKit/TURN et l’empaquetage natif Android (ConnectionService/FCM) / iOS (PushKit/CallKit) sont requis pour les appels entrants app fermée (voir <span className="font-mono">docs/NATIVE_VOIP_SETUP.md</span>).
          </p>
        )}
      </div>

      {/* Live AI Dialogue Test Console (uses real server-side /api/voice/respond) */}
      <div className="rounded-2xl bg-white border border-[#E8E5F2] p-5 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h4 className="font-display font-bold text-sm text-[#120D1F]">
              Test de dialogue IA Bookly Voice
            </h4>
            <p className="text-xs text-[#5E5475]">
              Exécute l’analyse d’intention réelle côté serveur (Gemini). Aucun appel téléphonique GSM émis.
            </p>
          </div>
          {status?.estimatedCostsEur?.totalPer30sReminder !== undefined && (
            <span className="text-[11px] font-mono text-[#6D28D9] bg-[#F5F3FF] px-2.5 py-1 rounded-lg tabular-nums shrink-0">
              ~{status.estimatedCostsEur.totalPer30sReminder.toFixed(4)} € / rappel 30s
            </span>
          )}
        </div>

        <div className="space-y-2 max-h-56 overflow-y-auto rounded-xl bg-[#F7F6FB] border border-[#E8E5F2] p-3">
          {history.length === 0 ? (
            <p className="text-xs text-[#5E5475] text-center py-4">
              Essayez : « Je confirme mon rendez-vous », « Je vais avoir 10 minutes de retard », ou « Je veux parler à un humain ».
            </p>
          ) : (
            history.map((item, idx) => (
              <div
                key={`${item.from}-${idx}`}
                className={`rounded-xl px-3.5 py-2.5 text-xs ${
                  item.from === 'user'
                    ? 'bg-white border border-[#E8E5F2] text-[#120D1F] ml-8'
                    : 'bg-[#F5F3FF] border border-[#C4B5FD] text-[#3B0764] mr-8'
                }`}
              >
                <div className="flex items-center justify-between gap-2 mb-0.5">
                  <span className="font-bold">
                    {item.from === 'user' ? 'Vous' : 'Bookly Voice (IA)'}
                  </span>
                  {item.intent && (
                    <span className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-white/80 text-[#6D28D9]">
                      intent: {item.intent}
                    </span>
                  )}
                </div>
                <p className="leading-relaxed">{item.text}</p>
              </div>
            ))
          )}
        </div>

        {lastError && (
          <div className="rounded-xl bg-rose-50 border border-rose-200 px-3.5 py-2.5 text-xs text-rose-700">
            {lastError}
          </div>
        )}

        <form
          onSubmit={(e) => {
            e.preventDefault();
            sendMessage();
          }}
          className="flex items-center gap-2"
        >
          <button
            type="button"
            onClick={toggleMic}
            className={`p-2.5 rounded-xl transition-colors shrink-0 cursor-pointer ${
              listening
                ? 'bg-rose-600 text-white'
                : 'bg-[#F5F3FF] hover:bg-[#EDE9FE] text-[#5B21B6]'
            }`}
            title={listening ? 'Arrêter la dictée' : 'Parler au micro'}
            aria-label="Microphone"
          >
            {listening ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
          </button>
          <input
            type="text"
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            placeholder="Dites ou écrivez votre réponse (ex : je serai en retard)..."
            className="flex-1 rounded-xl border border-[#D4CDEE] px-3.5 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-[#7C3AED]"
          />
          <button
            type="submit"
            disabled={sending || !prompt.trim()}
            className="inline-flex items-center gap-1.5 rounded-xl bg-[#6D28D9] hover:bg-[#5B21B6] disabled:opacity-50 text-white px-4 py-2.5 text-xs font-semibold cursor-pointer shrink-0"
          >
            <Send className="w-3.5 h-3.5" />
            <span>{sending ? '...' : 'Envoyer'}</span>
          </button>
        </form>
      </div>

      {/* Real Call History Table */}
      <div className="rounded-2xl bg-white border border-[#E8E5F2] overflow-hidden">
        <div className="px-5 py-3.5 border-b border-[#E8E5F2] flex items-center justify-between">
          <h4 className="font-display font-bold text-sm text-[#120D1F]">
            Historique des appels VoIP ({calls.length})
          </h4>
          <span className="text-[11px] text-[#5E5475]">Données réelles Firestore</span>
        </div>
        {calls.length === 0 ? (
          <p className="p-6 text-xs text-[#5E5475]">
            Aucun appel Bookly Voice enregistré pour le moment.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="bg-[#F7F6FB] text-[#5E5475]">
                <tr>
                  <th className="text-left px-4 py-2.5 font-semibold">Date</th>
                  <th className="text-left px-4 py-2.5 font-semibold">Événement</th>
                  <th className="text-left px-4 py-2.5 font-semibold">Statut</th>
                  <th className="text-left px-4 py-2.5 font-semibold">Intention</th>
                  <th className="text-right px-4 py-2.5 font-semibold">Coût est.</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#F1EEF8]">
                {calls.map((c) => (
                  <tr key={c.id} className="hover:bg-[#F5F3FF]/40">
                    <td className="px-4 py-2.5 font-mono tabular-nums whitespace-nowrap">
                      {(c.createdAt || '').slice(0, 16).replace('T', ' ')}
                    </td>
                    <td className="px-4 py-2.5 font-medium text-[#120D1F]">{c.triggerEvent}</td>
                    <td className="px-4 py-2.5">
                      <span className="font-semibold text-[#5B21B6]">
                        {CALL_STATUS_LABEL[c.status] || c.status}
                      </span>
                      {c.errorMessage && (
                        <p className="text-[10px] text-rose-600 max-w-xs truncate">{c.errorMessage}</p>
                      )}
                    </td>
                    <td className="px-4 py-2.5 font-mono text-[#5E5475]">
                      {c.detectedIntent || '—'}
                    </td>
                    <td className="px-4 py-2.5 text-right font-mono tabular-nums">
                      {(c.estimatedCostEur || 0).toFixed(4)} €
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};
