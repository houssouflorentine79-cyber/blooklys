import React, { Component, useCallback, useEffect, useState } from 'react';
import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  query,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import { onAuthStateChanged, signInWithPopup, signOut } from 'firebase/auth';
import { ShieldAlert, Sparkles } from 'lucide-react';
import { auth, db, googleProvider, testConnection } from './lib/firebase';
import { DEFAULT_PLATFORM_CONFIG, toggleFavoriteSalon } from './lib/booklyService';
import {
  SUPER_ADMIN_EMAIL,
  type Advertisement,
  type AppNotification,
  type AppView,
  type Booking,
  type IntegrationsConfig,
  type PlatformConfig,
  type Salon,
  type UserProfile,
} from './types/bookly';
import { PublicFooter, PublicHeader } from './components/PublicHeaderFooter';
import { OfflineIndicator } from './components/PWAInstallButton';
import { BooklyLogo } from './components/BooklyLogo';
import { PartnerAdBanner } from './components/HilltopBanner';
import {
  DEFAULT_INTEGRATIONS_CONFIG,
  IntegrationsHeadManager,
} from './components/IntegrationsHeadManager';
import { HomePage } from './pages/HomePage';
import { DiscoverPage } from './pages/DiscoverPage';
import { SalonProfilePage } from './pages/SalonProfilePage';
import { ClientDashboard } from './pages/ClientDashboard';
import { SalonDashboard } from './pages/SalonDashboard';
import { SuperAdminDashboard } from './pages/SuperAdminDashboard';
import { AboutPage, ContactPage } from './pages/AboutContactPages';
import { BooklyCallProvider } from './components/BooklyCallManager';
import { DownloadAppModal } from './components/DownloadAppModal';
import { ForceUpdateScreen } from './components/ForceUpdateScreen';
import {
  DEFAULT_APP_RELEASE_CONFIG,
  evaluateAppUpdateStatus,
  getInstalledAppVersion,
  isRunningInNativeAndroidApp,
  type AppReleaseConfig,
} from './lib/appVersion';
import { isSalonPubliclyVisible } from './lib/salonProfile';

class ErrorBoundary extends Component<{ children: React.ReactNode }, { hasError: boolean; message: string }> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }
  static getDerivedStateFromError(error: Error) {
    return { hasError: true, message: error.message };
  }
  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen flex items-center justify-center bg-[#F7F6FB] p-6">
          <div className="max-w-md w-full rounded-3xl bg-white border border-[#E8E5F2] p-8 text-center shadow-lg">
            <ShieldAlert className="w-10 h-10 text-rose-500 mx-auto mb-3" />
            <h1 className="font-display font-bold text-xl text-[#120D1F]">Une erreur est survenue</h1>
            <p className="text-sm text-[#5E5475] mt-2 break-words">{this.state.message}</p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="mt-5 rounded-xl bg-[#6D28D9] text-white px-5 py-2.5 text-sm font-semibold cursor-pointer"
            >
              Recharger Bookly
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

function BooklyApp() {
  const [view, setView] = useState<AppView>({ page: 'home' });
  const [authReady, setAuthReady] = useState(false);
  const [user, setUser] = useState<UserProfile | null>(null);
  const [isAdmin, setIsAdmin] = useState(false);
  const [salons, setSalons] = useState<Salon[]>([]);
  const [ads, setAds] = useState<Advertisement[]>([]);
  const [platformConfig, setPlatformConfig] = useState<PlatformConfig>(DEFAULT_PLATFORM_CONFIG);
  const [integrationsConfig, setIntegrationsConfig] = useState<IntegrationsConfig>(DEFAULT_INTEGRATIONS_CONFIG);
  const [releaseConfig, setReleaseConfig] = useState<AppReleaseConfig>(DEFAULT_APP_RELEASE_CONFIG);
  const [installedVersion] = useState<string>(() => getInstalledAppVersion());
  const [checkingVersion, setCheckingVersion] = useState(false);
  const [downloadModalOpen, setDownloadModalOpen] = useState(false);
  const [clientBookings, setClientBookings] = useState<Booking[]>([]);
  const [salonBookings, setSalonBookings] = useState<Booking[]>([]);
  const [notifications, setNotifications] = useState<AppNotification[]>([]);
  const [authError, setAuthError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(null), 4000);
  }, []);

  const checkServerAppVersion = useCallback(async () => {
    setCheckingVersion(true);
    try {
      const platform = isRunningInNativeAndroidApp() ? 'android' : 'web';
      const res = await fetch(
        `/api/app/version?version=${encodeURIComponent(installedVersion)}&platform=${platform}`,
      );
      if (res.ok) {
        const data = await res.json();
        if (data?.ok) {
          setReleaseConfig({
            latestVersion: data.latestVersion || DEFAULT_APP_RELEASE_CONFIG.latestVersion,
            minMandatoryVersion: data.minMandatoryVersion || DEFAULT_APP_RELEASE_CONFIG.minMandatoryVersion,
            recommendedVersion: data.recommendedVersion || DEFAULT_APP_RELEASE_CONFIG.recommendedVersion,
            downloadUrl: typeof data.downloadUrl === 'string' ? data.downloadUrl : '',
            releaseNotes: data.releaseNotes || DEFAULT_APP_RELEASE_CONFIG.releaseNotes,
            blockingEnabled: Boolean(data.blockingEnabled),
            updatedAt: data.checkedAt,
          });
        }
      }
    } catch {
      // Fallback safely to cached/Firestore release config
    } finally {
      setCheckingVersion(false);
    }
  }, [installedVersion]);

  // Boot connection test & URL deep-link `?salon=<id>`
  useEffect(() => {
    testConnection();
    const params = new URLSearchParams(window.location.search);
    const linkedSalon = params.get('salon');
    if (linkedSalon) {
      setView({ page: 'salon', salonId: linkedSalon });
    }
  }, []);

  // Load public catalog (salons, active ads, platform phase config)
  const loadPublicData = useCallback(async () => {
    try {
      const [cfgSnap, intSnap, relSnap, salSnap, adsSnap] = await Promise.all([
        getDoc(doc(db, 'config', 'platform')).catch(() => null),
        getDoc(doc(db, 'config', 'integrations')).catch(() => null),
        getDoc(doc(db, 'config', 'appRelease')).catch(() => null),
        getDocs(query(collection(db, 'salons'), where('status', 'in', ['active', 'trial']), limit(50))).catch(() => null),
        getDocs(query(collection(db, 'ads'), where('active', '==', true), limit(30))).catch(() => null),
      ]);
      if (cfgSnap && cfgSnap.exists()) {
        setPlatformConfig({ ...DEFAULT_PLATFORM_CONFIG, ...(cfgSnap.data() as PlatformConfig) });
      }
      if (intSnap && intSnap.exists()) {
        setIntegrationsConfig({ ...DEFAULT_INTEGRATIONS_CONFIG, ...(intSnap.data() as IntegrationsConfig) });
      }
      if (relSnap && relSnap.exists()) {
        setReleaseConfig({ ...DEFAULT_APP_RELEASE_CONFIG, ...(relSnap.data() as Partial<AppReleaseConfig>) });
      }
      if (salSnap) {
        setSalons(salSnap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Salon, 'id'>) })));
      }
      if (adsSnap) {
        setAds(adsSnap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Advertisement, 'id'>) })));
      }
    } catch {
      // keep safe defaults
    }
  }, []);

  // Super Admin loads full salon & ad lists (including suspended/inactive)
  const loadAdminLists = useCallback(async () => {
    try {
      const [salSnap, adsSnap] = await Promise.all([
        getDocs(query(collection(db, 'salons'), limit(100))),
        getDocs(query(collection(db, 'ads'), limit(100))),
      ]);
      setSalons(salSnap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Salon, 'id'>) })));
      setAds(adsSnap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Advertisement, 'id'>) })));
    } catch {
      // ignore
    }
  }, []);

  useEffect(() => {
    loadPublicData();
    checkServerAppVersion();
  }, [loadPublicData, checkServerAppVersion]);

  // Firebase Auth readiness gate + user profile bootstrap
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (fbUser) => {
      if (!fbUser) {
        setUser(null);
        setIsAdmin(false);
        setClientBookings([]);
        setSalonBookings([]);
        setNotifications([]);
        setAuthReady(true);
        return;
      }

      const verifiedAdmin =
        fbUser.emailVerified &&
        (fbUser.email || '').toLowerCase() === SUPER_ADMIN_EMAIL.toLowerCase();
      setIsAdmin(verifiedAdmin);

      try {
        const userRef = doc(db, 'users', fbUser.uid);
        const snap = await getDoc(userRef);
        if (snap.exists()) {
          setUser(snap.data() as UserProfile);
        } else {
          const newProfile: UserProfile = {
            uid: fbUser.uid,
            displayName: (fbUser.displayName || fbUser.email?.split('@')[0] || 'Client Bookly').slice(0, 120),
            email: (fbUser.email || '').slice(0, 180),
            photoURL: fbUser.photoURL || '',
            role: verifiedAdmin ? 'super_admin' : 'client',
            loyaltyPoints: 0,
            createdAt: new Date().toISOString(),
            updatedAt: new Date().toISOString(),
          };
          await setDoc(userRef, newProfile);
          setUser(newProfile);
        }
      } catch {
        setUser({
          uid: fbUser.uid,
          displayName: fbUser.displayName || 'Client Bookly',
          email: fbUser.email || '',
          role: verifiedAdmin ? 'super_admin' : 'client',
          loyaltyPoints: 0,
        });
      }

      if (verifiedAdmin) {
        loadAdminLists();
      }
      setAuthReady(true);
    });
    return unsub;
  }, [loadAdminLists]);

  // Load scoped user bookings (as client & as salon owner) and notifications
  const refreshUserBookings = useCallback(async () => {
    if (!user?.uid) return;
    try {
      const [cSnap, sSnap] = await Promise.all([
        getDocs(query(collection(db, 'bookings'), where('clientId', '==', user.uid), limit(50))),
        getDocs(query(collection(db, 'bookings'), where('salonOwnerId', '==', user.uid), limit(50))),
      ]);
      setClientBookings(
        cSnap.docs
          .map((d) => ({ id: d.id, ...(d.data() as Omit<Booking, 'id'>) }))
          .sort((a, b) => (b.date + b.time).localeCompare(a.date + a.time)),
      );
      setSalonBookings(
        sSnap.docs
          .map((d) => ({ id: d.id, ...(d.data() as Omit<Booking, 'id'>) }))
          .sort((a, b) => (b.date + b.time).localeCompare(a.date + a.time)),
      );
    } catch {
      // ignore
    }
  }, [user?.uid]);

  useEffect(() => {
    if (!authReady || !user?.uid) return;
    refreshUserBookings();

    const notifQuery = query(
      collection(db, 'notifications'),
      where('recipientUid', '==', user.uid),
      limit(30),
    );
    const unsub = onSnapshot(
      notifQuery,
      (snap) => {
        setNotifications(
          snap.docs
            .map((d) => ({ id: d.id, ...(d.data() as Omit<AppNotification, 'id'>) }))
            .sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || '')),
        );
      },
      () => {},
    );
    return unsub;
  }, [authReady, user?.uid, refreshUserBookings]);

  // Automatic 30-minute appointment reminder engine (checks every 60s when open)
  useEffect(() => {
    if (!user?.uid || clientBookings.length === 0) return;

    const checkReminders = async () => {
      const now = Date.now();
      for (const bk of clientBookings) {
        if (bk.status !== 'confirmed' || bk.reminderSent30m) continue;
        const apptMs = new Date(`${bk.date}T${bk.time}:00`).getTime();
        const diffMin = (apptMs - now) / 60000;
        if (diffMin > 0 && diffMin <= 30) {
          const msg = `Rappel : votre rendez-vous "${bk.serviceName}" chez ${bk.salonName} commence à ${bk.time} (Ticket ${bk.ticketCode}).`;
          showToast(msg);
          if (typeof Notification !== 'undefined' && Notification.permission === 'granted') {
            new Notification('Rappel Bookly (30 min)', { body: msg, icon: '/pwa-192x192.png' });
          }
          await setDoc(doc(db, 'notifications', `rem30_${bk.id}`), {
            recipientUid: user.uid,
            type: 'reminder_30m',
            title: 'Rappel de rendez-vous (dans 30 min)',
            message: msg.slice(0, 400),
            read: false,
            createdAt: new Date().toISOString(),
          }).catch(() => {});
          await updateDoc(doc(db, 'bookings', bk.id), {
            reminderSent30m: true,
            updatedAt: new Date().toISOString(),
          }).catch(() => {});
        }
      }
    };

    checkReminders();
    const timer = window.setInterval(checkReminders, 60000);
    return () => window.clearInterval(timer);
  }, [user?.uid, clientBookings, showToast]);

  const handleSignIn = async () => {
    setAuthError(null);
    try {
      await signInWithPopup(auth, googleProvider);
      showToast('Connexion réussie. Bienvenue sur Bookly !');
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Connexion annulée.');
    }
  };

  const handleSignOut = async () => {
    await signOut(auth);
    setView({ page: 'home' });
    showToast('Vous êtes déconnecté.');
  };

  const navigate = (next: AppView) => {
    window.scrollTo({ top: 0, behavior: 'smooth' });
    setView(next);
  };

  const ownedSalon = salons.find((s) => user && s.ownerId === user.uid) || null;
  const activeSalon = view.page === 'salon' ? salons.find((s) => s.id === view.salonId) || null : null;

  const handleRefreshAll = async () => {
    await loadPublicData();
    if (isAdmin) await loadAdminLists();
    await refreshUserBookings();
  };

  const handleToggleFavorite = async (salonId: string) => {
    if (!user) {
      handleSignIn();
      return;
    }
    const nextIds = await toggleFavoriteSalon(user.uid, user.favoriteSalonIds || [], salonId);
    setUser({ ...user, favoriteSalonIds: nextIds });
    showToast(nextIds.includes(salonId) ? 'Salon ajouté à vos favoris.' : 'Salon retiré de vos favoris.');
  };

  const updateEval = evaluateAppUpdateStatus(installedVersion, releaseConfig);
  const mustBlockForUpdate = updateEval.blockingActive && !isAdmin;

  if (!authReady) {
    return (
      <div className="min-h-screen bg-[#0B0714] flex flex-col items-center justify-center gap-4">
        <BooklyLogo variant="light" size="lg" />
        <p className="text-xs text-white/60">Chargement de Bookly...</p>
      </div>
    );
  }

  // Mandatory update screen (never locks out verified Super Admin so rollback is always accessible)
  if (mustBlockForUpdate) {
    return (
      <ForceUpdateScreen
        installedVersion={installedVersion}
        releaseConfig={releaseConfig}
        checking={checkingVersion}
        onRetryCheck={checkServerAppVersion}
      />
    );
  }

  // Dedicated workspace layouts (Client, Salon, Super Admin)
  if (view.page === 'client') {
    if (!user) {
      return (
        <AuthGateCard
          title="Espace Client Bookly"
          description="Connectez-vous pour retrouver vos réservations, vos tickets QR code, vos points de fidélité et vos rappels."
          onSignIn={handleSignIn}
          onBack={() => navigate({ page: 'home' })}
          integrationsConfig={integrationsConfig}
        />
      );
    }
    return (
      <BooklyCallProvider user={user} ownedSalonId={ownedSalon?.id}>
        <ClientDashboard
          user={user}
          bookings={clientBookings}
          salons={salons}
          notifications={notifications}
          ads={ads}
          onNavigate={navigate}
          onUserUpdated={setUser}
          onToggleFavorite={handleToggleFavorite}
          onBookingsChanged={refreshUserBookings}
        />
        <PartnerAdBanner position="bottom" pageKey="client" config={integrationsConfig} />
        <OfflineIndicator />
      </BooklyCallProvider>
    );
  }

  if (view.page === 'salon_dashboard') {
    if (!user) {
      return (
        <AuthGateCard
          title="Espace Professionnel Bookly"
          description="Connectez-vous pour créer ou gérer votre salon, vos horaires, votre équipe, vos services et vos réservations."
          onSignIn={handleSignIn}
          onBack={() => navigate({ page: 'home' })}
          integrationsConfig={integrationsConfig}
        />
      );
    }
    return (
      <BooklyCallProvider user={user} ownedSalonId={ownedSalon?.id}>
        <SalonDashboard
          user={user}
          salon={ownedSalon}
          bookings={salonBookings}
          ads={ads}
          platformConfig={platformConfig}
          onNavigate={navigate}
          onSalonCreatedOrUpdated={handleRefreshAll}
          onBookingsChanged={refreshUserBookings}
        />
        <PartnerAdBanner position="bottom" pageKey="salon_dashboard" config={integrationsConfig} />
        <OfflineIndicator />
      </BooklyCallProvider>
    );
  }

  if (view.page === 'admin') {
    if (!user || !isAdmin) {
      return (
        <AuthGateCard
          title="Administration Bookly"
          description="Cet espace est strictement réservé au Super Administrateur vérifié de Bookly."
          onSignIn={!user ? handleSignIn : undefined}
          onBack={() => navigate({ page: 'home' })}
          restricted={Boolean(user && !isAdmin)}
          integrationsConfig={integrationsConfig}
        />
      );
    }
    return (
      <BooklyCallProvider user={user} ownedSalonId={ownedSalon?.id}>
        <IntegrationsHeadManager config={integrationsConfig} isPublicRoute={false} />
        <SuperAdminDashboard
          admin={user}
          salons={salons}
          ads={ads}
          platformConfig={platformConfig}
          integrationsConfig={integrationsConfig}
          releaseConfig={releaseConfig}
          onNavigate={navigate}
          onRefreshAll={handleRefreshAll}
        />
        <PartnerAdBanner position="bottom" pageKey="admin" config={integrationsConfig} />
        <OfflineIndicator />
      </BooklyCallProvider>
    );
  }

  // Public site layout (Accueil, Découvrir, Profil Salon, À propos, Contact)
  return (
    <BooklyCallProvider user={user} ownedSalonId={ownedSalon?.id}>
    <div className="min-h-screen flex flex-col bg-white">
      <PublicHeader
        view={view}
        user={user}
        isAdmin={isAdmin}
        hasSalon={Boolean(ownedSalon)}
        variant={view.page === 'home' || view.page === 'discover' ? 'hero' : 'solid'}
        onNavigate={navigate}
        onSignIn={handleSignIn}
        onSignOut={handleSignOut}
        onOpenDownload={() => setDownloadModalOpen(true)}
      />

      {authError && (
        <div className="bg-rose-50 border-b border-rose-200 px-4 py-2 text-center text-xs text-rose-700">
          {authError}
        </div>
      )}

      <PartnerAdBanner
        position="top"
        pageKey={view.page === 'salon' ? `salon-${view.salonId}` : view.page}
        config={integrationsConfig}
      />

      <main className="flex-1">
        {view.page === 'home' && (
          <HomePage
            salons={salons}
            ads={ads}
            platformConfig={platformConfig}
            isAdmin={isAdmin}
            onNavigate={navigate}
          />
        )}
        {view.page === 'discover' && (
          <DiscoverPage
            salons={salons}
            ads={ads}
            user={user}
            onToggleFavorite={handleToggleFavorite}
            onNavigate={navigate}
          />
        )}
        {view.page === 'salon' &&
          (activeSalon && (isSalonPubliclyVisible(activeSalon) || isAdmin || (user && activeSalon.ownerId === user.uid)) ? (
            <SalonProfilePage
              salon={activeSalon}
              ads={ads}
              user={user}
              onNavigate={navigate}
              onRequireSignIn={handleSignIn}
              onToggleFavorite={handleToggleFavorite}
              onBookingCreated={() => {
                refreshUserBookings();
                showToast('Réservation confirmée ! Votre ticket QR code est prêt.');
              }}
            />
          ) : (
            <div className="max-w-xl mx-auto px-4 py-24 text-center">
              <h1 className="font-display font-bold text-2xl text-[#120D1F]">Salon introuvable</h1>
              <p className="text-sm text-[#5E5475] mt-2">
                Ce salon n’est plus disponible ou le lien est incorrect.
              </p>
              <button
                type="button"
                onClick={() => navigate({ page: 'discover' })}
                className="mt-5 rounded-xl bg-[#6D28D9] text-white px-5 py-2.5 text-sm font-semibold cursor-pointer"
              >
                Découvrir les salons
              </button>
            </div>
          ))}
        {view.page === 'about' && <AboutPage onNavigate={navigate} />}
        {view.page === 'contact' && <ContactPage />}
      </main>

      <PartnerAdBanner
        position="bottom"
        pageKey={view.page === 'salon' ? `salon-${view.salonId}` : view.page}
        config={integrationsConfig}
      />
      <PublicFooter onNavigate={navigate} />
      <IntegrationsHeadManager config={integrationsConfig} isPublicRoute />
      <DownloadAppModal
        open={downloadModalOpen}
        onClose={() => setDownloadModalOpen(false)}
        releaseConfig={releaseConfig}
      />
      <OfflineIndicator />

      {toast && (
        <div className="fixed bottom-5 right-5 z-50 max-w-sm rounded-2xl bg-[#0B0714] border border-[#7C3AED]/50 text-white px-4 py-3 text-xs font-medium shadow-2xl flex items-center gap-2.5">
          <Sparkles className="w-4 h-4 text-[#A78BFA] shrink-0" />
          <span>{toast}</span>
        </div>
      )}
    </div>
    </BooklyCallProvider>
  );
}

const AuthGateCard: React.FC<{
  title: string;
  description: string;
  restricted?: boolean;
  onSignIn?: () => void;
  onBack: () => void;
  integrationsConfig: IntegrationsConfig;
}> = ({ title, description, restricted = false, onSignIn, onBack, integrationsConfig }) => (
  <div className="min-h-screen bg-[#0B0714] flex flex-col">
    <div className="flex-1 flex items-center justify-center p-4">
      <div className="w-full max-w-md rounded-3xl bg-white p-8 text-center shadow-2xl">
        <div className="flex justify-center mb-5">
          <BooklyLogo variant="dark" size="lg" />
        </div>
        <h1 className="font-display font-extrabold text-2xl text-[#120D1F]">{title}</h1>
        <p className="text-sm text-[#5E5475] mt-2 leading-relaxed">{description}</p>
        {restricted ? (
          <p className="mt-4 rounded-xl bg-rose-50 border border-rose-200 px-4 py-3 text-xs font-medium text-rose-700">
            Votre compte actuel ne dispose pas des privilèges Super Administrateur.
          </p>
        ) : onSignIn ? (
          <button
            type="button"
            onClick={onSignIn}
            className="mt-6 w-full rounded-xl bg-[#7C3AED] hover:bg-[#6D28D9] text-white font-semibold py-3.5 text-sm transition-colors cursor-pointer"
          >
            Continuer avec Google
          </button>
        ) : null}
        <button
          type="button"
          onClick={onBack}
          className="mt-3 w-full rounded-xl border border-[#E8E5F2] hover:bg-[#F5F3FF] text-[#4A4260] font-semibold py-2.5 text-sm transition-colors cursor-pointer"
        >
          Retour à l’accueil
        </button>
      </div>
    </div>
    <PartnerAdBanner position="bottom" pageKey="auth" config={integrationsConfig} />
  </div>
);

export default function App() {
  return (
    <ErrorBoundary>
      <BooklyApp />
    </ErrorBoundary>
  );
}
