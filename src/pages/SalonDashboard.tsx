import React, { useEffect, useMemo, useState } from 'react';
import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  getDocs,
  limit,
  query,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  BarChart3,
  Calendar,
  CreditCard,
  Download,
  FileText,
  Home,
  Link as LinkIcon,
  Plus,
  Scissors,
  Settings,
  Trash2,
  Users,
  AlertTriangle,
  ArrowLeft,
  Camera,
  Check,
  Clock,
  Store,
  Headphones,
  Phone,
  X,
} from 'lucide-react';
import { db, safeUrl } from '../lib/firebase';
import {
  BOOKING_STATUS_META,
  cancelBookingAndReleaseSlot,
  DEFAULT_HOURS,
  exportCsv,
  proposeAlternativeSlot,
  reportSalonDelay,
  updateBookingAntiWaitStatus,
} from '../lib/booklyService';
import { compressImageFile } from '../lib/imageUtils';
import {
  BOOKLY_ASSETS,
  type Advertisement,
  type AppView,
  type Booking,
  type PlatformConfig,
  type Salon,
  type SalonPost,
  type ServiceItem,
  type StaffMember,
  type UserProfile,
} from '../types/bookly';
import { BooklyLogo } from '../components/BooklyLogo';
import { AdSlot } from '../components/AdSlot';
import { Phase2Popup } from '../components/Phase2Popup';
import { BooklyCallPanel, type CallContactOption } from '../components/BooklyCallPanel';
import { useBooklyCall } from '../components/BooklyCallManager';
import {
  SalonCompletenessBanner,
  SalonGalleryManager,
  SalonHoursEditor,
  SalonLifecycleSection,
} from '../components/SalonLifecycleControls';
import {
  DEFAULT_SALON_RECOVERY_DAYS,
  evaluateSalonCompleteness,
} from '../lib/salonProfile';
import type { DayHours } from '../types/bookly';

interface SalonDashboardProps {
  user: UserProfile;
  salon: Salon | null;
  bookings: Booking[];
  ads: Advertisement[];
  platformConfig: PlatformConfig;
  onNavigate: (view: AppView) => void;
  onSalonCreatedOrUpdated: () => void;
  onBookingsChanged: () => void;
}

type SalonTab = 'overview' | 'bookings' | 'calls' | 'analytics' | 'services' | 'team' | 'posts' | 'settings' | 'subscription';

export const SalonDashboard: React.FC<SalonDashboardProps> = ({
  user,
  salon,
  bookings,
  ads,
  platformConfig,
  onNavigate,
  onSalonCreatedOrUpdated,
  onBookingsChanged,
}) => {
  const [tab, setTab] = useState<SalonTab>('overview');
  const callCtx = useBooklyCall();
  const [services, setServices] = useState<ServiceItem[]>([]);
  const [staff, setStaff] = useState<StaffMember[]>([]);
  const [posts, setPosts] = useState<SalonPost[]>([]);
  const [copiedLink, setCopiedLink] = useState(false);
  const [analyticsRange, setAnalyticsRange] = useState<7 | 30>(7);

  // Create Salon Onboarding State
  const [newName, setNewName] = useState('');
  const [newCity, setNewCity] = useState('');
  const [newAddress, setNewAddress] = useState('');
  const [newPhone, setNewPhone] = useState('');
  const [newTagline, setNewTagline] = useState('');
  const [creatingSalon, setCreatingSalon] = useState(false);

  // Bookings calendar view & anti-waiting modals
  const [bookingViewMode, setBookingViewMode] = useState<'list' | 'day' | 'week' | 'month'>('list');
  const [calendarDate, setCalendarDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [delayTarget, setDelayTarget] = useState<Booking | null>(null);
  const [delayMinInput, setDelayMinInput] = useState('15');
  const [delayMsgInput, setDelayMsgInput] = useState('');
  const [proposeTarget, setProposeTarget] = useState<Booking | null>(null);
  const [propDate, setPropDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [propTime, setPropTime] = useState('14:00');
  const [antiWaitMsg, setAntiWaitMsg] = useState<string | null>(null);

  // Service Form
  const [srvName, setSrvName] = useState('');
  const [srvCat, setSrvCat] = useState('Coupe');
  const [srvPrice, setSrvPrice] = useState('45');
  const [srvDur, setSrvDur] = useState('45');
  const [srvPrep, setSrvPrep] = useState('0');
  const [srvPhoto, setSrvPhoto] = useState('');

  // Staff Form
  const [stfName, setStfName] = useState('');
  const [stfRole, setStfRole] = useState('Coiffeur(se)');
  const [stfWorkStart, setStfWorkStart] = useState('09:00');
  const [stfWorkEnd, setStfWorkEnd] = useState('19:00');
  const [stfBreakStart, setStfBreakStart] = useState('12:30');
  const [stfBreakEnd, setStfBreakEnd] = useState('13:30');
  const [unavDate, setUnavDate] = useState(() => new Date().toISOString().slice(0, 10));

  // Post Form
  const [postTitle, setPostTitle] = useState('');
  const [postBody, setPostBody] = useState('');
  const [postType, setPostType] = useState<SalonPost['type']>('promo');
  const [postMediaUrl, setPostMediaUrl] = useState('');

  // Phase 2 subscription modal
  const [showPhase2Modal, setShowPhase2Modal] = useState(false);
  const [stripeStatusMsg, setStripeStatusMsg] = useState<string | null>(null);
  const [subLoading, setSubLoading] = useState(false);

  // Settings edit
  const [editName, setEditName] = useState(salon?.name || '');
  const [editCity, setEditCity] = useState(salon?.city || '');
  const [editAddr, setEditAddr] = useState(salon?.address || '');
  const [editPhone, setEditPhone] = useState(salon?.phone || '');
  const [editDesc, setEditDesc] = useState(salon?.description || '');
  const [editLogoUrl, setEditLogoUrl] = useState(salon?.logoUrl || '');
  const [editCoverUrl, setEditCoverUrl] = useState(salon?.coverUrl || '');
  const [editGalleryUrls, setEditGalleryUrls] = useState<string[]>(salon?.galleryUrls || []);
  const [editHours, setEditHours] = useState<DayHours[]>(
    salon?.hours && salon.hours.length > 0 ? salon.hours : DEFAULT_HOURS,
  );
  const [editCancelHours, setEditCancelHours] = useState(String(salon?.cancellationHoursBefore ?? 2));
  const [editAllowMod, setEditAllowMod] = useState(salon?.allowModification !== false);
  const [editPrepBuffer, setEditPrepBuffer] = useState(String(salon?.prepBufferMin ?? 0));
  const [voiceEnabled, setVoiceEnabled] = useState(Boolean(salon?.voiceSettings?.enabled));
  const [voiceOnNew, setVoiceOnNew] = useState(Boolean(salon?.voiceSettings?.callOnNewBooking));
  const [voice30mClient, setVoice30mClient] = useState(salon?.voiceSettings?.call30mBeforeClient !== false);
  const [voice30mSalon, setVoice30mSalon] = useState(Boolean(salon?.voiceSettings?.call30mBeforeSalon));
  const [voiceOnUnav, setVoiceOnUnav] = useState(salon?.voiceSettings?.callOnUnavailability !== false);
  const [voiceLang, setVoiceLang] = useState<'fr' | 'en' | 'es'>(salon?.voiceSettings?.language || 'fr');
  const [mediaError, setMediaError] = useState<string | null>(null);
  const [settingsSaved, setSettingsSaved] = useState(false);

  useEffect(() => {
    if (!salon) return;
    setEditName(salon.name);
    setEditCity(salon.city);
    setEditAddr(salon.address || '');
    setEditPhone(salon.phone || '');
    setEditDesc(salon.description || '');
    setEditLogoUrl(salon.logoUrl || '');
    setEditCoverUrl(salon.coverUrl || '');
    setEditGalleryUrls(salon.galleryUrls || []);
    setEditHours(salon.hours && salon.hours.length > 0 ? salon.hours : DEFAULT_HOURS);
    setEditCancelHours(String(salon.cancellationHoursBefore ?? 2));
    setEditAllowMod(salon.allowModification !== false);
    setEditPrepBuffer(String(salon.prepBufferMin ?? 0));
    setVoiceEnabled(Boolean(salon.voiceSettings?.enabled));
    setVoiceOnNew(Boolean(salon.voiceSettings?.callOnNewBooking));
    setVoice30mClient(salon.voiceSettings?.call30mBeforeClient !== false);
    setVoice30mSalon(Boolean(salon.voiceSettings?.call30mBeforeSalon));
    setVoiceOnUnav(salon.voiceSettings?.callOnUnavailability !== false);
    setVoiceLang(salon.voiceSettings?.language || 'fr');

    Promise.all([
      getDocs(query(collection(db, 'salons', salon.id, 'services'), limit(50))),
      getDocs(query(collection(db, 'salons', salon.id, 'staff'), limit(30))),
      getDocs(query(collection(db, 'salons', salon.id, 'posts'), limit(30))),
    ]).then(([srvSnap, stfSnap, pstSnap]) => {
      setServices(srvSnap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<ServiceItem, 'id'>) })));
      setStaff(stfSnap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<StaffMember, 'id'>) })));
      setPosts(pstSnap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<SalonPost, 'id'>) })));
    });
  }, [salon?.id]);

  // Show Phase 2 offer popup automatically when Phase 2 is active and salon hasn't decided yet
  useEffect(() => {
    if (
      salon &&
      platformConfig.phase === 2 &&
      !salon.phase2Decision &&
      salon.subscriptionStatus !== 'active'
    ) {
      setShowPhase2Modal(true);
    }
  }, [salon?.id, platformConfig.phase, salon?.phase2Decision, salon?.subscriptionStatus]);

  const stats = useMemo(() => {
    const validBookings = bookings.filter((b) => b.status === 'confirmed' || b.status === 'completed');
    const activeBookings = bookings.filter((b) => b.status !== 'cancelled');
    const cancelledCount = bookings.filter((b) => b.status === 'cancelled' || b.status === 'staff_unavailable').length;
    const cancelRate = bookings.length > 0 ? Math.round((cancelledCount / bookings.length) * 100) : 0;
    const completionRate = bookings.length > 0 ? Math.round((validBookings.length / bookings.length) * 100) : 0;
    const clientFreq = new Map<string, number>();
    bookings.forEach((b) => clientFreq.set(b.clientId, (clientFreq.get(b.clientId) || 0) + 1));
    const uniqueClients = clientFreq.size;
    const returningClients = Array.from(clientFreq.values()).filter((c) => c > 1).length;
    const retentionRate = uniqueClients > 0 ? Math.round((returningClients / uniqueClients) * 100) : 0;
    const revenue = validBookings.reduce((acc, b) => acc + (Number(b.priceEur) || 0), 0);
    const avgBasket = validBookings.length > 0 ? revenue / validBookings.length : 0;

    // Trend chart (7 or 30 days)
    const days: Array<{ label: string; count: number; revenue: number }> = [];
    for (let i = analyticsRange - 1; i >= 0; i--) {
      const d = new Date();
      d.setDate(d.getDate() - i);
      const iso = d.toISOString().slice(0, 10);
      const short =
        analyticsRange === 7
          ? d.toLocaleDateString('fr-FR', { weekday: 'short' })
          : `${d.getDate()}/${d.getMonth() + 1}`;
      const matched = bookings.filter((b) => b.date === iso || (b.createdAt || '').slice(0, 10) === iso);
      days.push({
        label: short,
        count: matched.length,
        revenue: matched
          .filter((b) => b.status === 'confirmed' || b.status === 'completed')
          .reduce((acc, b) => acc + (Number(b.priceEur) || 0), 0),
      });
    }

    // By service breakdown
    const srvMap = new Map<string, { name: string; count: number; revenue: number }>();
    validBookings.forEach((b) => {
      const prev = srvMap.get(b.serviceName) || { name: b.serviceName, count: 0, revenue: 0 };
      prev.count += 1;
      prev.revenue += Number(b.priceEur) || 0;
      srvMap.set(b.serviceName, prev);
    });
    const byService = Array.from(srvMap.values()).sort((a, b) => b.count - a.count).slice(0, 6);

    // By stylist breakdown
    const stfMap = new Map<string, { name: string; total: number; completed: number; revenue: number }>();
    bookings.forEach((b) => {
      const prev = stfMap.get(b.staffName) || { name: b.staffName, total: 0, completed: 0, revenue: 0 };
      prev.total += 1;
      if (b.status === 'completed') prev.completed += 1;
      if (b.status === 'confirmed' || b.status === 'completed') prev.revenue += Number(b.priceEur) || 0;
      stfMap.set(b.staffName, prev);
    });
    const byStaff = Array.from(stfMap.values()).sort((a, b) => b.revenue - a.revenue);

    // Peak hours breakdown
    const hourMap = new Map<string, number>();
    bookings.forEach((b) => {
      const hour = (b.time || '09:00').slice(0, 2) + 'h';
      hourMap.set(hour, (hourMap.get(hour) || 0) + 1);
    });
    const peakHours = Array.from(hourMap.entries())
      .map(([hour, count]) => ({ hour, count }))
      .sort((a, b) => a.hour.localeCompare(b.hour));

    return {
      total: activeBookings.length,
      allCount: bookings.length,
      uniqueClients,
      returningClients,
      retentionRate,
      cancelRate,
      completionRate,
      revenue,
      avgBasket,
      chart: days,
      byService,
      byStaff,
      peakHours,
    };
  }, [bookings, analyticsRange]);

  const handleCreateSalon = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newName.trim() || !newCity.trim()) return;
    setCreatingSalon(true);
    try {
      const slug = newName
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/(^-|-$)/g, '')
        .slice(0, 60);
      const id = `${slug || 'salon'}-${Date.now().toString(36)}`;
      const now = new Date().toISOString();
      await setDoc(doc(db, 'salons', id), {
        slug: id,
        name: newName.trim().slice(0, 120),
        city: newCity.trim().slice(0, 100),
        address: newAddress.trim().slice(0, 240),
        phone: newPhone.trim().slice(0, 40),
        tagline: newTagline.trim().slice(0, 200),
        description: newTagline.trim().slice(0, 1200),
        coverUrl: BOOKLY_ASSETS.salonElegance,
        categories: ['Coupe', 'Brushing', 'Soins'],
        galleryUrls: [],
        hours: DEFAULT_HOURS,
        closedDates: [],
        ownerId: user.uid,
        status: 'active',
        verified: false,
        profileComplete: false,
        activeServiceCount: 0,
        subscriptionStatus: platformConfig.phase === 1 ? 'free_phase1' : 'trial',
        rating: 0,
        reviewCount: 0,
        createdAt: now,
        updatedAt: now,
      });
      await addDoc(collection(db, 'salons', id, 'staff'), {
        name: user.displayName,
        role: 'Responsable',
        photoUrl: BOOKLY_ASSETS.stylist1,
        specialties: ['Coiffure'],
        unavailableDates: [],
        available: true,
      });
      await updateDoc(doc(db, 'users', user.uid), { salonId: id, updatedAt: now }).catch(() => {});
      onSalonCreatedOrUpdated();
    } finally {
      setCreatingSalon(false);
    }
  };

  if (!salon) {
    return (
      <div className="min-h-screen bg-[#F7F6FB] py-12 px-4">
        <div className="max-w-xl mx-auto rounded-3xl bg-white border border-[#E8E5F2] p-8 shadow-sm">
          <div className="flex items-center justify-between mb-6">
            <BooklyLogo variant="dark" size="md" />
            <button
              type="button"
              onClick={() => onNavigate({ page: 'home' })}
              className="text-xs font-semibold text-[#5E5475] hover:text-[#120D1F] cursor-pointer"
            >
              Retour
            </button>
          </div>
          <div className="w-12 h-12 rounded-2xl bg-[#F5F3FF] text-[#6D28D9] flex items-center justify-center mb-4">
            <Store className="w-6 h-6" />
          </div>
          <h1 className="font-display font-extrabold text-2xl text-[#120D1F]">
            Créer mon espace salon
          </h1>
          <p className="text-sm text-[#5E5475] mt-1">
            {platformConfig.phase === 1
              ? 'Phase 1 active : toutes les fonctionnalités Bookly sont 100 % gratuites.'
              : `${platformConfig.trialDays} jours d’essai gratuit inclus, puis ${platformConfig.subscriptionPriceEur} € / ${platformConfig.subscriptionMonths} mois.`}
          </p>
          <form onSubmit={handleCreateSalon} className="mt-6 space-y-4">
            <div>
              <label className="block text-xs font-semibold text-[#120D1F] mb-1.5">Nom du salon *</label>
              <input
                required
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                placeholder="Ex : Maison Lumière Coiffure"
                className="w-full rounded-xl border border-[#D4CDEE] px-4 py-3 text-sm focus:outline-none focus:ring-2 focus:ring-[#7C3AED]"
              />
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-semibold text-[#120D1F] mb-1.5">Ville *</label>
                <input
                  required
                  value={newCity}
                  onChange={(e) => setNewCity(e.target.value)}
                  placeholder="Paris, Montréal, Abidjan..."
                  className="w-full rounded-xl border border-[#D4CDEE] px-4 py-3 text-sm focus:outline-none focus:ring-2 focus:ring-[#7C3AED]"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#120D1F] mb-1.5">Téléphone</label>
                <input
                  value={newPhone}
                  onChange={(e) => setNewPhone(e.target.value)}
                  placeholder="+33 1 40 00 00 00"
                  className="w-full rounded-xl border border-[#D4CDEE] px-4 py-3 text-sm font-mono focus:outline-none focus:ring-2 focus:ring-[#7C3AED]"
                />
              </div>
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#120D1F] mb-1.5">Adresse</label>
              <input
                value={newAddress}
                onChange={(e) => setNewAddress(e.target.value)}
                placeholder="12 Rue de la Paix"
                className="w-full rounded-xl border border-[#D4CDEE] px-4 py-3 text-sm focus:outline-none focus:ring-2 focus:ring-[#7C3AED]"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#120D1F] mb-1.5">Présentation courte</label>
              <textarea
                rows={3}
                value={newTagline}
                onChange={(e) => setNewTagline(e.target.value)}
                placeholder="Votre spécialité, ambiance et savoir-faire..."
                className="w-full rounded-xl border border-[#D4CDEE] px-4 py-3 text-sm focus:outline-none focus:ring-2 focus:ring-[#7C3AED]"
              />
            </div>
            <button
              type="submit"
              disabled={creatingSalon}
              className="w-full rounded-xl bg-[#7C3AED] hover:bg-[#6D28D9] text-white font-semibold py-3.5 text-sm transition-colors cursor-pointer"
            >
              {creatingSalon ? 'Création en cours...' : 'Publier mon salon sur Bookly'}
            </button>
          </form>
        </div>
      </div>
    );
  }

  const handleAddService = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!srvName.trim()) return;
    const payload: Omit<ServiceItem, 'id'> = {
      name: srvName.trim().slice(0, 120),
      category: srvCat.slice(0, 60),
      priceEur: Math.max(0, Number(srvPrice) || 0),
      durationMin: Math.max(5, Number(srvDur) || 30),
      prepBufferMin: Math.max(0, Math.min(60, Number(srvPrep) || 0)),
      photoUrl: safeUrl(srvPhoto) || '',
      active: true,
    };
    const ref = await addDoc(collection(db, 'salons', salon.id, 'services'), payload);
    const nextServices = [...services, { id: ref.id, ...payload }];
    setServices(nextServices);
    const activeCount = nextServices.filter((s) => s.active !== false).length;
    const completeness = evaluateSalonCompleteness(salon, activeCount);
    await updateDoc(doc(db, 'salons', salon.id), {
      activeServiceCount: activeCount,
      profileComplete: completeness.isComplete,
      updatedAt: new Date().toISOString(),
    }).catch(() => {});
    setSrvName('');
    setSrvPhoto('');
  };

  const handleToggleServiceActive = async (srv: ServiceItem) => {
    const next = srv.active === false;
    await updateDoc(doc(db, 'salons', salon.id, 'services', srv.id), { active: next });
    const nextServices = services.map((s) => (s.id === srv.id ? { ...s, active: next } : s));
    setServices(nextServices);
    const activeCount = nextServices.filter((s) => s.active !== false).length;
    const completeness = evaluateSalonCompleteness(salon, activeCount);
    await updateDoc(doc(db, 'salons', salon.id), {
      activeServiceCount: activeCount,
      profileComplete: completeness.isComplete,
      updatedAt: new Date().toISOString(),
    }).catch(() => {});
  };

  const handleDeleteService = async (id: string) => {
    await deleteDoc(doc(db, 'salons', salon.id, 'services', id));
    const nextServices = services.filter((s) => s.id !== id);
    setServices(nextServices);
    const activeCount = nextServices.filter((s) => s.active !== false).length;
    const completeness = evaluateSalonCompleteness(salon, activeCount);
    await updateDoc(doc(db, 'salons', salon.id), {
      activeServiceCount: activeCount,
      profileComplete: completeness.isComplete,
      updatedAt: new Date().toISOString(),
    }).catch(() => {});
  };

  const handleAddStaff = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!stfName.trim()) return;
    const payload: Omit<StaffMember, 'id'> = {
      name: stfName.trim().slice(0, 120),
      role: stfRole.trim().slice(0, 80) || 'Coiffeur',
      photoUrl: BOOKLY_ASSETS.stylist2,
      specialties: [],
      unavailableDates: [],
      workStart: stfWorkStart || '09:00',
      workEnd: stfWorkEnd || '19:00',
      breakStart: stfBreakStart || '',
      breakEnd: stfBreakEnd || '',
      offDays: [],
      available: true,
    };
    const ref = await addDoc(collection(db, 'salons', salon.id, 'staff'), payload);
    setStaff((prev) => [...prev, { id: ref.id, ...payload }]);
    setStfName('');
  };

  const handleToggleStaffUnavailability = async (member: StaffMember) => {
    const current = member.unavailableDates || [];
    const exists = current.includes(unavDate);
    const nextDates = exists ? current.filter((d) => d !== unavDate) : [...current, unavDate];
    await updateDoc(doc(db, 'salons', salon.id, 'staff', member.id), {
      unavailableDates: nextDates,
      available: !exists ? member.available : true,
    });
    setStaff((prev) => prev.map((s) => (s.id === member.id ? { ...s, unavailableDates: nextDates } : s)));
  };

  const handleAddPost = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!postTitle.trim() || !postBody.trim()) return;
    const payload: Omit<SalonPost, 'id'> = {
      title: postTitle.trim().slice(0, 140),
      body: postBody.trim().slice(0, 1000),
      type: postType,
      mediaUrl: postMediaUrl.trim(),
      authorId: user.uid,
      createdAt: new Date().toISOString(),
    };
    const ref = await addDoc(collection(db, 'salons', salon.id, 'posts'), payload);
    setPosts((prev) => [{ id: ref.id, ...payload }, ...prev]);
    setPostTitle('');
    setPostBody('');
    setPostMediaUrl('');
  };

  const handleSalonImageFile = async (e: React.ChangeEvent<HTMLInputElement>, target: 'logo' | 'cover') => {
    const file = e.target.files?.[0];
    if (!file) return;
    setMediaError(null);
    try {
      const dataUrl = await compressImageFile(file, target === 'logo' ? 280 : 640, target === 'logo' ? 0.72 : 0.6);
      if (target === 'logo') setEditLogoUrl(dataUrl);
      else setEditCoverUrl(dataUrl);
    } catch (err) {
      setMediaError(err instanceof Error ? err.message : 'Erreur lors du traitement de l’image.');
    }
  };

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setSettingsSaved(false);
    setMediaError(null);
    const cleanedGallery = editGalleryUrls
      .map((u) => safeUrl(u))
      .filter((u): u is string => Boolean(u))
      .slice(0, 30);
    const activeCount = services.filter((s) => s.active !== false).length;
    const draftSalon: Partial<Salon> = {
      ...salon,
      name: editName.trim().slice(0, 120),
      city: editCity.trim().slice(0, 100),
      address: editAddr.trim().slice(0, 240),
      phone: editPhone.trim().slice(0, 40),
      description: editDesc.trim().slice(0, 1200),
      logoUrl: safeUrl(editLogoUrl) || '',
      coverUrl: safeUrl(editCoverUrl) || '',
      galleryUrls: cleanedGallery,
      hours: editHours,
    };
    const completeness = evaluateSalonCompleteness(draftSalon, activeCount);
    await updateDoc(doc(db, 'salons', salon.id), {
      name: draftSalon.name,
      city: draftSalon.city,
      address: draftSalon.address,
      phone: draftSalon.phone,
      description: draftSalon.description,
      logoUrl: draftSalon.logoUrl,
      coverUrl: draftSalon.coverUrl,
      galleryUrls: cleanedGallery,
      hours: editHours,
      activeServiceCount: activeCount,
      profileComplete: completeness.isComplete,
      cancellationHoursBefore: Math.max(0, Math.min(168, Number(editCancelHours) || 0)),
      allowModification: editAllowMod,
      prepBufferMin: Math.max(0, Math.min(60, Number(editPrepBuffer) || 0)),
      voiceSettings: {
        enabled: voiceEnabled,
        callOnNewBooking: voiceOnNew,
        call30mBeforeClient: voice30mClient,
        call30mBeforeSalon: voice30mSalon,
        callOnUnavailability: voiceOnUnav,
        language: voiceLang,
      },
      updatedAt: new Date().toISOString(),
    });
    setSettingsSaved(true);
    onSalonCreatedOrUpdated();
  };

  const handleDeactivateToggle = async (nextStatus: 'active' | 'inactive') => {
    const now = new Date().toISOString();
    await updateDoc(doc(db, 'salons', salon.id), {
      status: nextStatus,
      deactivatedAt: nextStatus === 'inactive' ? now : '',
      updatedAt: now,
    });
    onSalonCreatedOrUpdated();
  };

  const handleSoftDeleteSalon = async (reason: string, deadlineIso: string) => {
    const now = new Date().toISOString();
    await updateDoc(doc(db, 'salons', salon.id), {
      status: 'deleted',
      deletedAt: now,
      deletedBy: user.uid,
      recoveryDeadline: deadlineIso,
      deletionReason: reason,
      updatedAt: now,
    });
    onSalonCreatedOrUpdated();
  };

  const handleRecoverSalon = async () => {
    const now = new Date().toISOString();
    await updateDoc(doc(db, 'salons', salon.id), {
      status: 'active',
      deletedAt: '',
      deletedBy: '',
      recoveryDeadline: '',
      deletionReason: '',
      updatedAt: now,
    });
    onSalonCreatedOrUpdated();
  };

  const handleCopyPublicLink = async () => {
    const url = `${window.location.origin}/?salon=${encodeURIComponent(salon.id)}`;
    await navigator.clipboard.writeText(url).catch(() => {});
    setCopiedLink(true);
    setTimeout(() => setCopiedLink(false), 2000);
  };

  const handleSubscribeClick = async () => {
    setSubLoading(true);
    setStripeStatusMsg(null);
    try {
      const res = await fetch('/api/payments/create-subscription-intent', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ salonId: salon.id, salonName: salon.name }),
      });
      const data = await res.json();
      setStripeStatusMsg(data.message || 'Statut Stripe vérifié.');
    } finally {
      setSubLoading(false);
    }
  };

  const handleDeclinePhase2 = async () => {
    await updateDoc(doc(db, 'salons', salon.id), {
      phase2Decision: 'declined',
      subscriptionStatus: 'declined',
      updatedAt: new Date().toISOString(),
    }).catch(() => {});
    setShowPhase2Modal(false);
    onSalonCreatedOrUpdated();
  };

  const navItems: Array<{ id: SalonTab; label: string; icon: React.ReactNode }> = [
    { id: 'overview', label: 'Tableau de bord', icon: <Home className="w-4 h-4" /> },
    { id: 'bookings', label: 'Réservations', icon: <Calendar className="w-4 h-4" /> },
    { id: 'calls', label: 'Appels', icon: <Phone className="w-4 h-4" /> },
    { id: 'analytics', label: 'Statistiques', icon: <BarChart3 className="w-4 h-4" /> },
    { id: 'services', label: 'Services', icon: <Scissors className="w-4 h-4" /> },
    { id: 'team', label: 'Équipe', icon: <Users className="w-4 h-4" /> },
    { id: 'posts', label: 'Publications', icon: <FileText className="w-4 h-4" /> },
    { id: 'settings', label: 'Profil & Horaires', icon: <Settings className="w-4 h-4" /> },
    { id: 'subscription', label: 'Abonnement', icon: <CreditCard className="w-4 h-4" /> },
  ];

  return (
    <div className="min-h-screen bg-[#F5F3FF]/60 flex flex-col lg:flex-row">
      {/* Dark Left Sidebar matching Tableau de bord mockup */}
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
                className={`flex items-center gap-2.5 px-3.5 py-2.5 rounded-xl text-sm font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  tab === item.id
                    ? 'bg-[#7C3AED] text-white shadow-lg shadow-[#7C3AED]/25'
                    : 'text-white/70 hover:text-white hover:bg-white/10'
                }`}
              >
                {item.icon}
                <span>{item.label}</span>
              </button>
            ))}
          </nav>
        </div>

        <div className="hidden lg:block p-5 space-y-2.5 border-t border-white/10">
          <button
            type="button"
            onClick={() => onNavigate({ page: 'salon', salonId: salon.id })}
            className="w-full rounded-xl bg-white/10 hover:bg-white/15 py-2.5 px-3 text-xs font-semibold text-white transition-colors cursor-pointer"
          >
            Voir ma page publique
          </button>
          <button
            type="button"
            onClick={handleCopyPublicLink}
            className="w-full inline-flex items-center justify-center gap-1.5 rounded-xl border border-white/15 py-2 px-3 text-xs text-white/80 hover:text-white cursor-pointer"
          >
            {copiedLink ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <LinkIcon className="w-3.5 h-3.5" />}
            <span>{copiedLink ? 'Lien copié !' : 'Copier le lien'}</span>
          </button>
          <button
            type="button"
            onClick={() => onNavigate({ page: 'home' })}
            className="w-full inline-flex items-center justify-center gap-1.5 text-xs text-white/60 hover:text-white py-1 cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5" /> Retour à Bookly
          </button>
        </div>
      </aside>

      {/* Main Workspace */}
      <main className="flex-1 p-5 sm:p-8 max-w-6xl w-full mx-auto space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h1 className="font-display font-extrabold text-2xl sm:text-3xl text-[#120D1F] tracking-tight">
              Bonjour, {salon.name}
            </h1>
            <p className="text-sm text-[#5E5475] mt-0.5">
              Voici l’aperçu en temps réel de votre activité sur Bookly.
            </p>
          </div>
          <span className="inline-flex items-center gap-2 rounded-xl bg-white border border-[#E8E5F2] px-4 py-2 text-xs font-semibold text-[#5B21B6] self-start sm:self-auto">
            {platformConfig.phase === 1 ? 'Phase 1 · 100 % Gratuit' : `Phase 2 · ${platformConfig.subscriptionPriceEur} € / 3 mois`}
          </span>
        </div>

        {tab === 'overview' && (
          <div className="space-y-6">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div className="rounded-2xl bg-white border border-[#E8E5F2] p-5 flex items-center gap-4">
                <div className="w-12 h-12 rounded-2xl bg-[#F5F3FF] text-[#6D28D9] flex items-center justify-center shrink-0">
                  <Calendar className="w-5 h-5" />
                </div>
                <div>
                  <p className="font-display font-extrabold text-2xl text-[#120D1F] tabular-nums">{stats.total}</p>
                  <p className="text-xs text-[#5E5475]">Réservations actives</p>
                </div>
              </div>
              <div className="rounded-2xl bg-white border border-[#E8E5F2] p-5 flex items-center gap-4">
                <div className="w-12 h-12 rounded-2xl bg-[#EEF2FF] text-indigo-600 flex items-center justify-center shrink-0">
                  <Users className="w-5 h-5" />
                </div>
                <div>
                  <p className="font-display font-extrabold text-2xl text-[#120D1F] tabular-nums">{stats.uniqueClients}</p>
                  <p className="text-xs text-[#5E5475]">Clients uniques</p>
                </div>
              </div>
              <div className="rounded-2xl bg-white border border-[#E8E5F2] p-5 flex items-center gap-4">
                <div className="w-12 h-12 rounded-2xl bg-emerald-50 text-emerald-700 flex items-center justify-center shrink-0">
                  <BarChart3 className="w-5 h-5" />
                </div>
                <div>
                  <p className="font-display font-extrabold text-2xl text-[#120D1F] tabular-nums">
                    {stats.revenue.toFixed(0)} €
                  </p>
                  <p className="text-xs text-[#5E5475]">Volume réservations</p>
                </div>
              </div>
            </div>

            {/* Smooth Purple Line/Area Chart matching mockup */}
            <div className="rounded-2xl bg-white border border-[#E8E5F2] p-6">
              <div className="flex items-center justify-between mb-4">
                <h2 className="font-display font-bold text-base text-[#120D1F]">
                  Évolution des réservations ({analyticsRange} derniers jours)
                </h2>
                <span className="text-xs font-medium text-[#5E5475]">Données réelles</span>
              </div>
              <div className="h-56 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={stats.chart} margin={{ top: 8, right: 12, left: -20, bottom: 0 }}>
                    <defs>
                      <linearGradient id="salonPurple" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor="#7C3AED" stopOpacity={0.28} />
                        <stop offset="95%" stopColor="#7C3AED" stopOpacity={0} />
                      </linearGradient>
                    </defs>
                    <CartesianGrid strokeDasharray="3 3" stroke="#EFEBF9" vertical={false} />
                    <XAxis dataKey="label" tick={{ fontSize: 12, fill: '#5E5475' }} axisLine={false} tickLine={false} />
                    <YAxis allowDecimals={false} tick={{ fontSize: 12, fill: '#5E5475' }} axisLine={false} tickLine={false} />
                    <Tooltip
                      contentStyle={{ borderRadius: 12, border: '1px solid #E8E5F2', fontSize: 12 }}
                    />
                    <Area
                      type="monotone"
                      dataKey="count"
                      name="Réservations"
                      stroke="#7C3AED"
                      strokeWidth={3}
                      fillOpacity={1}
                      fill="url(#salonPurple)"
                    />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            </div>
          </div>
        )}

        {tab === 'analytics' && (
          <div className="space-y-6">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h2 className="font-display font-bold text-xl text-[#120D1F]">Analytics de {salon.name}</h2>
                <p className="text-xs text-[#5E5475]">Performances calculées en direct sur vos vraies réservations.</p>
              </div>
              <div className="flex items-center gap-2">
                <div className="inline-flex rounded-xl bg-white border border-[#E8E5F2] p-1">
                  <button
                    type="button"
                    onClick={() => setAnalyticsRange(7)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer ${
                      analyticsRange === 7 ? 'bg-[#6D28D9] text-white' : 'text-[#5E5475]'
                    }`}
                  >
                    7 jours
                  </button>
                  <button
                    type="button"
                    onClick={() => setAnalyticsRange(30)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer ${
                      analyticsRange === 30 ? 'bg-[#6D28D9] text-white' : 'text-[#5E5475]'
                    }`}
                  >
                    30 jours
                  </button>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    exportCsv(
                      `analytics-${salon.slug}.csv`,
                      bookings.map((b) => ({
                        ticket: b.ticketCode,
                        date: b.date,
                        heure: b.time,
                        client: b.clientName,
                        service: b.serviceName,
                        coiffeur: b.staffName,
                        prix_eur: b.priceEur,
                        statut: b.status,
                      })),
                    )
                  }
                  className="inline-flex items-center gap-1.5 rounded-xl bg-white border border-[#E8E5F2] hover:bg-[#F5F3FF] px-3.5 py-2 text-xs font-semibold text-[#120D1F] cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" /> CSV
                </button>
              </div>
            </div>

            {/* 4 Detailed KPI Cards */}
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
              <div className="rounded-2xl bg-white border border-[#E8E5F2] p-5">
                <p className="text-xs text-[#5E5475]">Chiffre d’affaires</p>
                <p className="font-display font-extrabold text-2xl text-[#120D1F] tabular-nums mt-1">
                  {stats.revenue.toFixed(0)} €
                </p>
                <p className="text-[11px] text-emerald-700 mt-1">Panier moyen : {stats.avgBasket.toFixed(0)} €</p>
              </div>
              <div className="rounded-2xl bg-white border border-[#E8E5F2] p-5">
                <p className="text-xs text-[#5E5475]">Total réservations</p>
                <p className="font-display font-extrabold text-2xl text-[#120D1F] tabular-nums mt-1">
                  {stats.allCount}
                </p>
                <p className="text-[11px] text-[#6D28D9] mt-1">Maintenues : {stats.completionRate}%</p>
              </div>
              <div className="rounded-2xl bg-white border border-[#E8E5F2] p-5">
                <p className="text-xs text-[#5E5475]">Fidélité clients</p>
                <p className="font-display font-extrabold text-2xl text-[#120D1F] tabular-nums mt-1">
                  {stats.retentionRate}%
                </p>
                <p className="text-[11px] text-[#5E5475] mt-1">
                  {stats.returningClients} récurrents / {stats.uniqueClients}
                </p>
              </div>
              <div className="rounded-2xl bg-white border border-[#E8E5F2] p-5">
                <p className="text-xs text-[#5E5475]">Taux d’annulation</p>
                <p className="font-display font-extrabold text-2xl text-[#120D1F] tabular-nums mt-1">
                  {stats.cancelRate}%
                </p>
                <p className="text-[11px] text-[#5E5475] mt-1">Annulations & empêchements</p>
              </div>
            </div>

            {/* Revenue Area Chart */}
            <div className="rounded-2xl bg-white border border-[#E8E5F2] p-6">
              <h3 className="font-display font-bold text-base text-[#120D1F] mb-4">
                Évolution du chiffre d’affaires ({analyticsRange} derniers jours)
              </h3>
              <div className="h-60 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={stats.chart} margin={{ top: 8, right: 12, left: -10, bottom: 0 }}>
                    <defs>
                      <linearGradient id="salonRevGrad" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor="#6D28D9" stopOpacity={0.3} />
                        <stop offset="95%" stopColor="#6D28D9" stopOpacity={0} />
                      </linearGradient>
                    </defs>
                    <CartesianGrid strokeDasharray="3 3" stroke="#EFEBF9" vertical={false} />
                    <XAxis dataKey="label" tick={{ fontSize: 11, fill: '#5E5475' }} axisLine={false} tickLine={false} />
                    <YAxis tick={{ fontSize: 11, fill: '#5E5475' }} axisLine={false} tickLine={false} />
                    <Tooltip contentStyle={{ borderRadius: 12, border: '1px solid #E8E5F2', fontSize: 12 }} />
                    <Area type="monotone" dataKey="revenue" name="Revenu (€)" stroke="#6D28D9" strokeWidth={2.5} fill="url(#salonRevGrad)" />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            </div>

            {/* Services + Peak Hours Split */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              <div className="rounded-2xl bg-white border border-[#E8E5F2] p-6">
                <h3 className="font-display font-bold text-base text-[#120D1F] mb-4">Services les plus réservés</h3>
                {stats.byService.length === 0 ? (
                  <p className="text-xs text-[#5E5475] py-10 text-center">Aucune donnée de service pour le moment.</p>
                ) : (
                  <div className="h-56 w-full">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={stats.byService} layout="vertical" margin={{ left: 10, right: 16 }}>
                        <CartesianGrid strokeDasharray="3 3" stroke="#EFEBF9" horizontal={false} />
                        <XAxis type="number" allowDecimals={false} tick={{ fontSize: 11, fill: '#5E5475' }} axisLine={false} tickLine={false} />
                        <YAxis type="category" dataKey="name" width={110} tick={{ fontSize: 11, fill: '#120D1F' }} axisLine={false} tickLine={false} />
                        <Tooltip contentStyle={{ borderRadius: 12, border: '1px solid #E8E5F2', fontSize: 12 }} />
                        <Bar dataKey="count" name="Réservations" fill="#7C3AED" radius={[0, 6, 6, 0]} />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                )}
              </div>

              <div className="rounded-2xl bg-white border border-[#E8E5F2] p-6">
                <h3 className="font-display font-bold text-base text-[#120D1F] mb-4">Heures de pointe</h3>
                {stats.peakHours.length === 0 ? (
                  <p className="text-xs text-[#5E5475] py-10 text-center">Aucune réservation enregistrée.</p>
                ) : (
                  <div className="h-56 w-full">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={stats.peakHours} margin={{ left: -20, right: 8 }}>
                        <CartesianGrid strokeDasharray="3 3" stroke="#EFEBF9" vertical={false} />
                        <XAxis dataKey="hour" tick={{ fontSize: 11, fill: '#5E5475' }} axisLine={false} tickLine={false} />
                        <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: '#5E5475' }} axisLine={false} tickLine={false} />
                        <Tooltip contentStyle={{ borderRadius: 12, border: '1px solid #E8E5F2', fontSize: 12 }} />
                        <Bar dataKey="count" name="RDV" fill="#A78BFA" radius={[6, 6, 0, 0]} />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                )}
              </div>
            </div>

            {/* Staff Performance Table */}
            <div className="rounded-2xl bg-white border border-[#E8E5F2] overflow-hidden">
              <div className="px-6 py-4 border-b border-[#E8E5F2]">
                <h3 className="font-display font-bold text-base text-[#120D1F]">Performance par coiffeur</h3>
              </div>
              {stats.byStaff.length === 0 ? (
                <p className="p-6 text-xs text-[#5E5475]">Aucune activité d’équipe enregistrée.</p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead className="bg-[#F7F6FB] text-xs text-[#5E5475]">
                      <tr>
                        <th className="text-left px-6 py-3 font-semibold">Coiffeur</th>
                        <th className="text-right px-6 py-3 font-semibold">Réservations</th>
                        <th className="text-right px-6 py-3 font-semibold">Terminées</th>
                        <th className="text-right px-6 py-3 font-semibold">Revenu généré</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#F1EEF8]">
                      {stats.byStaff.map((row) => (
                        <tr key={row.name} className="hover:bg-[#F5F3FF]/40">
                          <td className="px-6 py-3.5 font-semibold text-[#120D1F]">{row.name}</td>
                          <td className="px-6 py-3.5 text-right font-mono tabular-nums">{row.total}</td>
                          <td className="px-6 py-3.5 text-right font-mono tabular-nums">{row.completed}</td>
                          <td className="px-6 py-3.5 text-right font-mono font-bold text-[#6D28D9] tabular-nums">
                            {row.revenue.toFixed(0)} €
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>
        )}

        {tab === 'bookings' && (() => {
          const baseDate = new Date(`${calendarDate}T12:00:00`);
          const filteredBookings = bookings.filter((bk) => {
            if (bookingViewMode === 'list') return true;
            if (bookingViewMode === 'day') return bk.date === calendarDate;
            if (bookingViewMode === 'week') {
              const bd = new Date(`${bk.date}T12:00:00`).getTime();
              const diffDays = Math.abs(bd - baseDate.getTime()) / 86400000;
              return diffDays <= 3.5;
            }
            return (bk.date || '').slice(0, 7) === calendarDate.slice(0, 7);
          });

          return (
            <div className="space-y-4">
              {antiWaitMsg && (
                <div className="rounded-xl bg-emerald-50 border border-emerald-200 px-4 py-3 text-xs font-semibold text-emerald-800">
                  {antiWaitMsg}
                </div>
              )}

              <div className="rounded-2xl bg-white border border-[#E8E5F2] p-4 flex flex-wrap items-center justify-between gap-3">
                <div className="inline-flex rounded-xl bg-[#F7F6FB] p-1 border border-[#E8E5F2]">
                  {(['list', 'day', 'week', 'month'] as const).map((m) => (
                    <button
                      key={m}
                      type="button"
                      onClick={() => setBookingViewMode(m)}
                      className={`px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer ${
                        bookingViewMode === m ? 'bg-[#6D28D9] text-white' : 'text-[#5E5475]'
                      }`}
                    >
                      {m === 'list' ? 'Liste' : m === 'day' ? 'Jour' : m === 'week' ? 'Semaine' : 'Mois'}
                    </button>
                  ))}
                </div>
                {bookingViewMode !== 'list' && (
                  <input
                    type="date"
                    value={calendarDate}
                    onChange={(e) => setCalendarDate(e.target.value)}
                    className="rounded-xl border border-[#D4CDEE] px-3 py-1.5 text-xs font-mono"
                  />
                )}
                <span className="text-xs font-mono text-[#5E5475] tabular-nums">
                  {filteredBookings.length} RDV affiché{filteredBookings.length > 1 ? 's' : ''}
                </span>
              </div>

              <div className="rounded-2xl bg-white border border-[#E8E5F2] overflow-hidden">
                <div className="px-6 py-4 border-b border-[#E8E5F2]">
                  <h2 className="font-display font-bold text-base text-[#120D1F]">
                    Gestion des rendez-vous & File Anti-Attente ({filteredBookings.length})
                  </h2>
                </div>
                {filteredBookings.length === 0 ? (
                  <p className="p-8 text-sm text-[#5E5475]">Aucune réservation pour cette période.</p>
                ) : (
                  <div className="divide-y divide-[#F1EEF8]">
                    {filteredBookings.map((bk) => {
                      const meta = BOOKING_STATUS_META[bk.status] || BOOKING_STATUS_META.confirmed;
                      const isActive = !['completed', 'cancelled', 'no_show', 'staff_unavailable'].includes(bk.status);
                      return (
                        <div key={bk.id} className="p-5 space-y-3">
                          <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
                            <div>
                              <div className="flex flex-wrap items-center gap-2">
                                <p className="font-semibold text-sm text-[#120D1F]">
                                  {bk.clientName} · <span className="font-mono text-xs text-[#6D28D9]">{bk.ticketCode}</span>
                                </p>
                                <span className={`text-[11px] font-semibold px-2 py-0.5 rounded-lg border ${meta.badgeClass}`}>
                                  {meta.label}
                                </span>
                                {bk.clientLateConfirmed && (
                                  <span className="text-[11px] font-semibold px-2 py-0.5 rounded-lg bg-amber-100 text-amber-800">
                                    Client en retard
                                  </span>
                                )}
                              </div>
                              <p className="text-xs text-[#5E5475] mt-0.5">
                                {bk.serviceName} avec {bk.staffName} — <span className="font-mono tabular-nums">{bk.date} à {bk.time}</span> · {bk.priceEur} €
                              </p>
                              {bk.delayMinutes ? (
                                <p className="text-[11px] text-amber-700 mt-1">
                                  Retard signalé : +{bk.delayMinutes} min ({bk.delayMessage})
                                </p>
                              ) : null}
                            </div>

                            {isActive && (
                              <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                                {bk.clientId && bk.clientId !== user.uid && callCtx && (
                                  <button
                                    type="button"
                                    disabled={Boolean(callCtx.activeCall)}
                                    onClick={() =>
                                      callCtx.startCall({
                                        calleeId: bk.clientId,
                                        calleeName: bk.clientName || 'Client Bookly',
                                        salonId: salon.id,
                                        salonName: salon.name,
                                        bookingId: bk.id,
                                      })
                                    }
                                    className="inline-flex items-center gap-1 rounded-xl bg-emerald-50 hover:bg-emerald-100 disabled:opacity-40 text-emerald-700 px-2.5 py-1.5 text-[11px] font-semibold cursor-pointer"
                                    title="Appeler le client par Internet (WebRTC)"
                                  >
                                    <Phone className="w-3 h-3" />
                                    <span>Appeler</span>
                                  </button>
                                )}
                                {bk.status !== 'arrived' && bk.status !== 'in_progress' && (
                                  <button
                                    type="button"
                                    onClick={async () => {
                                      await updateBookingAntiWaitStatus(bk, 'waiting', {
                                        estimatedWaitMin: 10,
                                        notifyRecipientUid: bk.clientId,
                                        notificationTitle: 'Vous êtes en salle d’attente',
                                        notificationMessage: `${salon.name} vous prend en charge très bientôt (attente estimée ~10 min).`,
                                      });
                                      setAntiWaitMsg('Statut mis à jour : En attente.');
                                      onBookingsChanged();
                                    }}
                                    className="rounded-xl bg-amber-50 hover:bg-amber-100 text-amber-800 px-2.5 py-1.5 text-[11px] font-semibold cursor-pointer"
                                  >
                                    En attente
                                  </button>
                                )}
                                <button
                                  type="button"
                                  onClick={async () => {
                                    await updateBookingAntiWaitStatus(bk, 'in_progress', {
                                      notifyRecipientUid: bk.clientId,
                                      notificationTitle: 'Prestation en cours',
                                      notificationMessage: `${bk.staffName} commence votre prestation chez ${salon.name}.`,
                                    });
                                    setAntiWaitMsg('Prestation marquée En cours.');
                                    onBookingsChanged();
                                  }}
                                  className="rounded-xl bg-indigo-50 hover:bg-indigo-100 text-indigo-700 px-2.5 py-1.5 text-[11px] font-semibold cursor-pointer"
                                >
                                  En cours
                                </button>
                                <button
                                  type="button"
                                  onClick={async () => {
                                    await updateBookingAntiWaitStatus(bk, 'completed');
                                    setAntiWaitMsg('Rendez-vous terminé.');
                                    onBookingsChanged();
                                  }}
                                  className="rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white px-2.5 py-1.5 text-[11px] font-semibold cursor-pointer"
                                >
                                  Terminé
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setDelayTarget(bk);
                                    setDelayMinInput(String(bk.delayMinutes || 15));
                                    setDelayMsgInput(bk.delayMessage || '');
                                  }}
                                  className="inline-flex items-center gap-1 rounded-xl bg-amber-50 border border-amber-200 text-amber-800 px-2.5 py-1.5 text-[11px] font-semibold cursor-pointer"
                                >
                                  <Clock className="w-3 h-3" /> Retard
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setProposeTarget(bk);
                                    setPropDate(bk.date);
                                    setPropTime(bk.time);
                                  }}
                                  className="rounded-xl bg-sky-50 hover:bg-sky-100 text-sky-700 px-2.5 py-1.5 text-[11px] font-semibold cursor-pointer"
                                >
                                  Proposer créneau
                                </button>
                                <button
                                  type="button"
                                  onClick={async () => {
                                    await cancelBookingAndReleaseSlot(bk, 'staff_unavailable');
                                    setAntiWaitMsg('Empêchement signalé au client.');
                                    onBookingsChanged();
                                  }}
                                  className="inline-flex items-center gap-1 rounded-xl bg-orange-50 hover:bg-orange-100 text-orange-700 px-2.5 py-1.5 text-[11px] font-semibold cursor-pointer"
                                >
                                  <AlertTriangle className="w-3 h-3" /> Empêchement
                                </button>
                              </div>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          );
        })()}

        {tab === 'services' && (
          <div className="space-y-6">
            <form onSubmit={handleAddService} className="rounded-2xl bg-white border border-[#E8E5F2] p-6 space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-6 gap-3 items-end">
                <div className="sm:col-span-2">
                  <label className="block text-xs font-semibold text-[#120D1F] mb-1">Nom du service</label>
                  <input required value={srvName} onChange={(e) => setSrvName(e.target.value)} placeholder="Coupe femme..." className="w-full rounded-xl border border-[#D4CDEE] px-3 py-2.5 text-sm" />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#120D1F] mb-1">Catégorie</label>
                  <select value={srvCat} onChange={(e) => setSrvCat(e.target.value)} className="w-full rounded-xl border border-[#D4CDEE] px-3 py-2.5 text-sm bg-white">
                    <option>Coupe</option>
                    <option>Tresses</option>
                    <option>Brushing</option>
                    <option>Coloration</option>
                    <option>Barbe</option>
                    <option>Soins</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#120D1F] mb-1">Prix (€)</label>
                  <input type="number" min="0" value={srvPrice} onChange={(e) => setSrvPrice(e.target.value)} className="w-full rounded-xl border border-[#D4CDEE] px-2.5 py-2.5 text-sm font-mono" />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#120D1F] mb-1">Durée / Prép (min)</label>
                  <div className="flex gap-1.5">
                    <input type="number" min="5" value={srvDur} onChange={(e) => setSrvDur(e.target.value)} className="w-1/2 rounded-xl border border-[#D4CDEE] px-2 py-2.5 text-sm font-mono" />
                    <input type="number" min="0" max="60" value={srvPrep} onChange={(e) => setSrvPrep(e.target.value)} className="w-1/2 rounded-xl border border-[#D4CDEE] px-2 py-2.5 text-sm font-mono" />
                  </div>
                </div>
                <button type="submit" className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-[#6D28D9] hover:bg-[#5B21B6] text-white px-4 py-2.5 text-sm font-semibold cursor-pointer">
                  <Plus className="w-4 h-4" /> Ajouter
                </button>
              </div>
              <input value={srvPhoto} onChange={(e) => setSrvPhoto(e.target.value)} placeholder="URL photo prestation HTTPS (optionnel)" className="w-full rounded-xl border border-[#D4CDEE] px-3 py-2 text-xs" />
            </form>

            <div className="rounded-2xl bg-white border border-[#E8E5F2] divide-y divide-[#F1EEF8]">
              {services.map((s) => (
                <div key={s.id} className="p-4 flex items-center justify-between gap-4">
                  <div>
                    <p className="font-semibold text-sm text-[#120D1F]">{s.name}</p>
                    <p className="text-xs text-[#5E5475] font-mono tabular-nums">
                      {s.category} · {s.priceEur} € · {s.durationMin} min{s.prepBufferMin ? ` (+${s.prepBufferMin} min prép)` : ''}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => handleToggleServiceActive(s)}
                      className={`rounded-xl px-3 py-1.5 text-xs font-semibold cursor-pointer ${
                        s.active !== false ? 'bg-emerald-50 text-emerald-700' : 'bg-slate-100 text-slate-500'
                      }`}
                    >
                      {s.active !== false ? 'Actif' : 'Désactivé'}
                    </button>
                    <button type="button" onClick={() => handleDeleteService(s.id)} className="p-2 rounded-lg text-rose-600 hover:bg-rose-50 cursor-pointer" aria-label="Supprimer">
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {tab === 'team' && (
          <div className="space-y-6">
            <form onSubmit={handleAddStaff} className="rounded-2xl bg-white border border-[#E8E5F2] p-6 space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 items-end">
                <div>
                  <label className="block text-xs font-semibold text-[#120D1F] mb-1">Nom</label>
                  <input required value={stfName} onChange={(e) => setStfName(e.target.value)} placeholder="Prénom Nom" className="w-full rounded-xl border border-[#D4CDEE] px-3 py-2.5 text-sm" />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#120D1F] mb-1">Rôle</label>
                  <input value={stfRole} onChange={(e) => setStfRole(e.target.value)} placeholder="Coiffeur, Barbier..." className="w-full rounded-xl border border-[#D4CDEE] px-3 py-2.5 text-sm" />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#120D1F] mb-1">Date d’empêchement</label>
                  <input type="date" value={unavDate} onChange={(e) => setUnavDate(e.target.value)} className="w-full rounded-xl border border-[#D4CDEE] px-3 py-2.5 text-sm font-mono" />
                </div>
                <button type="submit" className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-[#6D28D9] hover:bg-[#5B21B6] text-white px-4 py-2.5 text-sm font-semibold cursor-pointer">
                  <Plus className="w-4 h-4" /> Ajouter
                </button>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
                <div>
                  <label className="text-[#5E5475] block mb-1">Début journée</label>
                  <input type="time" value={stfWorkStart} onChange={(e) => setStfWorkStart(e.target.value)} className="w-full rounded-xl border border-[#D4CDEE] px-2.5 py-2 font-mono" />
                </div>
                <div>
                  <label className="text-[#5E5475] block mb-1">Fin journée</label>
                  <input type="time" value={stfWorkEnd} onChange={(e) => setStfWorkEnd(e.target.value)} className="w-full rounded-xl border border-[#D4CDEE] px-2.5 py-2 font-mono" />
                </div>
                <div>
                  <label className="text-[#5E5475] block mb-1">Début pause</label>
                  <input type="time" value={stfBreakStart} onChange={(e) => setStfBreakStart(e.target.value)} className="w-full rounded-xl border border-[#D4CDEE] px-2.5 py-2 font-mono" />
                </div>
                <div>
                  <label className="text-[#5E5475] block mb-1">Fin pause</label>
                  <input type="time" value={stfBreakEnd} onChange={(e) => setStfBreakEnd(e.target.value)} className="w-full rounded-xl border border-[#D4CDEE] px-2.5 py-2 font-mono" />
                </div>
              </div>
            </form>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {staff.map((m) => {
                const blockedToday = (m.unavailableDates || []).includes(unavDate);
                return (
                  <div key={m.id} className="rounded-2xl bg-white border border-[#E8E5F2] p-5 flex items-center justify-between gap-4">
                    <div>
                      <p className="font-bold text-sm text-[#120D1F]">{m.name}</p>
                      <p className="text-xs text-[#6D28D9]">{m.role}</p>
                      <p className="text-[11px] text-[#5E5475] font-mono mt-0.5">
                        {m.workStart || '09:00'}–{m.workEnd || '19:00'}
                        {m.breakStart && m.breakEnd ? ` · pause ${m.breakStart}–${m.breakEnd}` : ''}
                      </p>
                      {(m.unavailableDates || []).length > 0 && (
                        <p className="text-[11px] text-amber-700 mt-1 font-mono">
                          Indispo : {(m.unavailableDates || []).join(', ')}
                        </p>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() => handleToggleStaffUnavailability(m)}
                      className={`rounded-xl px-3 py-2 text-xs font-semibold cursor-pointer ${
                        blockedToday ? 'bg-emerald-50 text-emerald-700' : 'bg-orange-50 text-orange-700'
                      }`}
                    >
                      {blockedToday ? `Rétablir (${unavDate})` : `Signaler empêchement`}
                    </button>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {tab === 'posts' && (
          <div className="space-y-6">
            <form onSubmit={handleAddPost} className="rounded-2xl bg-white border border-[#E8E5F2] p-6 space-y-4">
              <h2 className="font-display font-bold text-base text-[#120D1F]">Publier une actualité, photo, vidéo ou promo</h2>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <input required value={postTitle} onChange={(e) => setPostTitle(e.target.value)} placeholder="Titre de la publication" className="sm:col-span-2 rounded-xl border border-[#D4CDEE] px-3 py-2.5 text-sm" />
                <select value={postType} onChange={(e) => setPostType(e.target.value as SalonPost['type'])} className="rounded-xl border border-[#D4CDEE] px-3 py-2.5 text-sm bg-white">
                  <option value="promo">Promotion</option>
                  <option value="news">Actualité</option>
                  <option value="photo">Photo</option>
                  <option value="video">Vidéo</option>
                </select>
              </div>
              <textarea required rows={2} value={postBody} onChange={(e) => setPostBody(e.target.value)} placeholder="Message visible sur votre page publique..." className="w-full rounded-xl border border-[#D4CDEE] px-3 py-2.5 text-sm" />
              <input value={postMediaUrl} onChange={(e) => setPostMediaUrl(e.target.value)} placeholder="URL image ou vidéo HTTPS (optionnel — Backlabz B2)" className="w-full rounded-xl border border-[#D4CDEE] px-3 py-2.5 text-sm" />
              <button type="submit" className="rounded-xl bg-[#6D28D9] hover:bg-[#5B21B6] text-white px-5 py-2.5 text-sm font-semibold cursor-pointer">
                Publier
              </button>
            </form>

            <div className="space-y-3">
              {posts.map((p) => (
                <div key={p.id} className="rounded-2xl bg-white border border-[#E8E5F2] p-5">
                  <p className="text-[11px] font-semibold uppercase text-[#6D28D9]">{p.type}</p>
                  <h3 className="font-bold text-sm text-[#120D1F] mt-0.5">{p.title}</h3>
                  <p className="text-xs text-[#5E5475] mt-1">{p.body}</p>
                </div>
              ))}
            </div>
          </div>
        )}

        {tab === 'settings' && (
          <div className="space-y-6">
          <form onSubmit={handleSaveSettings} className="rounded-2xl bg-white border border-[#E8E5F2] p-6 space-y-5 max-w-2xl">
            <h2 className="font-display font-bold text-lg text-[#120D1F]">Modifier le profil public & photos</h2>

            <SalonCompletenessBanner
              salon={salon}
              activeServiceCount={services.filter((s) => s.active !== false).length}
              draftOverride={{
                name: editName,
                city: editCity,
                address: editAddr,
                phone: editPhone,
                description: editDesc,
                logoUrl: editLogoUrl,
                coverUrl: editCoverUrl,
                galleryUrls: editGalleryUrls,
                hours: editHours,
              }}
            />

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="flex items-center gap-3.5 rounded-2xl bg-[#F7F6FB] border border-[#E8E5F2] p-3.5">
                {safeUrl(editLogoUrl) ? (
                  <img src={safeUrl(editLogoUrl)} alt="Logo salon" referrerPolicy="no-referrer" className="w-14 h-14 rounded-full object-cover border border-white shadow shrink-0" />
                ) : (
                  <div className="w-14 h-14 rounded-full bg-[#0B0714] text-amber-300 font-display font-bold text-xl flex items-center justify-center shrink-0">
                    {editName.charAt(0).toUpperCase()}
                  </div>
                )}
                <label className="inline-flex items-center gap-1.5 rounded-xl bg-white border border-[#D4CDEE] hover:bg-[#F5F3FF] px-3 py-2 text-xs font-semibold text-[#5B21B6] cursor-pointer">
                  <Camera className="w-3.5 h-3.5" />
                  <span>Changer logo</span>
                  <input type="file" accept="image/jpeg,image/png,image/webp" onChange={(e) => handleSalonImageFile(e, 'logo')} className="hidden" />
                </label>
              </div>

              <div className="flex items-center gap-3.5 rounded-2xl bg-[#F7F6FB] border border-[#E8E5F2] p-3.5">
                <img
                  src={safeUrl(editCoverUrl) || BOOKLY_ASSETS.salonElegance}
                  alt="Couverture salon"
                  referrerPolicy="no-referrer"
                  className="w-20 h-14 rounded-xl object-cover border border-white shadow shrink-0"
                />
                <label className="inline-flex items-center gap-1.5 rounded-xl bg-white border border-[#D4CDEE] hover:bg-[#F5F3FF] px-3 py-2 text-xs font-semibold text-[#5B21B6] cursor-pointer">
                  <Camera className="w-3.5 h-3.5" />
                  <span>Couverture</span>
                  <input type="file" accept="image/jpeg,image/png,image/webp" onChange={(e) => handleSalonImageFile(e, 'cover')} className="hidden" />
                </label>
              </div>
            </div>
            {mediaError && <p className="text-xs text-rose-600">{mediaError}</p>}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-semibold mb-1">Nom</label>
                <input value={editName} onChange={(e) => setEditName(e.target.value)} className="w-full rounded-xl border border-[#D4CDEE] px-3 py-2.5 text-sm" />
              </div>
              <div>
                <label className="block text-xs font-semibold mb-1">Ville</label>
                <input value={editCity} onChange={(e) => setEditCity(e.target.value)} className="w-full rounded-xl border border-[#D4CDEE] px-3 py-2.5 text-sm" />
              </div>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-semibold mb-1">Adresse</label>
                <input value={editAddr} onChange={(e) => setEditAddr(e.target.value)} className="w-full rounded-xl border border-[#D4CDEE] px-3 py-2.5 text-sm" />
              </div>
              <div>
                <label className="block text-xs font-semibold mb-1">Téléphone</label>
                <input value={editPhone} onChange={(e) => setEditPhone(e.target.value)} className="w-full rounded-xl border border-[#D4CDEE] px-3 py-2.5 text-sm font-mono" />
              </div>
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">
                Description détaillée * <span className="text-[#6B6182] font-normal">(min. 30 caractères)</span>
              </label>
              <textarea rows={3} value={editDesc} onChange={(e) => setEditDesc(e.target.value)} placeholder="Présentez votre savoir-faire, vos spécialités, votre ambiance..." className="w-full rounded-xl border border-[#D4CDEE] px-3 py-2.5 text-sm" />
            </div>

            <SalonGalleryManager
              salonId={salon.id}
              galleryUrls={editGalleryUrls}
              coverUrl={editCoverUrl}
              onChange={setEditGalleryUrls}
              onSetCover={(url) => setEditCoverUrl(url)}
            />

            <SalonHoursEditor hours={editHours} onChange={setEditHours} />

            <div className="pt-4 border-t border-[#E8E5F2] space-y-3">
              <h3 className="font-display font-bold text-sm text-[#120D1F]">Règles de réservation & annulation</h3>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                <div>
                  <label className="block font-semibold mb-1">Délai min. annulation (h)</label>
                  <input type="number" min="0" max="168" value={editCancelHours} onChange={(e) => setEditCancelHours(e.target.value)} className="w-full rounded-xl border border-[#D4CDEE] px-3 py-2 font-mono" />
                </div>
                <div>
                  <label className="block font-semibold mb-1">Temps préparation (min)</label>
                  <input type="number" min="0" max="60" value={editPrepBuffer} onChange={(e) => setEditPrepBuffer(e.target.value)} className="w-full rounded-xl border border-[#D4CDEE] px-3 py-2 font-mono" />
                </div>
                <label className="flex items-center justify-between gap-2 rounded-xl bg-[#F7F6FB] border border-[#E8E5F2] px-3 py-2 mt-4 sm:mt-5 cursor-pointer">
                  <span>Modification en ligne</span>
                  <input type="checkbox" checked={editAllowMod} onChange={(e) => setEditAllowMod(e.target.checked)} className="w-4 h-4 accent-[#6D28D9]" />
                </label>
              </div>
            </div>

            <div className="pt-4 border-t border-[#E8E5F2] space-y-3">
              <div className="flex items-center gap-2">
                <Headphones className="w-4 h-4 text-[#6D28D9]" />
                <h3 className="font-display font-bold text-sm text-[#120D1F]">
                  Paramètres Bookly Voice du salon (100 % Internet VoIP)
                </h3>
              </div>
              <p className="text-[11px] text-[#5E5475]">
                Actif uniquement si le Super Admin a activé Bookly Voice et configuré LiveKit/Gemini côté serveur.
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
                <label className="flex items-center justify-between gap-2 rounded-xl bg-[#F7F6FB] border border-[#E8E5F2] p-3 cursor-pointer">
                  <span>Activer Bookly Voice pour ce salon</span>
                  <input type="checkbox" checked={voiceEnabled} onChange={(e) => setVoiceEnabled(e.target.checked)} className="w-4 h-4 accent-[#6D28D9]" />
                </label>
                <label className="flex items-center justify-between gap-2 rounded-xl bg-[#F7F6FB] border border-[#E8E5F2] p-3 cursor-pointer">
                  <span>Appel sur nouvelle réservation</span>
                  <input type="checkbox" checked={voiceOnNew} onChange={(e) => setVoiceOnNew(e.target.checked)} className="w-4 h-4 accent-[#6D28D9]" />
                </label>
                <label className="flex items-center justify-between gap-2 rounded-xl bg-[#F7F6FB] border border-[#E8E5F2] p-3 cursor-pointer">
                  <span>Rappel client 30 min avant</span>
                  <input type="checkbox" checked={voice30mClient} onChange={(e) => setVoice30mClient(e.target.checked)} className="w-4 h-4 accent-[#6D28D9]" />
                </label>
                <label className="flex items-center justify-between gap-2 rounded-xl bg-[#F7F6FB] border border-[#E8E5F2] p-3 cursor-pointer">
                  <span>Rappel salon 30 min avant</span>
                  <input type="checkbox" checked={voice30mSalon} onChange={(e) => setVoice30mSalon(e.target.checked)} className="w-4 h-4 accent-[#6D28D9]" />
                </label>
                <label className="flex items-center justify-between gap-2 rounded-xl bg-[#F7F6FB] border border-[#E8E5F2] p-3 cursor-pointer">
                  <span>Appel si empêchement coiffeur</span>
                  <input type="checkbox" checked={voiceOnUnav} onChange={(e) => setVoiceOnUnav(e.target.checked)} className="w-4 h-4 accent-[#6D28D9]" />
                </label>
                <label className="flex items-center justify-between gap-2 rounded-xl bg-[#F7F6FB] border border-[#E8E5F2] p-3">
                  <span>Langue des appels</span>
                  <select value={voiceLang} onChange={(e) => setVoiceLang(e.target.value as 'fr' | 'en' | 'es')} className="rounded-lg border border-[#D4CDEE] bg-white px-2 py-1 text-xs">
                    <option value="fr">Français</option>
                    <option value="en">English</option>
                    <option value="es">Español</option>
                  </select>
                </label>
              </div>
            </div>

            {settingsSaved && <p className="text-xs font-semibold text-emerald-700">Profil et paramètres mis à jour.</p>}
            <button type="submit" className="rounded-xl bg-[#6D28D9] hover:bg-[#5B21B6] text-white px-5 py-2.5 text-sm font-semibold cursor-pointer">
              Enregistrer les modifications
            </button>
          </form>

          <SalonLifecycleSection
            salon={salon}
            recoveryDays={platformConfig.salonRecoveryDays ?? DEFAULT_SALON_RECOVERY_DAYS}
            actorUid={user.uid}
            onDeactivateToggle={handleDeactivateToggle}
            onSoftDelete={handleSoftDeleteSalon}
            onRecover={handleRecoverSalon}
          />
          </div>
        )}

        {tab === 'calls' && (
          <BooklyCallPanel
            user={user}
            title="BOOKLY CALL — Appeler vos clients (WebRTC)"
            contacts={(() => {
              const map = new Map<string, CallContactOption>();
              for (const bk of bookings) {
                if (bk.clientId && bk.clientId !== user.uid && !map.has(bk.clientId)) {
                  map.set(bk.clientId, {
                    uid: bk.clientId,
                    name: bk.clientName || 'Client Bookly',
                    subtitle: `${bk.serviceName} · ${bk.date} à ${bk.time}`,
                    salonId: salon.id,
                    salonName: salon.name,
                    bookingId: bk.id,
                  });
                }
              }
              return Array.from(map.values()).slice(0, 30);
            })()}
          />
        )}

        {tab === 'subscription' && (
          <div className="rounded-2xl bg-white border border-[#E8E5F2] p-6 sm:p-8 space-y-5 max-w-2xl">
            <h2 className="font-display font-bold text-xl text-[#120D1F]">Abonnement Bookly</h2>
            <p className="text-sm text-[#4A4260]">
              {platformConfig.phase === 1
                ? 'Votre salon bénéficie actuellement de la Phase 1 : accès complet 100 % gratuit, sans carte bancaire requise.'
                : `Phase 2 active : ${platformConfig.subscriptionPriceEur} € pour ${platformConfig.subscriptionMonths} mois (${platformConfig.trialDays} jours d’essai gratuit pour les nouveaux salons). Renouvellement facultatif, aucun prélèvement automatique surprise.`}
            </p>
            <div className="rounded-2xl bg-[#F5F3FF] border border-[#DDD6FE] p-5 flex items-center justify-between">
              <div>
                <p className="text-xs font-semibold text-[#5B21B6]">Statut actuel</p>
                <p className="font-display font-extrabold text-lg text-[#120D1F] mt-0.5 capitalize">
                  {salon.subscriptionStatus.replace('_', ' ')}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowPhase2Modal(true)}
                className="rounded-xl bg-[#6D28D9] hover:bg-[#5B21B6] text-white px-4 py-2.5 text-xs font-semibold cursor-pointer"
              >
                Voir l’offre Phase 2
              </button>
            </div>
            {stripeStatusMsg && (
              <div className="rounded-xl bg-amber-50 border border-amber-200 px-4 py-3 text-xs text-amber-800">
                {stripeStatusMsg}
              </div>
            )}
          </div>
        )}

        {/* Bottom AdSlot matching Salon Dashboard mockup */}
        <AdSlot ads={ads} page="salon_dashboard" placement="footer_banner" dismissible />
      </main>

      <Phase2Popup
        open={showPhase2Modal}
        priceEur={platformConfig.subscriptionPriceEur}
        months={platformConfig.subscriptionMonths}
        trialDays={platformConfig.trialDays}
        loading={subLoading}
        message={stripeStatusMsg}
        onClose={() => setShowPhase2Modal(false)}
        onSubscribe={handleSubscribeClick}
        onContinueWithout={handleDeclinePhase2}
      />

      {delayTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#0B0714]/75 backdrop-blur-sm p-4">
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              await reportSalonDelay(delayTarget, Number(delayMinInput) || 10, delayMsgInput);
              setDelayTarget(null);
              setAntiWaitMsg('Retard signalé et client notifié immédiatement.');
              onBookingsChanged();
            }}
            className="w-full max-w-md rounded-3xl bg-white p-6 shadow-2xl border border-[#E8E5F2] space-y-4"
          >
            <div className="flex items-center justify-between">
              <h3 className="font-display font-bold text-lg text-[#120D1F]">Signaler un retard</h3>
              <button type="button" onClick={() => setDelayTarget(null)} className="p-1.5 rounded-lg hover:bg-[#F5F3FF] cursor-pointer">
                <X className="w-5 h-5" />
              </button>
            </div>
            <p className="text-xs text-[#5E5475]">
              Client : {delayTarget.clientName} ({delayTarget.ticketCode})
            </p>
            <div>
              <label className="block text-xs font-semibold mb-1">Retard estimé (minutes)</label>
              <input type="number" min="1" max="240" value={delayMinInput} onChange={(e) => setDelayMinInput(e.target.value)} className="w-full rounded-xl border border-[#D4CDEE] px-3 py-2 text-sm font-mono" />
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">Message pour le client</label>
              <textarea rows={2} value={delayMsgInput} onChange={(e) => setDelayMsgInput(e.target.value)} placeholder="Nous terminons la prestation précédente..." className="w-full rounded-xl border border-[#D4CDEE] px-3 py-2 text-sm" />
            </div>
            <button type="submit" className="w-full rounded-xl bg-amber-500 hover:bg-amber-600 text-white font-semibold py-2.5 text-sm cursor-pointer">
              Prévenir le client
            </button>
          </form>
        </div>
      )}

      {proposeTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#0B0714]/75 backdrop-blur-sm p-4">
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              await proposeAlternativeSlot(proposeTarget, propDate, propTime);
              setProposeTarget(null);
              setAntiWaitMsg('Nouveau créneau proposé au client.');
              onBookingsChanged();
            }}
            className="w-full max-w-md rounded-3xl bg-white p-6 shadow-2xl border border-[#E8E5F2] space-y-4"
          >
            <div className="flex items-center justify-between">
              <h3 className="font-display font-bold text-lg text-[#120D1F]">Proposer un nouveau créneau</h3>
              <button type="button" onClick={() => setProposeTarget(null)} className="p-1.5 rounded-lg hover:bg-[#F5F3FF] cursor-pointer">
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold mb-1">Date proposée</label>
                <input type="date" required min={new Date().toISOString().slice(0, 10)} value={propDate} onChange={(e) => setPropDate(e.target.value)} className="w-full rounded-xl border border-[#D4CDEE] px-3 py-2 text-sm font-mono" />
              </div>
              <div>
                <label className="block text-xs font-semibold mb-1">Heure proposée</label>
                <input type="time" required value={propTime} onChange={(e) => setPropTime(e.target.value)} className="w-full rounded-xl border border-[#D4CDEE] px-3 py-2 text-sm font-mono" />
              </div>
            </div>
            <button type="submit" className="w-full rounded-xl bg-sky-600 hover:bg-sky-700 text-white font-semibold py-2.5 text-sm cursor-pointer">
              Envoyer la proposition au client
            </button>
          </form>
        </div>
      )}
    </div>
  );
};
