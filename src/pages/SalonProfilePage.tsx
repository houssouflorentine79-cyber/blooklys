import React, { useEffect, useRef, useState } from 'react';
import {
  collection,
  getDocs,
  addDoc,
  updateDoc,
  doc,
  query,
  limit,
} from 'firebase/firestore';
import { QRCodeCanvas } from 'qrcode.react';
import {
  ArrowLeft,
  BadgeCheck,
  Calendar,
  Clock,
  Link as LinkIcon,
  MapPin,
  MessageCircle,
  Phone,
  QrCode,
  Star,
  X,
  Check,
  Flag,
  Heart,
  Video,
} from 'lucide-react';
import { db, safeUrl } from '../lib/firebase';
import {
  createAtomicBooking,
  DEFAULT_HOURS,
  generateSmartTimeSlots,
  getOccupiedSlots,
  submitSalonReport,
  updateBookingAntiWaitStatus,
} from '../lib/booklyService';
import {
  BOOKLY_ASSETS,
  type Advertisement,
  type AppView,
  type Booking,
  type ReviewItem,
  type Salon,
  type SalonPost,
  type ServiceItem,
  type StaffMember,
  type UserProfile,
} from '../types/bookly';
import { AdSlot } from '../components/AdSlot';
import { TicketModal } from '../components/TicketModal';
import { useOnlineStatus } from '../hooks/usePWAInstall';
import { useBooklyCall } from '../components/BooklyCallManager';
import { isPresenceOnline } from '../lib/booklyCallService';

interface SalonProfilePageProps {
  salon: Salon;
  ads: Advertisement[];
  user: UserProfile | null;
  onNavigate: (view: AppView) => void;
  onRequireSignIn: () => void;
  onToggleFavorite?: (salonId: string) => void;
  onBookingCreated: (booking: Booking) => void;
}

type ProfileTab = 'about' | 'services' | 'team' | 'gallery' | 'reviews' | 'posts';

export const SalonProfilePage: React.FC<SalonProfilePageProps> = ({
  salon,
  ads,
  user,
  onNavigate,
  onRequireSignIn,
  onToggleFavorite,
  onBookingCreated,
}) => {
  const isOnline = useOnlineStatus();
  const callCtx = useBooklyCall();
  const ownerPresence = callCtx?.presenceMap[salon.ownerId];
  const ownerOnline = isPresenceOnline(ownerPresence);
  const ownerBusy = ownerPresence?.status === 'busy';
  const isOwnSalon = Boolean(user && user.uid === salon.ownerId);
  const [tab, setTab] = useState<ProfileTab>('about');
  const [services, setServices] = useState<ServiceItem[]>([]);
  const [staff, setStaff] = useState<StaffMember[]>([]);
  const [posts, setPosts] = useState<SalonPost[]>([]);
  const [reviews, setReviews] = useState<ReviewItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [copied, setCopied] = useState(false);
  const [showQrModal, setShowQrModal] = useState(false);
  const [showReportModal, setShowReportModal] = useState(false);
  const [reportReason, setReportReason] = useState('Informations inexactes');
  const [reportDetails, setReportDetails] = useState('');
  const [reportSent, setReportSent] = useState(false);
  const qrRef = useRef<HTMLDivElement>(null);

  // Zero-distraction Booking Modal state (NO ads shown inside!)
  const [bookingOpen, setBookingOpen] = useState(false);
  const [selectedService, setSelectedService] = useState<ServiceItem | null>(null);
  const [selectedStaff, setSelectedStaff] = useState<StaffMember | null>(null);
  const [selectedDate, setSelectedDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [selectedTime, setSelectedTime] = useState('');
  const [occupiedSlots, setOccupiedSlots] = useState<string[]>([]);
  const [bookingNotes, setBookingNotes] = useState('');
  const [bookingPhone, setBookingPhone] = useState(user?.phone || '');
  const [submitting, setSubmitting] = useState(false);
  const [bookingError, setBookingError] = useState<string | null>(null);
  const [confirmedTicket, setConfirmedTicket] = useState<Booking | null>(null);

  // Review form state
  const [reviewRating, setReviewRating] = useState(5);
  const [reviewComment, setReviewComment] = useState('');
  const [reviewSending, setReviewSending] = useState(false);

  const shareUrl = `${window.location.origin}/?salon=${encodeURIComponent(salon.id)}`;
  const isFavorite = Boolean(user?.favoriteSalonIds?.includes(salon.id));

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    Promise.all([
      getDocs(query(collection(db, 'salons', salon.id, 'services'), limit(50))),
      getDocs(query(collection(db, 'salons', salon.id, 'staff'), limit(30))),
      getDocs(query(collection(db, 'salons', salon.id, 'posts'), limit(30))),
      getDocs(query(collection(db, 'salons', salon.id, 'reviews'), limit(50))),
    ])
      .then(([srvSnap, stfSnap, pstSnap, revSnap]) => {
        if (cancelled) return;
        const srvs = srvSnap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<ServiceItem, 'id'>) })).filter((s) => s.active !== false);
        const stfs = stfSnap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<StaffMember, 'id'>) }));
        const psts = pstSnap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<SalonPost, 'id'>) }));
        const revs = revSnap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<ReviewItem, 'id'>) }));
        setServices(srvs);
        setStaff(stfs);
        setPosts(psts);
        setReviews(revs);
        if (srvs.length > 0) setSelectedService((prev) => prev || srvs[0]);
        if (stfs.length > 0) setSelectedStaff((prev) => prev || stfs[0]);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [salon.id]);

  // Fetch occupied slots live whenever staff or date changes inside booking modal
  useEffect(() => {
    if (!bookingOpen || !selectedStaff || !selectedDate) return;
    getOccupiedSlots(salon.id, selectedStaff.id, selectedDate).then(setOccupiedSlots);
  }, [bookingOpen, salon.id, selectedStaff, selectedDate]);

  const handleCopyLink = async () => {
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // ignore
    }
  };

  const handleShareWhatsApp = () => {
    const text = `Réservez chez ${salon.name} sur Bookly : ${shareUrl}`;
    window.open(`https://wa.me/?text=${encodeURIComponent(text)}`, '_blank', 'noopener,noreferrer');
  };

  const downloadSalonQR = () => {
    const canvas = qrRef.current?.querySelector('canvas');
    if (!canvas) return;
    const a = document.createElement('a');
    a.href = canvas.toDataURL('image/png');
    a.download = `Bookly-${salon.slug}-QR.png`;
    a.click();
  };

  const openBooking = (srv?: ServiceItem) => {
    if (!user) {
      onRequireSignIn();
      return;
    }
    if (srv) setSelectedService(srv);
    setBookingError(null);
    setSelectedTime('');
    setBookingOpen(true);
  };

  const handleConfirmBooking = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isOnline) {
      setBookingError('Connexion Internet requise pour vérifier la disponibilité et confirmer la réservation.');
      return;
    }
    if (!user) {
      onRequireSignIn();
      return;
    }
    if (!selectedService || !selectedStaff || !selectedDate || !selectedTime) {
      setBookingError('Veuillez choisir un service, un coiffeur, une date et une heure.');
      return;
    }
    if ((selectedStaff.unavailableDates || []).includes(selectedDate)) {
      setBookingError(`${selectedStaff.name} a signalé un empêchement à cette date.`);
      return;
    }
    setSubmitting(true);
    setBookingError(null);
    try {
      const booking = await createAtomicBooking({
        salon,
        service: selectedService,
        staff: selectedStaff,
        clientId: user.uid,
        clientName: user.displayName,
        clientEmail: user.email,
        clientPhone: bookingPhone,
        date: selectedDate,
        time: selectedTime,
        notes: bookingNotes,
      });
      setBookingOpen(false);
      setConfirmedTicket(booking);
      onBookingCreated(booking);
    } catch (err) {
      setBookingError(err instanceof Error ? err.message : 'Impossible de finaliser la réservation.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleSubmitReview = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) {
      onRequireSignIn();
      return;
    }
    if (reviewComment.trim().length < 2) return;
    setReviewSending(true);
    try {
      const payload = {
        authorId: user.uid,
        authorName: user.displayName,
        rating: reviewRating,
        comment: reviewComment.trim().slice(0, 600),
        createdAt: new Date().toISOString(),
      };
      const ref = await addDoc(collection(db, 'salons', salon.id, 'reviews'), payload);
      const nextReviews = [{ id: ref.id, ...payload }, ...reviews];
      setReviews(nextReviews);
      setReviewComment('');
      const avg = nextReviews.reduce((acc, r) => acc + r.rating, 0) / nextReviews.length;
      await updateDoc(doc(db, 'salons', salon.id), {
        rating: Number(avg.toFixed(1)),
        reviewCount: nextReviews.length,
        updatedAt: new Date().toISOString(),
      }).catch(() => {});
    } finally {
      setReviewSending(false);
    }
  };

  const cover = safeUrl(salon.coverUrl) || BOOKLY_ASSETS.salonElegance;
  const hours = salon.hours && salon.hours.length > 0 ? salon.hours : DEFAULT_HOURS;
  const eligibleStaff =
    selectedService?.staffIds && selectedService.staffIds.length > 0
      ? staff.filter((st) => selectedService.staffIds?.includes(st.id))
      : staff;
  const smartSlots = generateSmartTimeSlots({
    salon,
    staff: selectedStaff,
    service: selectedService,
    date: selectedDate,
    occupiedTimes: occupiedSlots,
    stepMin: 30,
  });
  const timeSlots = smartSlots.slots;
  const unavailableMessage = smartSlots.unavailableReason;

  const handleSubmitReport = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) {
      onRequireSignIn();
      return;
    }
    await submitSalonReport({
      reporterUid: user.uid,
      reporterName: user.displayName,
      salonId: salon.id,
      salonName: salon.name,
      reason: reportReason,
      details: reportDetails,
    });
    setReportSent(true);
    setReportDetails('');
  };

  const handleTicketArrived = async (bk: Booking) => {
    await updateBookingAntiWaitStatus(bk, 'arrived', {
      notifyRecipientUid: bk.salonOwnerId,
      notificationType: 'client_arrived',
      notificationTitle: `Client arrivé : ${bk.clientName}`,
      notificationMessage: `${bk.clientName} (Ticket ${bk.ticketCode}) signale son arrivée au salon.`,
      automationEvent: 'client_arrived',
    });
    setConfirmedTicket({ ...bk, status: 'arrived', arrivedAt: new Date().toISOString() });
  };

  const handleTicketLate = async (bk: Booking) => {
    await updateBookingAntiWaitStatus(bk, 'on_the_way', {
      clientLateConfirmed: true,
      notifyRecipientUid: bk.salonOwnerId,
      notificationType: 'client_late',
      notificationTitle: `Retard annoncé : ${bk.clientName}`,
      notificationMessage: `${bk.clientName} (Ticket ${bk.ticketCode}) signale être en retard pour ${bk.time}.`,
      automationEvent: 'client_late',
    });
    setConfirmedTicket({ ...bk, status: 'on_the_way', clientLateConfirmed: true });
  };

  const tabs: Array<{ id: ProfileTab; label: string }> = [
    { id: 'about', label: 'À propos' },
    { id: 'services', label: `Services (${services.length})` },
    { id: 'team', label: `Équipe (${staff.length})` },
    { id: 'gallery', label: 'Galerie' },
    { id: 'reviews', label: `Avis (${reviews.length})` },
    { id: 'posts', label: 'Publications' },
  ];

  return (
    <div className="min-h-screen bg-[#F7F6FB]">
      {/* Top Hero Cover Banner (exact match to Profil d'un Salon mockup) */}
      <div className="relative h-56 sm:h-72 bg-[#0B0714] overflow-hidden">
        <img
          src={cover}
          alt={salon.name}
          referrerPolicy="no-referrer"
          className="w-full h-full object-cover"
        />
        <div className="absolute inset-0 bg-gradient-to-t from-[#0B0714]/80 via-[#0B0714]/20 to-transparent" />
        <button
          type="button"
          onClick={() => onNavigate({ page: 'discover' })}
          className="absolute top-4 left-4 inline-flex items-center gap-2 rounded-xl bg-black/50 hover:bg-black/70 backdrop-blur-md text-white px-3.5 py-2 text-xs font-semibold transition-colors cursor-pointer"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>Retour</span>
        </button>
      </div>

      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 -mt-14 relative z-10 pb-16">
        {/* Salon Identity Card */}
        <div className="rounded-3xl bg-white border border-[#E8E5F2] p-6 sm:p-8 shadow-sm">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-6">
            <div className="flex flex-col sm:flex-row sm:items-center gap-5">
              {/* Circular emblem logo */}
              <div className="w-24 h-24 rounded-full bg-[#0B0714] border-4 border-white shadow-lg flex items-center justify-center overflow-hidden shrink-0">
                {safeUrl(salon.logoUrl) ? (
                  <img src={safeUrl(salon.logoUrl)} alt={salon.name} referrerPolicy="no-referrer" className="w-full h-full object-cover" />
                ) : (
                  <span className="font-display font-extrabold text-4xl text-amber-300">
                    {salon.name.charAt(0).toUpperCase()}
                  </span>
                )}
              </div>

              <div>
                <div className="flex items-center gap-2 text-xs font-semibold text-emerald-700 mb-1">
                  <span>{salon.status === 'suspended' ? 'Indisponible' : 'Ouvert'}</span>
                  <span aria-hidden="true">·</span>
                  <span className="text-[#5E5475] font-medium">{salon.city}</span>
                </div>
                <div className="flex items-center gap-2">
                  <h1 className="font-display font-extrabold text-2xl sm:text-3xl text-[#120D1F] tracking-tight">
                    {salon.name}
                  </h1>
                  {salon.verified && <BadgeCheck className="w-6 h-6 text-[#7C3AED] shrink-0" />}
                </div>
                <div className="flex flex-wrap items-center gap-3 mt-1.5 text-sm">
                  <span className="inline-flex items-center gap-1 font-semibold text-[#120D1F] tabular-nums">
                    <Star className="w-4 h-4 fill-amber-400 text-amber-400" />
                    {(salon.rating ?? 0).toFixed(1)}
                    <span className="text-[#5E5475] font-normal">({salon.reviewCount ?? reviews.length} avis)</span>
                  </span>
                  <span aria-hidden="true" className="text-[#C4B5FD]">|</span>
                  <span className="text-xs text-[#5E5475]">
                    {(salon.categories || ['Coiffure']).join(' · ')}
                  </span>
                </div>
              </div>
            </div>

            {/* Right CTA & Share Bar */}
            <div className="flex flex-col sm:items-end gap-3 shrink-0">
              <div className="flex flex-wrap sm:justify-end items-center gap-2">
                <button
                  type="button"
                  disabled={salon.status === 'suspended'}
                  onClick={() => openBooking()}
                  className="inline-flex items-center justify-center gap-2 rounded-2xl bg-[#7C3AED] hover:bg-[#6D28D9] disabled:bg-slate-400 text-white font-semibold px-6 py-3.5 text-sm transition-colors shadow-lg shadow-[#7C3AED]/20 cursor-pointer whitespace-nowrap"
                >
                  <Calendar className="w-4 h-4" />
                  <span>Réserver un rendez-vous</span>
                </button>
                {!isOwnSalon && salon.ownerId && (
                  <button
                    type="button"
                    disabled={Boolean(callCtx?.activeCall) || salon.status === 'suspended'}
                    onClick={() => {
                      if (!user) {
                        onRequireSignIn();
                        return;
                      }
                      callCtx?.startCall({
                        calleeId: salon.ownerId,
                        calleeName: salon.name,
                        salonId: salon.id,
                        salonName: salon.name,
                      });
                    }}
                    title={
                      ownerBusy
                        ? 'Salon actuellement en ligne'
                        : ownerOnline
                          ? 'Salon en ligne — appel WebRTC gratuit par Internet'
                          : 'Appel Internet Bookly Call (0 GSM)'
                    }
                    className="inline-flex items-center justify-center gap-2 rounded-2xl bg-emerald-600 hover:bg-emerald-700 disabled:bg-slate-400 text-white font-semibold px-4 py-3.5 text-sm transition-colors shadow-lg shadow-emerald-600/20 cursor-pointer whitespace-nowrap"
                  >
                    <span
                      className={`w-2 h-2 rounded-full ${
                        ownerBusy ? 'bg-amber-300' : ownerOnline ? 'bg-white animate-pulse' : 'bg-white/50'
                      }`}
                    />
                    <Phone className="w-4 h-4" />
                    <span>Appeler</span>
                  </button>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {onToggleFavorite && (
                  <button
                    type="button"
                    onClick={() => (user ? onToggleFavorite(salon.id) : onRequireSignIn())}
                    className={`p-2.5 rounded-xl transition-colors cursor-pointer ${
                      isFavorite
                        ? 'bg-rose-50 text-rose-600'
                        : 'bg-[#F5F3FF] text-[#5B21B6] hover:bg-[#EDE9FE]'
                    }`}
                    title={isFavorite ? 'Retirer des favoris' : 'Ajouter aux favoris'}
                  >
                    <Heart className={`w-4 h-4 ${isFavorite ? 'fill-rose-500' : ''}`} />
                  </button>
                )}
                <button
                  type="button"
                  onClick={handleShareWhatsApp}
                  className="p-2.5 rounded-xl bg-emerald-50 hover:bg-emerald-100 text-emerald-700 transition-colors cursor-pointer"
                  title="Partager sur WhatsApp"
                >
                  <MessageCircle className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={handleCopyLink}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-[#F5F3FF] hover:bg-[#EDE9FE] text-[#5B21B6] text-xs font-semibold transition-colors cursor-pointer"
                >
                  {copied ? <Check className="w-3.5 h-3.5" /> : <LinkIcon className="w-3.5 h-3.5" />}
                  <span>{copied ? 'Lien copié' : 'Copier le lien'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setShowQrModal(true)}
                  className="p-2.5 rounded-xl bg-[#120D1F] hover:bg-[#2A2044] text-white transition-colors cursor-pointer"
                  title="Afficher le QR Code du salon"
                >
                  <QrCode className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    if (!user) {
                      onRequireSignIn();
                      return;
                    }
                    setReportSent(false);
                    setShowReportModal(true);
                  }}
                  className="p-2.5 rounded-xl bg-slate-100 hover:bg-rose-50 text-slate-600 hover:text-rose-600 transition-colors cursor-pointer"
                  title="Signaler ce salon"
                >
                  <Flag className="w-4 h-4" />
                </button>
              </div>
            </div>
          </div>

          {/* Tabs */}
          <div className="mt-8 border-t border-[#E8E5F2] pt-4 flex items-center gap-2 overflow-x-auto">
            {tabs.map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setTab(t.id)}
                className={`px-4 py-2 rounded-xl text-sm font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  tab === t.id
                    ? 'bg-[#6D28D9] text-white'
                    : 'text-[#4A4260] hover:bg-[#F5F3FF] hover:text-[#120D1F]'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>
        </div>

        {/* Main Split Content + Sidebar Ad */}
        <div className="mt-6 grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <div className="lg:col-span-8 space-y-6">
            {loading ? (
              <div className="rounded-2xl bg-white border border-[#E8E5F2] p-8 text-sm text-[#5E5475]">
                Chargement des informations du salon...
              </div>
            ) : (
              <>
                {tab === 'about' && (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                    <div className="rounded-2xl bg-white border border-[#E8E5F2] p-6 space-y-4">
                      <h2 className="font-display font-bold text-lg text-[#120D1F]">Coordonnées</h2>
                      <p className="text-sm text-[#4A4260] leading-relaxed">
                        {salon.description || salon.tagline || 'Salon professionnel inscrit sur Bookly.'}
                      </p>
                      <div className="space-y-2.5 text-sm pt-2 border-t border-[#F1EEF8]">
                        <p className="flex items-start gap-2.5 text-[#120D1F]">
                          <MapPin className="w-4 h-4 text-[#6D28D9] mt-0.5 shrink-0" />
                          <span>{salon.address ? `${salon.address}, ` : ''}{salon.city}</span>
                        </p>
                        {salon.phone && (
                          <p className="flex items-center gap-2.5 text-[#120D1F] font-mono tabular-nums">
                            <Phone className="w-4 h-4 text-[#6D28D9] shrink-0" />
                            <span>{salon.phone}</span>
                          </p>
                        )}
                      </div>
                    </div>

                    <div className="rounded-2xl bg-white border border-[#E8E5F2] p-6">
                      <h2 className="font-display font-bold text-lg text-[#120D1F] mb-4">
                        Horaires d’ouverture
                      </h2>
                      <ul className="space-y-2 text-sm">
                        {hours.map((h) => (
                          <li key={h.day} className="flex items-center justify-between py-1 border-b border-[#F5F3FF] last:border-0">
                            <span className="font-medium text-[#120D1F]">{h.day}</span>
                            <span className="font-mono text-xs text-[#5E5475] tabular-nums">
                              {h.closed ? 'Fermé' : `${h.open} – ${h.close}`}
                            </span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  </div>
                )}

                {tab === 'services' && (
                  <div className="rounded-2xl bg-white border border-[#E8E5F2] divide-y divide-[#F1EEF8]">
                    {services.length === 0 ? (
                      <p className="p-8 text-sm text-[#5E5475]">Aucun service renseigné pour le moment.</p>
                    ) : (
                      services.map((srv) => (
                        <div key={srv.id} className="p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                          <div>
                            <p className="text-xs font-medium text-[#6D28D9]">{srv.category}</p>
                            <h3 className="font-display font-bold text-base text-[#120D1F] mt-0.5">{srv.name}</h3>
                            {srv.description && (
                              <p className="text-sm text-[#5E5475] mt-1">{srv.description}</p>
                            )}
                            <p className="text-xs text-[#6B6182] mt-1.5 inline-flex items-center gap-1 tabular-nums">
                              <Clock className="w-3.5 h-3.5" /> {srv.durationMin} min
                            </p>
                          </div>
                          <div className="flex items-center gap-4 shrink-0">
                            <span className="font-mono font-bold text-lg text-[#120D1F] tabular-nums">
                              {srv.priceEur} €
                            </span>
                            <button
                              type="button"
                              onClick={() => openBooking(srv)}
                              className="rounded-xl bg-[#6D28D9] hover:bg-[#5B21B6] text-white px-4 py-2 text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer"
                            >
                              Réserver
                            </button>
                          </div>
                        </div>
                      ))
                    )}
                  </div>
                )}

                {tab === 'team' && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    {staff.length === 0 ? (
                      <div className="col-span-2 rounded-2xl bg-white border border-[#E8E5F2] p-8 text-sm text-[#5E5475]">
                        L’équipe n’a pas encore été ajoutée.
                      </div>
                    ) : (
                      staff.map((member) => (
                        <div key={member.id} className="rounded-2xl bg-white border border-[#E8E5F2] p-5 flex items-center gap-4">
                          <img
                            src={safeUrl(member.photoUrl) || BOOKLY_ASSETS.stylist1}
                            alt={member.name}
                            referrerPolicy="no-referrer"
                            className="w-16 h-16 rounded-2xl object-cover shrink-0 bg-[#F5F3FF]"
                          />
                          <div className="min-w-0">
                            <h3 className="font-display font-bold text-base text-[#120D1F] truncate">
                              {member.name}
                            </h3>
                            <p className="text-xs font-medium text-[#6D28D9]">{member.role}</p>
                            {member.specialties && member.specialties.length > 0 && (
                              <p className="text-xs text-[#5E5475] mt-1 truncate">
                                {member.specialties.join(' · ')}
                              </p>
                            )}
                            <p className={`text-[11px] font-semibold mt-1.5 ${member.available ? 'text-emerald-700' : 'text-rose-600'}`}>
                              {member.available ? 'Disponible' : 'Empêchement signalé'}
                            </p>
                          </div>
                        </div>
                      ))
                    )}
                  </div>
                )}

                {tab === 'gallery' && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    {(salon.galleryUrls && salon.galleryUrls.length > 0 ? salon.galleryUrls : [cover]).map((url, idx) => (
                      <div key={`${url}-${idx}`} className="rounded-2xl overflow-hidden border border-[#E8E5F2] bg-white h-60">
                        <img
                          src={safeUrl(url) || cover}
                          alt={`${salon.name} galerie ${idx + 1}`}
                          referrerPolicy="no-referrer"
                          className="w-full h-full object-cover"
                        />
                      </div>
                    ))}
                  </div>
                )}

                {tab === 'posts' && (
                  <div className="space-y-4">
                    {posts.length === 0 ? (
                      <div className="rounded-2xl bg-white border border-[#E8E5F2] p-8 text-sm text-[#5E5475]">
                        Aucune publication pour le moment.
                      </div>
                    ) : (
                      posts.map((post) => {
                        const media = safeUrl(post.mediaUrl);
                        return (
                          <article key={post.id} className="rounded-2xl bg-white border border-[#E8E5F2] overflow-hidden">
                            {media && post.type === 'video' ? (
                              <div className="bg-[#0B0714] p-6 text-white flex items-center justify-between gap-4">
                                <span className="inline-flex items-center gap-2 text-sm font-semibold">
                                  <Video className="w-5 h-5 text-[#A78BFA]" /> Vidéo du salon
                                </span>
                                <a
                                  href={media}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="rounded-xl bg-[#7C3AED] px-4 py-2 text-xs font-semibold hover:bg-[#6D28D9]"
                                >
                                  Regarder
                                </a>
                              </div>
                            ) : media ? (
                              <img src={media} alt={post.title} referrerPolicy="no-referrer" className="w-full h-56 object-cover" />
                            ) : null}
                            <div className="p-6">
                              <p className="text-xs font-semibold text-[#6D28D9] uppercase tracking-wide">
                                {post.type === 'promo' ? 'Promotion' : post.type === 'video' ? 'Vidéo' : 'Actualité'}
                              </p>
                              <h3 className="font-display font-bold text-lg text-[#120D1F] mt-1">{post.title}</h3>
                              <p className="text-sm text-[#4A4260] mt-2 leading-relaxed">{post.body}</p>
                            </div>
                          </article>
                        );
                      })
                    )}
                  </div>
                )}

                {tab === 'reviews' && (
                  <div className="space-y-6">
                    <form onSubmit={handleSubmitReview} className="rounded-2xl bg-white border border-[#E8E5F2] p-6 space-y-4">
                      <h3 className="font-display font-bold text-base text-[#120D1F]">Laisser un avis</h3>
                      <div className="flex items-center gap-1.5">
                        {[1, 2, 3, 4, 5].map((n) => (
                          <button
                            key={n}
                            type="button"
                            onClick={() => setReviewRating(n)}
                            className="p-1 cursor-pointer"
                            aria-label={`${n} étoiles`}
                          >
                            <Star className={`w-6 h-6 ${n <= reviewRating ? 'fill-amber-400 text-amber-400' : 'text-slate-300'}`} />
                          </button>
                        ))}
                      </div>
                      <textarea
                        value={reviewComment}
                        onChange={(e) => setReviewComment(e.target.value)}
                        rows={3}
                        placeholder="Partagez votre expérience..."
                        className="w-full rounded-xl border border-[#D4CDEE] px-4 py-3 text-sm focus:outline-none focus:ring-2 focus:ring-[#7C3AED]"
                      />
                      <button
                        type="submit"
                        disabled={reviewSending}
                        className="rounded-xl bg-[#6D28D9] hover:bg-[#5B21B6] text-white px-5 py-2.5 text-sm font-semibold transition-colors cursor-pointer"
                      >
                        {user ? (reviewSending ? 'Envoi...' : 'Publier mon avis') : 'Se connecter pour publier'}
                      </button>
                    </form>

                    <div className="space-y-3">
                      {reviews.length === 0 ? (
                        <div className="rounded-2xl bg-white border border-[#E8E5F2] p-6 text-sm text-[#5E5475]">
                          Soyez le premier à laisser un avis sur {salon.name}.
                        </div>
                      ) : (
                        [...reviews]
                          .sort((a, b) => b.rating - a.rating || (b.createdAt || '').localeCompare(a.createdAt || ''))
                          .map((rev) => (
                            <div
                              key={rev.id}
                              className={`rounded-2xl border p-5 ${
                                rev.rating === 5 ? 'bg-[#F5F3FF]/60 border-[#C4B5FD]' : 'bg-white border-[#E8E5F2]'
                              }`}
                            >
                              <div className="flex items-center justify-between gap-2">
                                <div className="flex items-center gap-2">
                                  <p className="font-semibold text-sm text-[#120D1F]">{rev.authorName}</p>
                                  {rev.rating === 5 && (
                                    <span className="text-[11px] font-semibold text-[#6D28D9]">· Avis mis en avant</span>
                                  )}
                                </div>
                                <span className="inline-flex items-center gap-1 text-xs font-semibold text-[#120D1F] tabular-nums">
                                  <Star className="w-3.5 h-3.5 fill-amber-400 text-amber-400" /> {rev.rating}/5
                                </span>
                              </div>
                              <p className="text-sm text-[#4A4260] mt-2">{rev.comment}</p>
                            </div>
                          ))
                      )}
                    </div>
                  </div>
                )}
              </>
            )}
          </div>

          {/* Right Sidebar: quick summary + Sponsored AdSlot */}
          <aside className="lg:col-span-4 space-y-6">
            <div className="rounded-2xl bg-white border border-[#E8E5F2] p-6">
              <h3 className="font-display font-bold text-base text-[#120D1F]">Réserver rapidement</h3>
              <p className="text-xs text-[#5E5475] mt-1">
                Ticket QR code instantané et rappel automatique 30 min avant le rendez-vous.
              </p>
              <button
                type="button"
                onClick={() => openBooking()}
                className="mt-4 w-full rounded-xl bg-[#6D28D9] hover:bg-[#5B21B6] text-white font-semibold py-3 text-sm transition-colors cursor-pointer"
              >
                Choisir un créneau
              </button>
            </div>

            <AdSlot ads={ads} page="salon_profile" placement="sidebar" dismissible />
          </aside>
        </div>
      </div>

      {/* Zero-Distraction Booking Modal (NO ADS permitted here!) */}
      {bookingOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#0B0714]/75 backdrop-blur-sm p-4 overflow-y-auto">
          <form
            onSubmit={handleConfirmBooking}
            className="w-full max-w-xl rounded-3xl bg-white border border-[#E8E5F2] shadow-2xl overflow-hidden my-8"
          >
            <div className="bg-[#0B0714] px-6 py-5 flex items-center justify-between text-white">
              <div>
                <p className="text-xs text-[#C4B5FD]">Réservation sécurisée</p>
                <h2 className="font-display font-bold text-lg">{salon.name}</h2>
              </div>
              <button
                type="button"
                onClick={() => setBookingOpen(false)}
                className="p-1.5 rounded-xl hover:bg-white/10 cursor-pointer"
                aria-label="Fermer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-6 space-y-5 max-h-[75vh] overflow-y-auto">
              {!isOnline && (
                <div className="rounded-xl bg-amber-50 border border-amber-200 px-4 py-3 text-xs font-medium text-amber-800">
                  Vous êtes hors ligne. Reconnectez-vous à Internet pour vérifier les disponibilités et confirmer votre réservation.
                </div>
              )}
              {bookingError && (
                <div className="rounded-xl bg-rose-50 border border-rose-200 px-4 py-3 text-xs font-medium text-rose-700">
                  {bookingError}
                </div>
              )}

              <div>
                <label className="block text-xs font-semibold text-[#120D1F] mb-2">1. Choisissez un service</label>
                <select
                  value={selectedService?.id || ''}
                  onChange={(e) => setSelectedService(services.find((s) => s.id === e.target.value) || null)}
                  className="w-full rounded-xl border border-[#D4CDEE] px-4 py-3 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-[#7C3AED]"
                >
                  {services.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name} — {s.priceEur} € ({s.durationMin} min)
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#120D1F] mb-2">2. Choisissez votre coiffeur</label>
                <select
                  value={selectedStaff?.id || ''}
                  onChange={(e) => setSelectedStaff(eligibleStaff.find((s) => s.id === e.target.value) || null)}
                  className="w-full rounded-xl border border-[#D4CDEE] px-4 py-3 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-[#7C3AED]"
                >
                  {eligibleStaff.map((st) => (
                    <option key={st.id} value={st.id}>
                      {st.name} — {st.role}
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-[#120D1F] mb-2">3. Date</label>
                  <input
                    type="date"
                    min={new Date().toISOString().slice(0, 10)}
                    value={selectedDate}
                    onChange={(e) => {
                      setSelectedDate(e.target.value);
                      setSelectedTime('');
                    }}
                    className="w-full rounded-xl border border-[#D4CDEE] px-4 py-2.5 text-sm font-mono focus:outline-none focus:ring-2 focus:ring-[#7C3AED]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#120D1F] mb-2">Téléphone (rappel)</label>
                  <input
                    type="tel"
                    value={bookingPhone}
                    onChange={(e) => setBookingPhone(e.target.value)}
                    placeholder="+33 6 00 00 00 00"
                    className="w-full rounded-xl border border-[#D4CDEE] px-4 py-2.5 text-sm font-mono focus:outline-none focus:ring-2 focus:ring-[#7C3AED]"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#120D1F] mb-2">
                  4. Créneaux disponibles en temps réel
                </label>
                {unavailableMessage ? (
                  <p className="rounded-xl bg-amber-50 border border-amber-200 px-4 py-3 text-xs text-amber-800">
                    {unavailableMessage}
                  </p>
                ) : (
                  <div className="grid grid-cols-3 sm:grid-cols-6 gap-2">
                    {timeSlots.map((slot) => {
                      const isSelected = selectedTime === slot;
                      return (
                        <button
                          key={slot}
                          type="button"
                          onClick={() => setSelectedTime(slot)}
                          className={`min-h-[44px] py-2 rounded-xl text-xs font-mono font-semibold transition-colors tabular-nums cursor-pointer ${
                            isSelected
                              ? 'bg-[#6D28D9] text-white'
                              : 'bg-[#F5F3FF] text-[#120D1F] hover:bg-[#EDE9FE]'
                          }`}
                        >
                          {slot}
                        </button>
                      );
                    })}
                  </div>
                )}
                <p className="text-[11px] text-[#6B6182] mt-2">
                  Annulation / modification :{' '}
                  {salon.allowModification === false
                    ? 'non modifiable en ligne.'
                    : `jusqu’à ${salon.cancellationHoursBefore ?? 2}h avant le rendez-vous.`}
                </p>
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#120D1F] mb-2">Note pour le salon (optionnel)</label>
                <input
                  type="text"
                  value={bookingNotes}
                  onChange={(e) => setBookingNotes(e.target.value)}
                  placeholder="Précision sur votre coiffure..."
                  className="w-full rounded-xl border border-[#D4CDEE] px-4 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-[#7C3AED]"
                />
              </div>

              {selectedService && (
                <div className="rounded-2xl bg-[#F7F6FB] border border-[#E8E5F2] p-4 flex items-center justify-between">
                  <div className="text-xs text-[#5E5475]">
                    <p className="font-semibold text-[#120D1F]">{selectedService.name}</p>
                    <p>Règlement sur place · Ticket QR inclus</p>
                  </div>
                  <p className="font-mono font-bold text-xl text-[#6D28D9] tabular-nums">
                    {selectedService.priceEur.toFixed(2)} €
                  </p>
                </div>
              )}

              <button
                type="submit"
                disabled={!isOnline || submitting || !selectedTime || !selectedService || !selectedStaff}
                className="w-full min-h-[48px] rounded-xl bg-[#6D28D9] hover:bg-[#5B21B6] disabled:opacity-50 text-white font-semibold py-3.5 text-sm transition-colors cursor-pointer"
              >
                {!isOnline
                  ? 'Connexion requise pour réserver'
                  : submitting
                    ? 'Vérification serveur...'
                    : 'Confirmer et obtenir mon ticket QR'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Salon Public QR Code Modal */}
      {showQrModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#0B0714]/75 backdrop-blur-sm p-4">
          <div className="w-full max-w-sm rounded-3xl bg-white p-6 text-center shadow-2xl border border-[#E8E5F2]">
            <div className="flex items-center justify-between mb-4">
              <h3 className="font-display font-bold text-lg text-[#120D1F]">QR Code du salon</h3>
              <button type="button" onClick={() => setShowQrModal(false)} className="p-1.5 rounded-lg hover:bg-[#F5F3FF] cursor-pointer">
                <X className="w-5 h-5" />
              </button>
            </div>
            <div ref={qrRef} className="inline-flex p-4 rounded-2xl bg-[#F7F6FB] border border-[#E8E5F2]">
              <QRCodeCanvas value={shareUrl} size={180} includeMargin fgColor="#120D1F" />
            </div>
            <p className="text-xs text-[#5E5475] mt-3 break-all">{shareUrl}</p>
            <button
              type="button"
              onClick={downloadSalonQR}
              className="mt-4 w-full rounded-xl bg-[#6D28D9] hover:bg-[#5B21B6] text-white font-semibold py-2.5 text-sm transition-colors cursor-pointer"
            >
              Télécharger le QR Code
            </button>
          </div>
        </div>
      )}

      {/* Report Modal */}
      {showReportModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#0B0714]/75 backdrop-blur-sm p-4">
          <form
            onSubmit={handleSubmitReport}
            className="w-full max-w-md rounded-3xl bg-white p-6 shadow-2xl border border-[#E8E5F2] space-y-4"
          >
            <div className="flex items-center justify-between">
              <h3 className="font-display font-bold text-lg text-[#120D1F]">Signaler {salon.name}</h3>
              <button
                type="button"
                onClick={() => setShowReportModal(false)}
                className="p-1.5 rounded-lg hover:bg-[#F5F3FF] cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            {reportSent ? (
              <p className="rounded-xl bg-emerald-50 border border-emerald-200 px-4 py-3 text-xs text-emerald-800">
                Merci, votre signalement a été transmis à l’équipe de modération Bookly.
              </p>
            ) : (
              <>
                <select
                  value={reportReason}
                  onChange={(e) => setReportReason(e.target.value)}
                  className="w-full rounded-xl border border-[#D4CDEE] px-3 py-2.5 text-sm bg-white"
                >
                  <option>Informations inexactes</option>
                  <option>Horaires non respectés</option>
                  <option>Contenu inapproprié</option>
                  <option>Autre problème</option>
                </select>
                <textarea
                  rows={3}
                  value={reportDetails}
                  onChange={(e) => setReportDetails(e.target.value)}
                  placeholder="Précisez votre signalement (optionnel)..."
                  className="w-full rounded-xl border border-[#D4CDEE] px-3 py-2.5 text-sm"
                />
                <button
                  type="submit"
                  className="w-full rounded-xl bg-rose-600 hover:bg-rose-700 text-white font-semibold py-2.5 text-sm cursor-pointer"
                >
                  Envoyer le signalement
                </button>
              </>
            )}
          </form>
        </div>
      )}

      {/* Ticket confirmation modal */}
      <TicketModal
        booking={confirmedTicket}
        onClose={() => setConfirmedTicket(null)}
        onClientArrived={handleTicketArrived}
        onClientLate={handleTicketLate}
      />
    </div>
  );
};
