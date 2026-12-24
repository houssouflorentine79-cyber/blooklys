import React, { useState } from 'react';
import {
  Bell,
  Calendar,
  Gift,
  Home,
  QrCode,
  Settings,
  Ticket,
  ArrowLeft,
  Camera,
  Check,
  XCircle,
} from 'lucide-react';
import { doc, updateDoc } from 'firebase/firestore';
import { db, safeUrl } from '../lib/firebase';
import { cancelBookingAndReleaseSlot } from '../lib/booklyService';
import { compressImageFile } from '../lib/imageUtils';
import type {
  Advertisement,
  AppNotification,
  AppView,
  Booking,
  UserProfile,
} from '../types/bookly';
import { BooklyLogo } from '../components/BooklyLogo';
import { AdSlot } from '../components/AdSlot';
import { TicketModal } from '../components/TicketModal';
import { PWAInstallButton } from '../components/PWAInstallButton';

interface ClientDashboardProps {
  user: UserProfile;
  bookings: Booking[];
  notifications: AppNotification[];
  ads: Advertisement[];
  onNavigate: (view: AppView) => void;
  onUserUpdated: (user: UserProfile) => void;
  onBookingsChanged: () => void;
}

type ClientTab = 'overview' | 'bookings' | 'tickets' | 'points' | 'notifications' | 'settings';

export const ClientDashboard: React.FC<ClientDashboardProps> = ({
  user,
  bookings,
  notifications,
  ads,
  onNavigate,
  onUserUpdated,
  onBookingsChanged,
}) => {
  const [tab, setTab] = useState<ClientTab>('overview');
  const [selectedTicket, setSelectedTicket] = useState<Booking | null>(null);
  const [displayName, setDisplayName] = useState(user.displayName);
  const [phone, setPhone] = useState(user.phone || '');
  const [photoURL, setPhotoURL] = useState(user.photoURL || '');
  const [photoError, setPhotoError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [savedMsg, setSavedMsg] = useState('');
  const [notifPerm, setNotifPerm] = useState<NotificationPermission>(
    typeof Notification !== 'undefined' ? Notification.permission : 'default',
  );

  const unreadCount = notifications.filter((n) => !n.read).length;
  const upcoming = bookings.filter((b) => b.status === 'confirmed');

  const navItems: Array<{ id: ClientTab; label: string; icon: React.ReactNode; badge?: number }> = [
    { id: 'overview', label: 'Mon espace', icon: <Home className="w-4 h-4" /> },
    { id: 'bookings', label: 'Mes réservations', icon: <Calendar className="w-4 h-4" /> },
    { id: 'tickets', label: 'Mes tickets', icon: <Ticket className="w-4 h-4" /> },
    { id: 'points', label: 'Mes points', icon: <Gift className="w-4 h-4" /> },
    { id: 'notifications', label: 'Notifications', icon: <Bell className="w-4 h-4" />, badge: unreadCount },
    { id: 'settings', label: 'Paramètres', icon: <Settings className="w-4 h-4" /> },
  ];

  const handleCancel = async (booking: Booking) => {
    await cancelBookingAndReleaseSlot(booking, 'cancelled');
    onBookingsChanged();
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

  const enableBrowserNotifications = async () => {
    if (typeof Notification === 'undefined') return;
    const perm = await Notification.requestPermission();
    setNotifPerm(perm);
  };

  return (
    <div className="min-h-screen bg-[#F5F3FF]/60 flex flex-col lg:flex-row">
      {/* Dark Charcoal Sidebar matching Espace Client mockup */}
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
      <main className="flex-1 p-5 sm:p-8 max-w-5xl w-full mx-auto space-y-6">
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
                {(tab === 'overview' ? upcoming.slice(0, 4) : bookings).map((bk) => (
                  <div
                    key={bk.id}
                    className="rounded-2xl bg-white border border-[#E8E5F2] p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
                  >
                    <div>
                      <p className="font-display font-bold text-base text-[#120D1F]">{bk.salonName}</p>
                      <p className="text-sm text-[#4A4260]">{bk.serviceName} · {bk.staffName}</p>
                      <p className="text-xs text-[#5E5475] font-mono tabular-nums mt-1">
                        {bk.date} à {bk.time} · {bk.ticketCode} · {bk.priceEur.toFixed(2)} €
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      <span
                        className={`text-xs font-semibold px-2.5 py-1 rounded-lg ${
                          bk.status === 'confirmed'
                            ? 'bg-emerald-50 text-emerald-700'
                            : bk.status === 'cancelled'
                              ? 'bg-rose-50 text-rose-700'
                              : bk.status === 'staff_unavailable'
                                ? 'bg-orange-50 text-orange-700'
                                : 'bg-indigo-50 text-indigo-700'
                        }`}
                      >
                        {bk.status === 'confirmed'
                          ? 'Confirmée'
                          : bk.status === 'cancelled'
                            ? 'Annulée'
                            : bk.status === 'staff_unavailable'
                              ? 'Coiffeur empêché'
                              : 'Terminée'}
                      </span>
                      <button
                        type="button"
                        onClick={() => setSelectedTicket(bk)}
                        className="inline-flex items-center gap-1.5 rounded-xl bg-[#F5F3FF] hover:bg-[#EDE9FE] text-[#5B21B6] px-3 py-2 text-xs font-semibold cursor-pointer"
                      >
                        <QrCode className="w-3.5 h-3.5" />
                        <span>Ticket</span>
                      </button>
                      {bk.status === 'confirmed' && (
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
                ))}
              </div>
            )}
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
                <h3 className="font-display font-bold text-sm text-[#120D1F]">Rappels automatiques 30 min avant</h3>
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

            {/* Profile Photo Changer */}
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

        {/* Bottom AdSlot matching Espace Client mockup */}
        <AdSlot ads={ads} page="client_dashboard" placement="footer_banner" dismissible />
      </main>

      <TicketModal booking={selectedTicket} onClose={() => setSelectedTicket(null)} />
    </div>
  );
};
