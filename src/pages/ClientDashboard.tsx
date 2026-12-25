import React, { useEffect, useState } from 'react';
import {
  ArrowLeft,
  Bell,
  Calendar,
  Camera,
  Check,
  Clock,
  Gift,
  Headphones,
  Heart,
  Home,
  Navigation,
  Phone,
  QrCode,
  RefreshCw,
  Settings,
  Ticket,
  UserCheck,
  X,
  XCircle,
} from 'lucide-react';
import {
  collection,
  doc,
  getDocs,
  limit,
  query,
  updateDoc,
  where,
} from 'firebase/firestore';
import { db, safeUrl } from '../lib/firebase';
import {
  BOOKING_STATUS_META,
  cancelBookingAndReleaseSlot,
  canClientModifyBooking,
  rescheduleBookingAtomic,
  updateBookingAntiWaitStatus,
} from '../lib/booklyService';
import { compressImageFile } from '../lib/imageUtils';
import {
  BOOKLY_ASSETS,
  type Advertisement,
  type AppNotification,
  type AppView,
  type Booking,
  type Salon,
  type UserProfile,
  type VoiceCallRecord,
} from '../types/bookly';
import { BooklyLogo } from '../components/BooklyLogo';
import { AdSlot } from '../components/AdSlot';
import { TicketModal } from '../components/TicketModal';
import { BooklyVoicePanel } from '../components/BooklyVoicePanel';
import { BooklyCallPanel, type CallContactOption } from '../components/BooklyCallPanel';
import { useBooklyCall } from '../components/BooklyCallManager';
import { PWAInstallButton } from '../components/PWAInstallButton';

interface ClientDashboardProps {
  user: UserProfile;
  bookings: Booking[];
  salons: Salon[];
  notifications: AppNotification[];
  ads: Advertisement[];
  onNavigate: (view: AppView) => void;
  onUserUpdated: (user: UserProfile) => void;
  onToggleFavorite?: (salonId: string) => void;
  onBookingsChanged: () => void;
}

type ClientTab =
  | 'overview'
  | 'bookings'
  | 'tickets'
  | 'favorites'
  | 'voice'
  | 'points'
  | 'notifications'
  | 'settings';

export const ClientDashboard: React.FC<ClientDashboardProps> = ({
  user,
  bookings,
  salons,
  notifications,
  ads,
  onNavigate,
  onUserUpdated,
  onToggleFavorite,
  onBookingsChanged,
}) => {
  const [tab, setTab] = useState<ClientTab>('overview');
  const callCtx = useBooklyCall();
  const [selectedTicket, setSelectedTicket] = useState<Booking | null>(null);
  const [displayName, setDisplayName] = useState(user.displayName);
  const [phone, setPhone] = useState(user.phone || '');
  const [photoURL, setPhotoURL] = useState(user.photoURL || '');
  const [photoError, setPhotoError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [savedMsg, setSavedMsg] = useState('');
  const [actionMsg, setActionMsg] = useState<string | null>(null);
  const [actionErr, setActionErr] = useState<string | null>(null);
  const [voiceCalls, setVoiceCalls] = useState<VoiceCallRecord[]>([]);
  const [rescheduleTarget, setRescheduleTarget] = useState<Booking | null>(null);
  const [reschDate, setReschDate] = useState('');
  const [reschTime, setReschTime] = useState('');
  const [reschSaving, setReschSaving] = useState(false);

  const [voiceConsent, setVoiceConsent] = useState(Boolean(user.voiceConsent));
  const [voiceReminderEnabled, setVoiceReminderEnabled] = useState(user.voiceReminderEnabled !== false);
  const [pushEnabled, setPushEnabled] = useState(user.pushNotificationsEnabled !== false);
  const [prefLang, setPrefLang] = useState<'fr' | 'en' | 'es'>(user.preferredLanguage || 'fr');
  const [humanEscalation, setHumanEscalation] = useState(Boolean(user.humanEscalationRequested));

  const [notifPerm, setNotifPerm] = useState<NotificationPermission>(
    typeof Notification !== 'undefined' ? Notification.permission : 'default',
  );

  useEffect(() => {
    setVoiceConsent(Boolean(user.voiceConsent));
    setVoiceReminderEnabled(user.voiceReminderEnabled !== false);
    setPushEnabled(user.pushNotificationsEnabled !== false);
    setPrefLang(user.preferredLanguage || 'fr');
    setHumanEscalation(Boolean(user.humanEscalationRequested));
  }, [user]);

  useEffect(() => {
    if (tab !== 'voice') return;
    getDocs(
      query(
        collection(db, 'voiceCalls'),
        where('clientId', '==', user.uid),
        limit(30),
      ),
    )
      .then((snap) => {
        setVoiceCalls(
          snap.docs
            .map((d) => ({ id: d.id, ...(d.data() as Omit<VoiceCallRecord, 'id'>) }))
            .sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || '')),
        );
      })
      .catch(() => {});
  }, [tab, user.uid]);

  const unreadCount = notifications.filter((n) => !n.read).length;
  const upcoming = bookings.filter((b) =>
    ['confirmed', 'on_the_way', 'arrived', 'waiting', 'in_progress'].includes(b.status),
  );
  const favoriteSalons = salons.filter((s) => (user.favoriteSalonIds || []).includes(s.id));

  const navItems: Array<{ id: ClientTab; label: string; icon: React.ReactNode; badge?: number }> = [
    { id: 'overview', label: 'Mon espace', icon: <Home className="w-4 h-4" /> },
    { id: 'bookings', label: 'Mes réservations', icon: <Calendar className="w-4 h-4" /> },
    { id: 'tickets', label: 'Mes tickets', icon: <Ticket className="w-4 h-4" /> },
    { id: 'favorites', label: 'Favoris', icon: <Heart className="w-4 h-4" />, badge: favoriteSalons.length || undefined },
    { id: 'voice', label: 'Bookly Voice', icon: <Headphones className="w-4 h-4" /> },
    { id: 'points', label: 'Mes points', icon: <Gift className="w-4 h-4" /> },
    { id: 'notifications', label: 'Notifications', icon: <Bell className="w-4 h-4" />, badge: unreadCount },
    { id: 'settings', label: 'Paramètres', icon: <Settings className="w-4 h-4" /> },
  ];

  const notifyAction = (msg: string, isError = false) => {
    if (isError) {
      setActionErr(msg);
      setActionMsg(null);
    } else {
      setActionMsg(msg);
      setActionErr(null);
    }
    setTimeout(() => {
      setActionMsg(null);
      setActionErr(null);
    }, 5000);
  };

  const handleCancel = async (booking: Booking) => {
    const salon = salons.find((s) => s.id === booking.salonId);
    const check = canClientModifyBooking(booking, salon);
    if (!check.allowed) {
      notifyAction(check.reason || 'Annulation non autorisée.', true);
      return;
    }
    await cancelBookingAndReleaseSlot(booking, 'cancelled');
    onBookingsChanged();
    notifyAction('Rendez-vous annulé et créneau libéré.');
  };

  const handleClientArrived = async (booking: Booking) => {
    await updateBookingAntiWaitStatus(booking, 'arrived', {
      notifyRecipientUid: booking.salonOwnerId,
      notificationType: 'client_arrived',
      notificationTitle: `Client arrivé : ${booking.clientName}`,
      notificationMessage: `${booking.clientName} (Ticket ${booking.ticketCode}) vient de cliquer sur « Je suis arrivé ».`,
      automationEvent: 'client_arrived',
    });
    if (selectedTicket?.id === booking.id) {
      setSelectedTicket({ ...booking, status: 'arrived', arrivedAt: new Date().toISOString() });
    }
    onBookingsChanged();
    notifyAction(`Arrivée confirmée ! ${booking.salonName} a été prévenu en temps réel.`);
  };

  const handleClientOnTheWay = async (booking: Booking) => {
    await updateBookingAntiWaitStatus(booking, 'on_the_way', {
      notifyRecipientUid: booking.salonOwnerId,
      notificationType: 'system',
      notificationTitle: `Client en route : ${booking.clientName}`,
      notificationMessage: `${booking.clientName} (Ticket ${booking.ticketCode}) est en route pour ${booking.time}.`,
    });
    onBookingsChanged();
    notifyAction('Statut « En route » transmis au salon.');
  };

  const handleClientLate = async (booking: Booking) => {
    await updateBookingAntiWaitStatus(booking, 'on_the_way', {
      clientLateConfirmed: true,
      notifyRecipientUid: booking.salonOwnerId,
      notificationType: 'client_late',
      notificationTitle: `Retard annoncé : ${booking.clientName}`,
      notificationMessage: `${booking.clientName} (Ticket ${booking.ticketCode}) signale être en retard pour ${booking.time}.`,
      automationEvent: 'client_late',
    });
    if (selectedTicket?.id === booking.id) {
      setSelectedTicket({ ...booking, status: 'on_the_way', clientLateConfirmed: true });
    }
    onBookingsChanged();
    notifyAction(`${booking.salonName} a été informé de votre retard.`);
  };

  const handleAcceptProposedSlot = async (booking: Booking) => {
    if (!booking.proposedSlotDate || !booking.proposedSlotTime) return;
    try {
      await rescheduleBookingAtomic(booking, booking.proposedSlotDate, booking.proposedSlotTime, user.uid);
      onBookingsChanged();
      notifyAction(`Nouveau créneau accepté : ${booking.proposedSlotDate} à ${booking.proposedSlotTime}.`);
    } catch (err) {
      notifyAction(err instanceof Error ? err.message : 'Impossible d’accepter ce créneau.', true);
    }
  };

  const handleSubmitReschedule = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!rescheduleTarget || !reschDate || !reschTime) return;
    const salon = salons.find((s) => s.id === rescheduleTarget.salonId);
    const check = canClientModifyBooking(rescheduleTarget, salon);
    if (!check.allowed) {
      notifyAction(check.reason || 'Modification non autorisée.', true);
      setRescheduleTarget(null);
      return;
    }
    setReschSaving(true);
    try {
      await rescheduleBookingAtomic(rescheduleTarget, reschDate, reschTime, user.uid);
      setRescheduleTarget(null);
      onBookingsChanged();
      notifyAction(`Rendez-vous déplacé au ${reschDate} à ${reschTime}.`);
    } catch (err) {
      notifyAction(err instanceof Error ? err.message : 'Impossible de déplacer le rendez-vous.', true);
    } finally {
      setReschSaving(false);
    }
  };

  const handleMarkRead = async (n: AppNotification) => {
    if (n.read) return;
    await updateDoc(doc(db, 'notifications', n.id), { read: true }).catch(() => {});
  };

  const handlePhotoFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setPhotoError(null);
    try {
      const compressed = await compressImageFile(file, 256, 0.72);
      setPhotoURL(compressed);
    } catch (err) {
      setPhotoError(err instanceof Error ? err.message : 'Erreur lors du chargement de la photo.');
    }
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setSavedMsg('');
    setPhotoError(null);
    try {
      const safePhoto = safeUrl(photoURL) || '';
      const updated = {
        displayName: displayName.trim().slice(0, 120) || user.displayName,
        phone: phone.trim().slice(0, 40),
        photoURL: safePhoto,
        updatedAt: new Date().toISOString(),
      };
      await updateDoc(doc(db, 'users', user.uid), updated);
      onUserUpdated({ ...user, ...updated });
      setSavedMsg('Profil et photo enregistrés.');
    } finally {
      setSaving(false);
    }
  };

  const handleSaveVoicePrefs = async () => {
    const patch = {
      voiceConsent,
      voiceReminderEnabled,
      pushNotificationsEnabled: pushEnabled,
      preferredLanguage: prefLang,
      humanEscalationRequested: humanEscalation,
      updatedAt: new Date().toISOString(),
    };
    await updateDoc(doc(db, 'users', user.uid), patch);
    onUserUpdated({ ...user, ...patch });
    notifyAction('Préférences Bookly Voice enregistrées.');
  };

  const enableBrowserNotifications = async () => {
    if (typeof Notification === 'undefined') return;
    const perm = await Notification.requestPermission();
    setNotifPerm(perm);
  };

  return (
    <div className="min-h-screen bg-[#F5F3FF]/60 flex flex-col lg:flex-row">
      {/* Dark Charcoal Sidebar */}
      <aside className="lg:w-64 bg-[#0B0714] text-white flex flex-col justify-between shrink-0">
        <div className="p-5">
          <button type="button" onClick={() => onNavigate({ page: 'home' })} className="cursor-pointer mb-6 block">
            <BooklyLogo variant="light" size="md" />
          </button>

          <nav className="flex lg:flex-col gap-1.5 overflow-x-auto lg:overflow-visible pb-2 lg:pb-0">
            {navItems.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setTab(item.id)}
                className={`flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-xl text-sm font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  tab === item.id
                    ? 'bg-[#7C3AED] text-white shadow-lg shadow-[#7C3AED]/25'
                    : 'text-white/70 hover:text-white hover:bg-white/10'
                }`}
              >
                <span className="flex items-center gap-2.5">
                  {item.icon}
                  <span>{item.label}</span>
                </span>
                {item.badge ? (
                  <span className="font-mono text-[11px] bg-white/20 px-1.5 py-0.5 rounded-md tabular-nums">
                    {item.badge}
                  </span>
                ) : null}
              </button>
            ))}
          </nav>
        </div>

        <div className="hidden lg:block p-5 space-y-3 border-t border-white/10">
          <PWAInstallButton compact tone="dark" />
          <button
            type="button"
            onClick={() => onNavigate({ page: 'discover' })}
            className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-white/10 hover:bg-white/15 py-2.5 px-3 text-xs font-semibold text-white transition-colors cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Découvrir les salons</span>
          </button>
        </div>
      </aside>

      {/* Main Content */}
      <main className="flex-1 p-5 sm:p-8 max-w-5xl w-full mx-auto space-y-6 pb-20">
        {/* Header Profile Row */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-center gap-4">
            {safeUrl(user.photoURL) ? (
              <img
                src={safeUrl(user.photoURL)}
                alt={user.displayName}
                referrerPolicy="no-referrer"
                className="w-16 h-16 rounded-full object-cover border-2 border-white shadow-lg shrink-0"
              />
            ) : (
              <div className="w-16 h-16 rounded-full bg-gradient-to-br from-[#7C3AED] to-[#4C1D95] text-white font-display font-extrabold text-2xl flex items-center justify-center shadow-lg shrink-0">
                {user.displayName.charAt(0).toUpperCase()}
              </div>
            )}
            <div>
              <h1 className="font-display font-extrabold text-2xl text-[#120D1F] tracking-tight">
                {user.displayName}
              </h1>
              <p className="text-xs font-semibold text-[#6D28D9]">Membre fidèle Bookly</p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => onNavigate({ page: 'discover' })}
            className="rounded-xl bg-[#7C3AED] hover:bg-[#6D28D9] text-white px-5 py-2.5 text-sm font-semibold transition-colors whitespace-nowrap self-start sm:self-auto cursor-pointer"
          >
            Réserver un rendez-vous
          </button>
        </div>

        {actionMsg && (
          <div className="rounded-xl bg-emerald-50 border border-emerald-200 px-4 py-3 text-xs font-semibold text-emerald-800">
            {actionMsg}
          </div>
        )}
        {actionErr && (
          <div className="rounded-xl bg-rose-50 border border-rose-200 px-4 py-3 text-xs font-semibold text-rose-700">
            {actionErr}
          </div>
        )}

        {(tab === 'overview' || tab === 'points') && (
          <div className="rounded-2xl bg-white border border-[#E8E5F2] p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4 shadow-sm">
            <div className="flex items-center gap-4">
              <div className="w-12 h-12 rounded-2xl bg-amber-50 text-amber-500 flex items-center justify-center shrink-0">
                <Gift className="w-6 h-6" />
              </div>
              <div>
                <p className="font-display font-extrabold text-2xl text-[#120D1F] tabular-nums">
                  {user.loyaltyPoints} Points
                </p>
                <p className="text-xs text-[#5E5475]">
                  +10 points crédités automatiquement à chaque réservation confirmée.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setTab('points')}
              className="rounded-xl bg-[#7C3AED] hover:bg-[#6D28D9] text-white px-5 py-2.5 text-xs font-semibold transition-colors cursor-pointer"
            >
              Voir mes avantages
            </button>
          </div>
        )}

        {(tab === 'overview' || tab === 'bookings') && (
          <section className="space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="font-display font-bold text-lg text-[#120D1F]">
                {tab === 'overview' ? 'Mes prochaines réservations' : 'Historique de mes réservations'}
              </h2>
              {tab === 'overview' && bookings.length > 0 && (
                <button
                  type="button"
                  onClick={() => setTab('bookings')}
                  className="text-xs font-semibold text-[#6D28D9] hover:underline cursor-pointer"
                >
                  Voir tout →
                </button>
              )}
            </div>

            {(tab === 'overview' ? upcoming : bookings).length === 0 ? (
              <div className="rounded-2xl bg-white border border-[#E8E5F2] p-8 text-center">
                <Calendar className="w-8 h-8 text-[#6D28D9] mx-auto mb-2" />
                <p className="text-sm font-semibold text-[#120D1F]">Aucune réservation pour le moment</p>
                <p className="text-xs text-[#5E5475] mt-1">
                  Trouvez votre salon et obtenez votre premier ticket QR code instantané.
                </p>
              </div>
            ) : (
              <div className="space-y-3">
                {(tab === 'overview' ? upcoming.slice(0, 5) : bookings).map((bk) => {
                  const meta = BOOKING_STATUS_META[bk.status] || BOOKING_STATUS_META.confirmed;
                  const canCheckIn = ['confirmed', 'on_the_way'].includes(bk.status);
                  const canMod = canCheckIn;
                  return (
                    <div
                      key={bk.id}
                      className="rounded-2xl bg-white border border-[#E8E5F2] p-4 sm:p-5 space-y-3"
                    >
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                        <div>
                          <div className="flex flex-wrap items-center gap-2">
                            <p className="font-display font-bold text-base text-[#120D1F]">{bk.salonName}</p>
                            <span className={`text-[11px] font-semibold px-2.5 py-0.5 rounded-lg border ${meta.badgeClass}`}>
                              {meta.label}
                            </span>
                          </div>
                          <p className="text-sm text-[#4A4260]">{bk.serviceName} · {bk.staffName}</p>
                          <p className="text-xs text-[#5E5475] font-mono tabular-nums mt-1">
                            {bk.date} à {bk.time} · {bk.ticketCode} · {bk.priceEur.toFixed(2)} €
                          </p>
                        </div>

                        <div className="flex flex-wrap items-center gap-2 shrink-0">
                          <button
                            type="button"
                            onClick={() => setSelectedTicket(bk)}
                            className="inline-flex items-center gap-1.5 rounded-xl bg-[#F5F3FF] hover:bg-[#EDE9FE] text-[#5B21B6] px-3 py-2 text-xs font-semibold cursor-pointer"
                          >
                            <QrCode className="w-3.5 h-3.5" />
                            <span>Ticket</span>
                          </button>
                          {bk.salonOwnerId && bk.salonOwnerId !== user.uid && callCtx && (
                            <button
                              type="button"
                              disabled={Boolean(callCtx.activeCall)}
                              onClick={() =>
                                callCtx.startCall({
                                  calleeId: bk.salonOwnerId,
                                  calleeName: bk.salonName,
                                  salonId: bk.salonId,
                                  salonName: bk.salonName,
                                  bookingId: bk.id,
                                })
                              }
                              className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-50 hover:bg-emerald-100 disabled:opacity-40 text-emerald-700 px-3 py-2 text-xs font-semibold cursor-pointer"
                              title="Appeler le salon via Internet (WebRTC)"
                            >
                              <Phone className="w-3.5 h-3.5" />
                              <span>Appeler</span>
                            </button>
                          )}
                          {canMod && (
                            <button
                              type="button"
                              onClick={() => {
                                setRescheduleTarget(bk);
                                setReschDate(bk.date);
                                setReschTime(bk.time);
                              }}
                              className="inline-flex items-center gap-1 rounded-xl border border-[#D4CDEE] text-[#4A4260] hover:bg-[#F5F3FF] px-3 py-2 text-xs font-semibold cursor-pointer"
                            >
                              <RefreshCw className="w-3.5 h-3.5" />
                              <span>Reporter</span>
                            </button>
                          )}
                          {canMod && (
                            <button
                              type="button"
                              onClick={() => handleCancel(bk)}
                              className="inline-flex items-center gap-1 rounded-xl border border-rose-200 text-rose-600 hover:bg-rose-50 px-3 py-2 text-xs font-semibold cursor-pointer"
                            >
                              <XCircle className="w-3.5 h-3.5" />
                              <span>Annuler</span>
                            </button>
                          )}
                        </div>
                      </div>

                      {bk.delayMinutes && bk.delayMinutes > 0 ? (
                        <div className="rounded-xl bg-amber-50 border border-amber-200 px-3.5 py-2 text-xs text-amber-900">
                          <strong>Retard du salon : +{bk.delayMinutes} min.</strong> {bk.delayMessage}
                        </div>
                      ) : null}

                      {bk.estimatedWaitMin !== undefined && ['arrived', 'waiting'].includes(bk.status) ? (
                        <div className="rounded-xl bg-[#F5F3FF] border border-[#DDD6FE] px-3.5 py-2 text-xs text-[#5B21B6]">
                          Attente estimée : <strong className="font-mono">{bk.estimatedWaitMin} min</strong>
                        </div>
                      ) : null}

                      {bk.proposedSlotDate && bk.proposedSlotTime ? (
                        <div className="rounded-xl bg-sky-50 border border-sky-200 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs text-sky-900">
                          <span>
                            Nouveau créneau proposé : <strong className="font-mono">{bk.proposedSlotDate} à {bk.proposedSlotTime}</strong>
                          </span>
                          <button
                            type="button"
                            onClick={() => handleAcceptProposedSlot(bk)}
                            className="rounded-lg bg-sky-600 hover:bg-sky-700 text-white px-3 py-1.5 font-semibold cursor-pointer"
                          >
                            Accepter ce créneau
                          </button>
                        </div>
                      ) : null}

                      {canCheckIn && (
                        <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-[#F1EEF8]">
                          <button
                            type="button"
                            onClick={() => handleClientArrived(bk)}
                            className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white px-3.5 py-2 text-xs font-bold cursor-pointer"
                          >
                            <Navigation className="w-3.5 h-3.5" />
                            <span>Je suis arrivé</span>
                          </button>
                          {bk.status === 'confirmed' && (
                            <button
                              type="button"
                              onClick={() => handleClientOnTheWay(bk)}
                              className="inline-flex items-center gap-1.5 rounded-xl bg-sky-50 hover:bg-sky-100 text-sky-700 px-3 py-2 text-xs font-semibold cursor-pointer"
                            >
                              <span>En route</span>
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => handleClientLate(bk)}
                            className="inline-flex items-center gap-1.5 rounded-xl bg-amber-50 hover:bg-amber-100 text-amber-800 px-3 py-2 text-xs font-semibold cursor-pointer"
                          >
                            <Clock className="w-3.5 h-3.5" />
                            <span>Je suis en retard</span>
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        )}

        {tab === 'favorites' && (
          <section className="space-y-4">
            <h2 className="font-display font-bold text-lg text-[#120D1F]">
              Mes salons favoris ({favoriteSalons.length})
            </h2>
            {favoriteSalons.length === 0 ? (
              <div className="rounded-2xl bg-white border border-[#E8E5F2] p-8 text-center">
                <Heart className="w-8 h-8 text-rose-400 mx-auto mb-2" />
                <p className="text-sm font-semibold text-[#120D1F]">Aucun salon en favori</p>
                <p className="text-xs text-[#5E5475] mt-1">
                  Ajoutez vos salons préférés depuis la page Découvrir pour réserver plus vite.
                </p>
                <button
                  type="button"
                  onClick={() => onNavigate({ page: 'discover' })}
                  className="mt-4 rounded-xl bg-[#6D28D9] text-white px-4 py-2 text-xs font-semibold cursor-pointer"
                >
                  Explorer les salons
                </button>
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                {favoriteSalons.map((s) => (
                  <div
                    key={s.id}
                    className="rounded-2xl bg-white border border-[#E8E5F2] overflow-hidden flex items-center gap-4 p-3"
                  >
                    <img
                      src={safeUrl(s.coverUrl) || BOOKLY_ASSETS.salonElegance}
                      alt={s.name}
                      referrerPolicy="no-referrer"
                      className="w-20 h-20 rounded-xl object-cover shrink-0"
                    />
                    <div className="flex-1 min-w-0">
                      <p className="font-display font-bold text-sm text-[#120D1F] truncate">{s.name}</p>
                      <p className="text-xs text-[#5E5475]">{s.city}</p>
                      <div className="flex items-center gap-2 mt-2">
                        <button
                          type="button"
                          onClick={() => onNavigate({ page: 'salon', salonId: s.id })}
                          className="rounded-lg bg-[#6D28D9] text-white px-3 py-1 text-[11px] font-semibold cursor-pointer"
                        >
                          Réserver
                        </button>
                        {onToggleFavorite && (
                          <button
                            type="button"
                            onClick={() => onToggleFavorite(s.id)}
                            className="rounded-lg bg-rose-50 text-rose-600 px-2.5 py-1 text-[11px] font-semibold cursor-pointer"
                          >
                            Retirer
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>
        )}

        {tab === 'voice' && (
          <section className="space-y-5">
            <div className="rounded-2xl bg-white border border-[#E8E5F2] p-6 space-y-4">
              <div>
                <h2 className="font-display font-bold text-lg text-[#120D1F]">
                  Préférences Bookly Voice & Communications
                </h2>
                <p className="text-xs text-[#5E5475] mt-0.5">
                  Vous gardez le contrôle total sur vos autorisations d’appels IA 100 % Internet (VoIP) et notifications.
                </p>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                <label className="flex items-center justify-between gap-3 rounded-xl bg-[#F7F6FB] border border-[#E8E5F2] p-3 cursor-pointer">
                  <span>Autoriser les appels VoIP Bookly Voice</span>
                  <input
                    type="checkbox"
                    checked={voiceConsent}
                    onChange={(e) => setVoiceConsent(e.target.checked)}
                    className="w-4 h-4 accent-[#6D28D9]"
                  />
                </label>
                <label className="flex items-center justify-between gap-3 rounded-xl bg-[#F7F6FB] border border-[#E8E5F2] p-3 cursor-pointer">
                  <span>Rappel vocal 30 min avant le RDV</span>
                  <input
                    type="checkbox"
                    checked={voiceReminderEnabled}
                    onChange={(e) => setVoiceReminderEnabled(e.target.checked)}
                    className="w-4 h-4 accent-[#6D28D9]"
                  />
                </label>
                <label className="flex items-center justify-between gap-3 rounded-xl bg-[#F7F6FB] border border-[#E8E5F2] p-3 cursor-pointer">
                  <span>Notifications push</span>
                  <input
                    type="checkbox"
                    checked={pushEnabled}
                    onChange={(e) => setPushEnabled(e.target.checked)}
                    className="w-4 h-4 accent-[#6D28D9]"
                  />
                </label>
                <label className="flex items-center justify-between gap-3 rounded-xl bg-[#F7F6FB] border border-[#E8E5F2] p-3">
                  <span>Langue préférée</span>
                  <select
                    value={prefLang}
                    onChange={(e) => setPrefLang(e.target.value as 'fr' | 'en' | 'es')}
                    className="rounded-lg border border-[#D4CDEE] bg-white px-2 py-1 text-xs font-semibold"
                  >
                    <option value="fr">Français</option>
                    <option value="en">English</option>
                    <option value="es">Español</option>
                  </select>
                </label>
              </div>
              <div className="flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  onClick={handleSaveVoicePrefs}
                  className="rounded-xl bg-[#6D28D9] hover:bg-[#5B21B6] text-white px-5 py-2.5 text-xs font-semibold cursor-pointer"
                >
                  Enregistrer mes préférences
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    const next = !humanEscalation;
                    setHumanEscalation(next);
                    await updateDoc(doc(db, 'users', user.uid), {
                      humanEscalationRequested: next,
                      updatedAt: new Date().toISOString(),
                    });
                    onUserUpdated({ ...user, humanEscalationRequested: next });
                    notifyAction(next ? 'Demande pour parler à un humain activée.' : 'Demande humaine annulée.');
                  }}
                  className={`inline-flex items-center gap-1.5 rounded-xl border px-4 py-2.5 text-xs font-semibold cursor-pointer ${
                    humanEscalation
                      ? 'bg-amber-50 border-amber-300 text-amber-800'
                      : 'border-[#D4CDEE] text-[#4A4260] hover:bg-[#F5F3FF]'
                  }`}
                >
                  <UserCheck className="w-3.5 h-3.5" />
                  <span>{humanEscalation ? 'Parler à un humain demandé ✓' : 'Parler à un humain'}</span>
                </button>
              </div>
            </div>

            <BooklyCallPanel
              user={user}
              title="BOOKLY CALL — Appeler un salon en audio WebRTC"
              contacts={(() => {
                const map = new Map<string, CallContactOption>();
                for (const bk of bookings) {
                  if (bk.salonOwnerId && bk.salonOwnerId !== user.uid && !map.has(bk.salonOwnerId)) {
                    map.set(bk.salonOwnerId, {
                      uid: bk.salonOwnerId,
                      name: bk.salonName,
                      subtitle: `Réservation : ${bk.serviceName} (${bk.date} à ${bk.time})`,
                      salonId: bk.salonId,
                      salonName: bk.salonName,
                      bookingId: bk.id,
                    });
                  }
                }
                for (const s of salons) {
                  if (s.ownerId && s.ownerId !== user.uid && !map.has(s.ownerId)) {
                    map.set(s.ownerId, {
                      uid: s.ownerId,
                      name: s.name,
                      subtitle: s.city || 'Salon partenaire',
                      salonId: s.id,
                      salonName: s.name,
                    });
                  }
                }
                return Array.from(map.values()).slice(0, 20);
              })()}
            />

            <BooklyVoicePanel
              role="client"
              language={prefLang}
              calls={voiceCalls}
              contextBooking={
                upcoming[0]
                  ? {
                      salonName: upcoming[0].salonName,
                      serviceName: upcoming[0].serviceName,
                      date: upcoming[0].date,
                      time: upcoming[0].time,
                      ticketCode: upcoming[0].ticketCode,
                    }
                  : undefined
              }
            />
          </section>
        )}

        {tab === 'tickets' && (
          <section className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {bookings.length === 0 ? (
              <div className="col-span-2 rounded-2xl bg-white border border-[#E8E5F2] p-8 text-sm text-[#5E5475]">
                Aucun ticket généré pour le moment.
              </div>
            ) : (
              bookings.map((bk) => (
                <button
                  key={bk.id}
                  type="button"
                  onClick={() => setSelectedTicket(bk)}
                  className="text-left rounded-2xl bg-white border border-[#E8E5F2] hover:border-[#7C3AED] p-5 transition-colors cursor-pointer"
                >
                  <div className="flex items-center justify-between">
                    <span className="font-mono font-bold text-sm text-[#6D28D9] tabular-nums">{bk.ticketCode}</span>
                    <QrCode className="w-5 h-5 text-[#120D1F]" />
                  </div>
                  <p className="font-display font-bold text-base text-[#120D1F] mt-2">{bk.salonName}</p>
                  <p className="text-xs text-[#5E5475]">{bk.serviceName} · {bk.date} à {bk.time}</p>
                </button>
              ))
            )}
          </section>
        )}

        {tab === 'notifications' && (
          <section className="space-y-4">
            <div className="rounded-2xl bg-white border border-[#E8E5F2] p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h3 className="font-display font-bold text-sm text-[#120D1F]">Rappels automatiques avant rendez-vous</h3>
                <p className="text-xs text-[#5E5475]">
                  Statut navigateur : {notifPerm === 'granted' ? 'Autorisé' : notifPerm === 'denied' ? 'Bloqué' : 'Non activé'}
                </p>
              </div>
              {notifPerm !== 'granted' && (
                <button
                  type="button"
                  onClick={enableBrowserNotifications}
                  className="rounded-xl bg-[#6D28D9] text-white px-4 py-2 text-xs font-semibold hover:bg-[#5B21B6] cursor-pointer"
                >
                  Activer les notifications
                </button>
              )}
            </div>

            {notifications.length === 0 ? (
              <div className="rounded-2xl bg-white border border-[#E8E5F2] p-8 text-sm text-[#5E5475]">
                Aucune notification pour le moment.
              </div>
            ) : (
              <div className="space-y-2.5">
                {notifications.map((n) => (
                  <div
                    key={n.id}
                    onClick={() => handleMarkRead(n)}
                    className={`rounded-2xl border p-4 cursor-pointer transition-colors ${
                      n.read ? 'bg-white border-[#E8E5F2]' : 'bg-[#F5F3FF] border-[#C4B5FD]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <p className="font-semibold text-sm text-[#120D1F]">{n.title}</p>
                      {!n.read && <span className="text-[11px] font-semibold text-[#6D28D9]">Nouveau</span>}
                    </div>
                    <p className="text-xs text-[#4A4260] mt-1">{n.message}</p>
                  </div>
                ))}
              </div>
            )}
          </section>
        )}

        {tab === 'settings' && (
          <form onSubmit={handleSaveProfile} className="rounded-2xl bg-white border border-[#E8E5F2] p-6 space-y-4 max-w-lg">
            <h2 className="font-display font-bold text-lg text-[#120D1F]">Paramètres du compte</h2>

            <div className="flex items-center gap-4 pt-1">
              {safeUrl(photoURL) ? (
                <img
                  src={safeUrl(photoURL)}
                  alt="Aperçu profil"
                  referrerPolicy="no-referrer"
                  className="w-16 h-16 rounded-full object-cover border border-[#E8E5F2] shrink-0"
                />
              ) : (
                <div className="w-16 h-16 rounded-full bg-[#F5F3FF] text-[#6D28D9] font-display font-extrabold text-xl flex items-center justify-center shrink-0">
                  {displayName.charAt(0).toUpperCase()}
                </div>
              )}
              <div className="space-y-1.5">
                <label className="inline-flex items-center gap-2 rounded-xl bg-[#F5F3FF] hover:bg-[#EDE9FE] text-[#5B21B6] px-4 py-2 text-xs font-semibold cursor-pointer transition-colors">
                  <Camera className="w-4 h-4" />
                  <span>Changer ma photo</span>
                  <input type="file" accept="image/jpeg,image/png,image/webp" onChange={handlePhotoFile} className="hidden" />
                </label>
                <p className="text-[11px] text-[#6B6182]">JPG, PNG ou WebP (compressé automatiquement).</p>
              </div>
            </div>
            {photoError && <p className="text-xs text-rose-600">{photoError}</p>}

            <div>
              <label className="block text-xs font-semibold text-[#120D1F] mb-1.5">Nom complet</label>
              <input
                type="text"
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                className="w-full rounded-xl border border-[#D4CDEE] px-4 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-[#7C3AED]"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#120D1F] mb-1.5">Téléphone</label>
              <input
                type="tel"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                className="w-full rounded-xl border border-[#D4CDEE] px-4 py-2.5 text-sm font-mono focus:outline-none focus:ring-2 focus:ring-[#7C3AED]"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#120D1F] mb-1.5">Email</label>
              <input
                type="email"
                disabled
                value={user.email}
                className="w-full rounded-xl border border-[#E8E5F2] bg-[#F7F6FB] px-4 py-2.5 text-sm text-[#5E5475]"
              />
            </div>
            {savedMsg && (
              <p className="text-xs font-semibold text-emerald-700 inline-flex items-center gap-1">
                <Check className="w-4 h-4" /> {savedMsg}
              </p>
            )}
            <button
              type="submit"
              disabled={saving}
              className="rounded-xl bg-[#6D28D9] hover:bg-[#5B21B6] text-white px-5 py-2.5 text-sm font-semibold transition-colors cursor-pointer"
            >
              {saving ? 'Enregistrement...' : 'Enregistrer'}
            </button>
          </form>
        )}

        <AdSlot ads={ads} page="client_dashboard" placement="footer_banner" dismissible />
      </main>

      {rescheduleTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#0B0714]/75 backdrop-blur-sm p-4">
          <form
            onSubmit={handleSubmitReschedule}
            className="w-full max-w-md rounded-3xl bg-white p-6 shadow-2xl border border-[#E8E5F2] space-y-4"
          >
            <div className="flex items-center justify-between">
              <h3 className="font-display font-bold text-lg text-[#120D1F]">Déplacer le rendez-vous</h3>
              <button
                type="button"
                onClick={() => setRescheduleTarget(null)}
                className="p-1.5 rounded-lg hover:bg-[#F5F3FF] cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <p className="text-xs text-[#5E5475]">
              {rescheduleTarget.salonName} · {rescheduleTarget.serviceName} ({rescheduleTarget.ticketCode})
            </p>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold mb-1">Nouvelle date</label>
                <input
                  type="date"
                  required
                  min={new Date().toISOString().slice(0, 10)}
                  value={reschDate}
                  onChange={(e) => setReschDate(e.target.value)}
                  className="w-full rounded-xl border border-[#D4CDEE] px-3 py-2 text-sm font-mono"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold mb-1">Nouvelle heure</label>
                <input
                  type="time"
                  required
                  value={reschTime}
                  onChange={(e) => setReschTime(e.target.value)}
                  className="w-full rounded-xl border border-[#D4CDEE] px-3 py-2 text-sm font-mono"
                />
              </div>
            </div>
            <button
              type="submit"
              disabled={reschSaving}
              className="w-full rounded-xl bg-[#6D28D9] hover:bg-[#5B21B6] text-white font-semibold py-2.5 text-sm cursor-pointer"
            >
              {reschSaving ? 'Vérification...' : 'Confirmer le nouveau créneau'}
            </button>
          </form>
        </div>
      )}

      <TicketModal
        booking={selectedTicket}
        onClose={() => setSelectedTicket(null)}
        onClientArrived={handleClientArrived}
        onClientLate={handleClientLate}
      />
    </div>
  );
};
