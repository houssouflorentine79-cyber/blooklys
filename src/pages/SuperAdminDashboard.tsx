import React, { useEffect, useMemo, useState } from 'react';
import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  Activity,
  ArrowLeft,
  BadgeCheck,
  Calendar,
  Check,
  Code2,
  CreditCard,
  Download,
  Home,
  Megaphone,
  Plus,
  Settings,
  Shield,
  Store,
  Trash2,
  TrendingUp,
  Users,
  Database,
  Flag,
  Headphones,
  KeyRound,
  RefreshCw,
  RotateCcw,
  Smartphone,
  Zap,
} from 'lucide-react';
import { db, getAppCheckStatus, testConnection } from '../lib/firebase';
import {
  DEFAULT_VOICE_CONFIG,
  deleteSalonAndSubcollections,
  deleteTestSalons,
  exportCsv,
  logAdminAction,
  TEST_SALON_IDS,
} from '../lib/booklyService';
import type {
  AdPage,
  AdPlacement,
  Advertisement,
  AppView,
  AuditLog,
  AutomationJob,
  Booking,
  CustomMetaTag,
  IntegrationsConfig,
  PartnerAdNetworkId,
  PaymentRecord,
  PlatformConfig,
  Salon,
  SalonReport,
  UserProfile,
  VoiceCallRecord,
  VoiceGlobalConfig,
} from '../types/bookly';
import { BooklyLogo } from '../components/BooklyLogo';
import { BooklyVoicePanel } from '../components/BooklyVoicePanel';
import { BooklyCallPanel, type CallContactOption } from '../components/BooklyCallPanel';
import { AdminReleaseManager } from '../components/AdminReleaseManager';
import { clearAdErrorLogs, getAdErrorLogs, type AdErrorLogEntry } from '../components/HilltopBanner';
import type { AppReleaseConfig } from '../lib/appVersion';
import { evaluateSalonCompleteness, getRecoveryDaysRemaining } from '../lib/salonProfile';

interface SuperAdminDashboardProps {
  admin: UserProfile;
  salons: Salon[];
  ads: Advertisement[];
  platformConfig: PlatformConfig;
  integrationsConfig: IntegrationsConfig;
  releaseConfig: AppReleaseConfig;
  onNavigate: (view: AppView) => void;
  onRefreshAll: () => void;
}

interface B2StorageMeta {
  bucketName: string;
  region: string;
  endpoint: string;
  quotaGb: number;
  maskedKeyId: string | null;
  maskedAppKey: string | null;
  verified: boolean;
  fileCount: number | null;
  usedBytes: number | null;
  lastLatencyMs: number | null;
  lastTestStatus: 'OK' | 'ERREUR' | null;
  lastTestAt: string | null;
  updatedAt?: string;
  updatedBy?: string;
}

type AdminTab =
  | 'overview'
  | 'salons'
  | 'users'
  | 'bookings'
  | 'voice'
  | 'automations'
  | 'ads'
  | 'integrations'
  | 'payments'
  | 'phases'
  | 'releases'
  | 'activity'
  | 'config';

const ALL_AD_PAGES: Array<{ id: AdPage; label: string }> = [
  { id: 'home', label: 'Accueil' },
  { id: 'discover', label: 'Découvrir' },
  { id: 'salon_profile', label: 'Profil Salon' },
  { id: 'client_dashboard', label: 'Espace Client' },
  { id: 'salon_dashboard', label: 'Espace Salon' },
];

export const SuperAdminDashboard: React.FC<SuperAdminDashboardProps> = ({
  admin,
  salons,
  ads,
  platformConfig,
  integrationsConfig,
  releaseConfig,
  onNavigate,
  onRefreshAll,
}) => {
  const [tab, setTab] = useState<AdminTab>('overview');
  const [usersList, setUsersList] = useState<UserProfile[]>([]);
  const [bookingsList, setBookingsList] = useState<Booking[]>([]);
  const [paymentsList, setPaymentsList] = useState<PaymentRecord[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLog[]>([]);
  const [voiceConfig, setVoiceConfig] = useState<VoiceGlobalConfig>(DEFAULT_VOICE_CONFIG);
  const [voiceCalls, setVoiceCalls] = useState<VoiceCallRecord[]>([]);
  const [automationJobs, setAutomationJobs] = useState<AutomationJob[]>([]);
  const [reportsList, setReportsList] = useState<SalonReport[]>([]);
  const [voiceSaving, setVoiceSaving] = useState(false);
  const [voiceMsg, setVoiceMsg] = useState<string | null>(null);
  const [voiceErr, setVoiceErr] = useState<string | null>(null);
  const [voiceTestingCall, setVoiceTestingCall] = useState(false);
  const [b2Status, setB2Status] = useState<{
    configured: boolean;
    b2Configured?: boolean;
    r2Configured?: boolean;
    missingVars?: string[];
    bucketName?: string | null;
    region?: string | null;
    endpoint?: string | null;
    maskedKeyId?: string | null;
    maskedAppKey?: string | null;
  } | null>(null);
  const [b2Meta, setB2Meta] = useState<B2StorageMeta>({
    bucketName: '',
    region: '',
    endpoint: '',
    quotaGb: 10,
    maskedKeyId: null,
    maskedAppKey: null,
    verified: false,
    fileCount: null,
    usedBytes: null,
    lastLatencyMs: null,
    lastTestStatus: null,
    lastTestAt: null,
  });
  const [b2BucketInput, setB2BucketInput] = useState('');
  const [b2RegionInput, setB2RegionInput] = useState('');
  const [b2EndpointInput, setB2EndpointInput] = useState('');
  const [b2QuotaInput, setB2QuotaInput] = useState('10');
  const [b2KeyIdInput, setB2KeyIdInput] = useState('');
  const [b2AppKeyInput, setB2AppKeyInput] = useState('');
  const [showB2Form, setShowB2Form] = useState(false);
  const [b2Verifying, setB2Verifying] = useState<'full' | 'key_only' | 'save' | null>(null);
  const [b2Error, setB2Error] = useState<string | null>(null);
  const [b2Message, setB2Message] = useState<string | null>(null);
  const [stripeStatus, setStripeStatus] = useState<{ configured: boolean; webhookConfigured: boolean } | null>(null);
  const [testingStorage, setTestingStorage] = useState(false);
  const [storageTestResults, setStorageTestResults] = useState<Array<{ label: string; status: 'ok' | 'pending' | 'error'; detail: string }> | null>(null);
  const [storageTestedAt, setStorageTestedAt] = useState<string | null>(null);
  const [seeding, setSeeding] = useState(false);
  const [expandedSalonId, setExpandedSalonId] = useState<string | null>(null);

  // Ad Creation State
  const [adTitle, setAdTitle] = useState('');
  const [adSponsor, setAdSponsor] = useState('');
  const [adDesc, setAdDesc] = useState('');
  const [adType, setAdType] = useState<Advertisement['adType']>('banner');
  const [adNetwork, setAdNetwork] = useState<Advertisement['network']>('direct');
  const [adImage, setAdImage] = useState('');
  const [adTarget, setAdTarget] = useState('');
  const [adEmbed, setAdEmbed] = useState('');
  const [adPlacement, setAdPlacement] = useState<AdPlacement>('top_banner');
  const [adPages, setAdPages] = useState<AdPage[]>(['home', 'discover']);
  const [adStart, setAdStart] = useState('');
  const [adEnd, setAdEnd] = useState('');
  const [adError, setAdError] = useState<string | null>(null);

  // Integrations & Codes State (persisted to Firestore /config/integrations — no redeploy needed)
  const [gscCode, setGscCode] = useState(integrationsConfig.gscVerificationCode || '');
  const [gscEnabled, setGscEnabled] = useState(Boolean(integrationsConfig.gscEnabled));
  const [ga4Id, setGa4Id] = useState(integrationsConfig.ga4MeasurementId || '');
  const [ga4Enabled, setGa4Enabled] = useState(Boolean(integrationsConfig.ga4Enabled));
  const [metaPixelId, setMetaPixelId] = useState(integrationsConfig.metaPixelId || '');
  const [metaPixelEnabled, setMetaPixelEnabled] = useState(Boolean(integrationsConfig.metaPixelEnabled));
  const [hilltopCode, setHilltopCode] = useState(integrationsConfig.hilltopVerificationCode || '');
  const [hilltopEnabled, setHilltopEnabled] = useState(Boolean(integrationsConfig.hilltopEnabled));
  const [monetagCode, setMonetagCode] = useState(integrationsConfig.monetagVerificationCode || '');
  const [monetagZoneId, setMonetagZoneId] = useState(integrationsConfig.monetagZoneId || '');
  const [monetagEnabled, setMonetagEnabled] = useState(Boolean(integrationsConfig.monetagEnabled));
  const [adsEnabled, setAdsEnabled] = useState(integrationsConfig.adsEnabled !== false);
  const [adRotationSeconds, setAdRotationSeconds] = useState(String(integrationsConfig.adRotationSeconds ?? 30));
  const [adTopBannerEnabled, setAdTopBannerEnabled] = useState(integrationsConfig.adTopBannerEnabled !== false);
  const [adBottomBannerEnabled, setAdBottomBannerEnabled] = useState(integrationsConfig.adBottomBannerEnabled !== false);
  const [adActiveNetworks, setAdActiveNetworks] = useState<PartnerAdNetworkId[]>(
    integrationsConfig.adActiveNetworks && integrationsConfig.adActiveNetworks.length > 0
      ? integrationsConfig.adActiveNetworks
      : ['hilltopads', 'bauval', 'monetag'],
  );
  const [adErrorLogs, setAdErrorLogs] = useState<AdErrorLogEntry[]>(() => getAdErrorLogs());
  const [confirmDeleteSalonId, setConfirmDeleteSalonId] = useState<string | null>(null);
  const [consentBannerEnabled, setConsentBannerEnabled] = useState(
    integrationsConfig.consentBannerEnabled !== false,
  );
  const [customTags, setCustomTags] = useState<CustomMetaTag[]>(integrationsConfig.customMetaTags || []);
  const [newTagName, setNewTagName] = useState('');
  const [newTagContent, setNewTagContent] = useState('');
  const [intSaving, setIntSaving] = useState(false);
  const [intError, setIntError] = useState<string | null>(null);
  const [intSavedMsg, setIntSavedMsg] = useState('');
  const [gscHeadPresent, setGscHeadPresent] = useState(false);

  // Phase control state
  const [phase2Date, setPhase2Date] = useState(platformConfig.phase2Date || '');
  const [subPrice, setSubPrice] = useState(String(platformConfig.subscriptionPriceEur || 15));
  const [trialDays, setTrialDays] = useState(String(platformConfig.trialDays || 30));

  useEffect(() => {
    setGscCode(integrationsConfig.gscVerificationCode || '');
    setGscEnabled(Boolean(integrationsConfig.gscEnabled));
    setGa4Id(integrationsConfig.ga4MeasurementId || '');
    setGa4Enabled(Boolean(integrationsConfig.ga4Enabled));
    setMetaPixelId(integrationsConfig.metaPixelId || '');
    setMetaPixelEnabled(Boolean(integrationsConfig.metaPixelEnabled));
    setHilltopCode(integrationsConfig.hilltopVerificationCode || '');
    setHilltopEnabled(Boolean(integrationsConfig.hilltopEnabled));
    setMonetagCode(integrationsConfig.monetagVerificationCode || '');
    setMonetagZoneId(integrationsConfig.monetagZoneId || '');
    setMonetagEnabled(Boolean(integrationsConfig.monetagEnabled));
    setAdsEnabled(integrationsConfig.adsEnabled !== false);
    setAdRotationSeconds(String(integrationsConfig.adRotationSeconds ?? 30));
    setAdTopBannerEnabled(integrationsConfig.adTopBannerEnabled !== false);
    setAdBottomBannerEnabled(integrationsConfig.adBottomBannerEnabled !== false);
    setAdActiveNetworks(
      integrationsConfig.adActiveNetworks && integrationsConfig.adActiveNetworks.length > 0
        ? integrationsConfig.adActiveNetworks
        : ['hilltopads', 'bauval', 'monetag'],
    );
    setConsentBannerEnabled(integrationsConfig.consentBannerEnabled !== false);
    setCustomTags(integrationsConfig.customMetaTags || []);
  }, [integrationsConfig]);

  useEffect(() => {
    const checkHead = () => {
      const el = document.head.querySelector('meta[name="google-site-verification"]');
      setGscHeadPresent(Boolean(el && el.getAttribute('content')));
    };
    const timer = window.setTimeout(checkHead, 200);
    return () => window.clearTimeout(timer);
  }, [integrationsConfig, tab]);

  useEffect(() => {
    Promise.all([
      getDocs(collection(db, 'users')),
      getDocs(collection(db, 'bookings')),
      getDocs(collection(db, 'payments')),
      getDocs(collection(db, 'auditLogs')),
      getDocs(queryOrCollection('voiceCalls')),
      getDocs(queryOrCollection('automationJobs')),
      getDocs(queryOrCollection('reports')),
      fetch('/api/storage/status').then((r) => r.json()).catch(() => null),
      fetch('/api/payments/status').then((r) => r.json()).catch(() => null),
      getDoc(doc(db, 'config', 'storage')).catch(() => null),
      getDoc(doc(db, 'config', 'voice')).catch(() => null),
    ]).then(([uSnap, bSnap, pSnap, lSnap, vcSnap, ajSnap, rpSnap, b2, strp, storageSnap, voiceSnap]) => {
      setUsersList(uSnap.docs.map((d) => ({ ...(d.data() as UserProfile) })));
      setBookingsList(bSnap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Booking, 'id'>) })));
      setPaymentsList(pSnap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<PaymentRecord, 'id'>) })));
      setAuditLogs(
        lSnap.docs
          .map((d) => ({ id: d.id, ...(d.data() as Omit<AuditLog, 'id'>) }))
          .sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || '')),
      );
      setVoiceCalls(
        vcSnap.docs
          .map((d) => ({ id: d.id, ...(d.data() as Omit<VoiceCallRecord, 'id'>) }))
          .sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || '')),
      );
      setAutomationJobs(
        ajSnap.docs
          .map((d) => ({ id: d.id, ...(d.data() as Omit<AutomationJob, 'id'>) }))
          .sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || '')),
      );
      setReportsList(
        rpSnap.docs
          .map((d) => ({ id: d.id, ...(d.data() as Omit<SalonReport, 'id'>) }))
          .sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || '')),
      );
      if (voiceSnap && voiceSnap.exists()) {
        setVoiceConfig({ ...DEFAULT_VOICE_CONFIG, ...(voiceSnap.data() as Partial<VoiceGlobalConfig>) });
      }
      if (b2) setB2Status(b2);
      if (strp) setStripeStatus(strp);

      const saved = storageSnap && storageSnap.exists() ? (storageSnap.data() as Partial<B2StorageMeta>) : null;
      const mergedBucket = saved?.bucketName || b2?.bucketName || '';
      const mergedRegion = saved?.region || b2?.region || '';
      const mergedEndpoint = saved?.endpoint || b2?.endpoint || '';
      const mergedQuota = typeof saved?.quotaGb === 'number' && saved.quotaGb > 0 ? saved.quotaGb : 10;

      setB2Meta({
        bucketName: mergedBucket,
        region: mergedRegion,
        endpoint: mergedEndpoint,
        quotaGb: mergedQuota,
        maskedKeyId: saved?.maskedKeyId ?? b2?.maskedKeyId ?? null,
        maskedAppKey: saved?.maskedAppKey ?? b2?.maskedAppKey ?? null,
        verified: Boolean(saved?.verified),
        fileCount: typeof saved?.fileCount === 'number' ? saved.fileCount : null,
        usedBytes: typeof saved?.usedBytes === 'number' ? saved.usedBytes : null,
        lastLatencyMs: typeof saved?.lastLatencyMs === 'number' ? saved.lastLatencyMs : null,
        lastTestStatus: saved?.lastTestStatus === 'OK' || saved?.lastTestStatus === 'ERREUR' ? saved.lastTestStatus : null,
        lastTestAt: saved?.lastTestAt ?? null,
      });
      setB2BucketInput(mergedBucket);
      setB2RegionInput(mergedRegion);
      setB2EndpointInput(mergedEndpoint);
      setB2QuotaInput(String(mergedQuota));
      if (!mergedBucket && !b2?.b2Configured) {
        setShowB2Form(true);
      }
    });
  }, []);

  function queryOrCollection(col: string) {
    return collection(db, col);
  }

  const stats = useMemo(() => {
    const today = new Date().toISOString().slice(0, 10);
    const month = today.slice(0, 7);
    const activeSalons = salons.filter((s) => s.status === 'active' || s.status === 'trial').length;
    const suspendedSalons = salons.filter((s) => s.status === 'suspended').length;
    const todayBookings = bookingsList.filter((b) => b.date === today).length;
    const monthBookings = bookingsList.filter((b) => b.date.startsWith(month)).length;
    const cancelled = bookingsList.filter((b) => b.status === 'cancelled').length;
    const cancelRate = bookingsList.length > 0 ? Math.round((cancelled / bookingsList.length) * 100) : 0;
    const collectedRevenue = paymentsList
      .filter((p) => p.status === 'succeeded')
      .reduce((acc, p) => acc + p.amountEur, 0);
    const pendingPayments = paymentsList.filter((p) => p.status === 'pending').length;

    // Real 14-day booking growth chart
    const barData: Array<{ day: string; total: number }> = [];
    for (let i = 13; i >= 0; i--) {
      const d = new Date();
      d.setDate(d.getDate() - i);
      const iso = d.toISOString().slice(0, 10);
      barData.push({
        day: `${d.getDate()}/${d.getMonth() + 1}`,
        total: bookingsList.filter((b) => b.date === iso || (b.createdAt || '').slice(0, 10) === iso).length,
      });
    }

    return {
      totalSalons: salons.length,
      activeSalons,
      suspendedSalons,
      totalClients: usersList.length,
      totalBookings: bookingsList.length,
      todayBookings,
      monthBookings,
      cancelRate,
      collectedRevenue,
      pendingPayments,
      barData,
    };
  }, [salons, usersList, bookingsList, paymentsList]);

  const salonAnalyticsMap = useMemo(() => {
    const map = new Map<
      string,
      { total: number; revenue: number; clients: number; cancelRate: number; topService: string }
    >();
    salons.forEach((s) => {
      const sBooks = bookingsList.filter((b) => b.salonId === s.id);
      const valid = sBooks.filter((b) => b.status === 'confirmed' || b.status === 'completed');
      const cancelled = sBooks.filter((b) => b.status === 'cancelled' || b.status === 'staff_unavailable').length;
      const revenue = valid.reduce((acc, b) => acc + (Number(b.priceEur) || 0), 0);
      const clients = new Set(sBooks.map((b) => b.clientId)).size;
      const srvCount = new Map<string, number>();
      valid.forEach((b) => srvCount.set(b.serviceName, (srvCount.get(b.serviceName) || 0) + 1));
      const topService = Array.from(srvCount.entries()).sort((a, b) => b[1] - a[1])[0]?.[0] || '—';
      map.set(s.id, {
        total: sBooks.length,
        revenue,
        clients,
        cancelRate: sBooks.length > 0 ? Math.round((cancelled / sBooks.length) * 100) : 0,
        topService,
      });
    });
    return map;
  }, [salons, bookingsList]);

  const handleToggleSalonStatus = async (salon: Salon) => {
    const nextStatus = salon.status === 'suspended' ? 'active' : 'suspended';
    await updateDoc(doc(db, 'salons', salon.id), {
      status: nextStatus,
      updatedAt: new Date().toISOString(),
    });
    await logAdminAction(admin.uid, admin.email, 'salon_status', `Salon ${salon.name} passé à ${nextStatus}`);
    onRefreshAll();
  };

  const handleToggleVerifySalon = async (salon: Salon) => {
    const next = !salon.verified;
    await updateDoc(doc(db, 'salons', salon.id), { verified: next, updatedAt: new Date().toISOString() });
    await logAdminAction(admin.uid, admin.email, 'salon_verify', `Badge vérifié ${next ? 'ajouté' : 'retiré'} pour ${salon.name}`);
    onRefreshAll();
  };

  const handleSwitchPhase = async (phase: 1 | 2) => {
    const payload: PlatformConfig = {
      phase,
      phase2Date: phase2Date.trim(),
      subscriptionPriceEur: Math.max(0, Number(subPrice) || 15),
      subscriptionMonths: 3,
      trialDays: Math.max(0, Number(trialDays) || 30),
      updatedAt: new Date().toISOString(),
      updatedBy: admin.uid,
    };
    await setDoc(doc(db, 'config', 'platform'), payload);
    await logAdminAction(admin.uid, admin.email, 'phase_switch', `Plateforme basculée en Phase ${phase}`);
    onRefreshAll();
  };

  const handleCreateAd = async (e: React.FormEvent) => {
    e.preventDefault();
    setAdError(null);
    if (!adTitle.trim() || !adSponsor.trim()) return;

    // Server-side safety verification before saving
    const checkRes = await fetch('/api/ads/sanitize-check', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        targetUrl: adTarget.trim(),
        imageUrl: adImage.trim(),
        network: adNetwork,
        embedCode: adEmbed.trim(),
      }),
    });
    const check = await checkRes.json();
    if (!check.ok) {
      setAdError((check.errors || ['Configuration invalide.']).join(' '));
      return;
    }

    await addDoc(collection(db, 'ads'), {
      title: adTitle.trim().slice(0, 140),
      description: adDesc.trim().slice(0, 300),
      sponsorName: adSponsor.trim().slice(0, 80),
      adType,
      network: adNetwork,
      imageUrl: adImage.trim().slice(0, 500),
      targetUrl: adTarget.trim().slice(0, 500),
      safeEmbedCode: adEmbed.trim().slice(0, 8000),
      pages: adPages,
      placement: adPlacement,
      active: true,
      startDate: adStart,
      endDate: adEnd,
      impressions: 0,
      clicks: 0,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    });
    await logAdminAction(admin.uid, admin.email, 'ad_created', `Publicité ajoutée : ${adTitle}`);
    setAdTitle('');
    setAdSponsor('');
    setAdDesc('');
    setAdImage('');
    setAdTarget('');
    setAdEmbed('');
    onRefreshAll();
  };

  const handleToggleAd = async (ad: Advertisement) => {
    await updateDoc(doc(db, 'ads', ad.id), { active: !ad.active, updatedAt: new Date().toISOString() });
    onRefreshAll();
  };

  const handleDeleteAd = async (adId: string) => {
    await deleteDoc(doc(db, 'ads', adId));
    onRefreshAll();
  };

  const toggleAdPage = (p: AdPage) => {
    setAdPages((prev) => (prev.includes(p) ? prev.filter((x) => x !== p) : [...prev, p]));
  };

  const hasTestSalons = salons.some((s) =>
    (TEST_SALON_IDS as readonly string[]).includes(s.id),
  );

  const handleDeleteTestSalons = async () => {
    setSeeding(true);
    try {
      const count = await deleteTestSalons();
      await logAdminAction(
        admin.uid,
        admin.email,
        'delete_test_salons',
        `${count} salon(s) test supprimé(s)`,
      );
      onRefreshAll();
    } finally {
      setSeeding(false);
    }
  };

  const handleDeleteSalon = async (salon: Salon) => {
    await deleteSalonAndSubcollections(salon.id);
    await logAdminAction(admin.uid, admin.email, 'salon_deleted', `Salon supprimé : ${salon.name}`);
    setConfirmDeleteSalonId(null);
    onRefreshAll();
  };

  const handleTestStorage = async () => {
    setTestingStorage(true);
    const results: Array<{ label: string; status: 'ok' | 'pending' | 'error'; detail: string }> = [];
    try {
      // 1. Live Firestore connection check (active storage for data + compressed photos)
      const fsOk = await testConnection();
      results.push({
        label: 'Firebase Firestore (données & photos compressées)',
        status: fsOk ? 'ok' : 'error',
        detail: fsOk
          ? 'Connexion serveur vérifiée : les photos de profil, logos et couvertures s’enregistrent bien.'
          : 'Impossible de joindre Firestore. Vérifiez votre connexion Internet.',
      });

      // 2. Live backend storage status check (B2 / Cloudflare R2)
      try {
        const res = await fetch('/api/storage/status');
        const data = await res.json();
        setB2Status(data);
        results.push({
          label: 'Cloudflare R2 (optionnel)',
          status: data.r2Configured ? 'ok' : 'pending',
          detail: data.r2Configured
            ? 'Binding BOOKLY_MEDIA actif sur Cloudflare.'
            : 'Non activé (optionnel). Activez r2_buckets dans wrangler.jsonc si vous souhaitez stocker les médias sur R2.',
        });
        results.push({
          label: 'Backlabz / Backblaze B2',
          status: data.b2Configured || (data.configured && !data.r2Configured) ? 'ok' : 'pending',
          detail:
            data.b2Configured || (data.configured && !data.r2Configured)
              ? `Connecté au bucket « ${data.bucketName || 'B2'} ».`
              : `En attente des variables serveur : ${(data.missingVars || []).join(', ') || 'B2_*'}.`,
        });
      } catch {
        results.push({
          label: 'API Stockage (/api/storage/status)',
          status: 'error',
          detail: 'La route serveur /api/storage/status n’a pas répondu.',
        });
      }

      // 3. Live upload validation endpoint check
      try {
        const valRes = await fetch('/api/media/validate-upload', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            filename: 'bookly-storage-test.jpg',
            contentType: 'image/jpeg',
            sizeBytes: 102400,
            folder: 'logos',
          }),
        });
        const valData = await valRes.json();
        results.push({
          label: 'Validation de téléversement (/api/media/validate-upload)',
          status: valRes.ok && valData.ok ? 'ok' : 'error',
          detail: valData.message || (valRes.ok ? 'Pipeline de validation opérationnel.' : 'Échec de validation.'),
        });
      } catch {
        results.push({
          label: 'Validation de téléversement (/api/media/validate-upload)',
          status: 'error',
          detail: 'Route de validation injoignable.',
        });
      }

      setStorageTestResults(results);
      setStorageTestedAt(new Date().toLocaleTimeString('fr-FR'));
    } finally {
      setTestingStorage(false);
    }
  };

  const validateB2Metadata = ():
    | { error: string }
    | { bucketName: string; region: string; endpoint: string; quotaGb: number } => {
    const bucketName = b2BucketInput.trim();
    const region = b2RegionInput.trim();
    const endpoint = b2EndpointInput.trim();
    const quotaGb = Number(b2QuotaInput);
    if (bucketName.length > 120) {
      return { error: 'Nom de bucket invalide (120 caractères max).' };
    }
    if (region.length > 60) {
      return { error: 'Région invalide (60 caractères max).' };
    }
    if (endpoint && !/^https?:\/\/.+/.test(endpoint)) {
      return { error: 'Endpoint invalide (doit commencer par https://, ex : https://s3.us-west-004.backblazeb2.com).' };
    }
    if (!Number.isFinite(quotaGb) || quotaGb <= 0 || quotaGb > 10000) {
      return { error: 'Quota invalide (doit être compris entre 0.1 et 10000 Go).' };
    }
    return { bucketName, region, endpoint, quotaGb };
  };

  const handleSaveB2Meta = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    setB2Error(null);
    setB2Message(null);
    const parsed = validateB2Metadata();
    if ('error' in parsed) {
      setB2Error(parsed.error);
      return;
    }
    setB2Verifying('save');
    try {
      const nextMeta: B2StorageMeta = {
        ...b2Meta,
        bucketName: parsed.bucketName,
        region: parsed.region,
        endpoint: parsed.endpoint,
        quotaGb: parsed.quotaGb,
        updatedAt: new Date().toISOString(),
        updatedBy: admin.uid,
      };
      await setDoc(doc(db, 'config', 'storage'), nextMeta);
      setB2Meta(nextMeta);
      await logAdminAction(
        admin.uid,
        admin.email,
        'storage_meta_updated',
        `Métadonnées Backblaze B2 enregistrées (${parsed.bucketName || 'non nommé'}) — aucune clé secrète stockée`,
      );
      setB2Message('Informations du bucket enregistrées (les clés secrètes ne sont jamais stockées dans Firestore).');
    } catch (err) {
      setB2Error(err instanceof Error ? err.message : 'Erreur lors de la sauvegarde.');
    } finally {
      setB2Verifying(null);
    }
  };

  const handleVerifyB2 = async (mode: 'full' | 'key_only') => {
    setB2Error(null);
    setB2Message(null);
    const parsed = validateB2Metadata();
    if ('error' in parsed) {
      setB2Error(parsed.error);
      return;
    }
    setB2Verifying(mode);
    try {
      const res = await fetch('/api/storage/b2/verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mode,
          bucketName: parsed.bucketName,
          region: parsed.region,
          endpoint: parsed.endpoint,
          keyId: b2KeyIdInput.trim() || undefined,
          applicationKey: b2AppKeyInput.trim() || undefined,
        }),
      });
      const data = await res.json();
      const nowIso = new Date().toISOString();
      const ok = Boolean(res.ok && data.ok);

      const nextMeta: B2StorageMeta = {
        bucketName: data.bucketName || parsed.bucketName || b2Meta.bucketName,
        region: data.region || parsed.region || b2Meta.region,
        endpoint: data.endpoint || parsed.endpoint || b2Meta.endpoint,
        quotaGb: parsed.quotaGb,
        maskedKeyId: data.maskedKeyId ?? b2Meta.maskedKeyId,
        maskedAppKey: data.maskedAppKey ?? b2Meta.maskedAppKey,
        verified: ok,
        fileCount:
          ok && typeof data.fileCount === 'number'
            ? data.fileCount
            : ok && mode === 'key_only'
              ? b2Meta.fileCount
              : b2Meta.fileCount,
        usedBytes:
          ok && typeof data.usedBytes === 'number'
            ? data.usedBytes
            : ok && mode === 'key_only'
              ? b2Meta.usedBytes
              : b2Meta.usedBytes,
        lastLatencyMs: typeof data.latencyMs === 'number' ? data.latencyMs : null,
        lastTestStatus: ok ? 'OK' : 'ERREUR',
        lastTestAt: nowIso,
        updatedAt: nowIso,
        updatedBy: admin.uid,
      };

      setB2Meta(nextMeta);
      if (nextMeta.bucketName && !parsed.bucketName) {
        setB2BucketInput(nextMeta.bucketName);
      }

      // Persist ONLY non-secret metadata to Firestore (raw keys never stored!)
      await setDoc(doc(db, 'config', 'storage'), nextMeta).catch(() => undefined);

      if (ok) {
        setB2KeyIdInput('');
        setB2AppKeyInput('');
        setB2Message(
          `${data.message || 'Vérification réussie.'} (${data.latencyMs ?? 0} ms)${
            data.usedServerEnv ? ' — vérifié via variables serveur.' : ' — clés temporaires effacées de la mémoire.'
          }`,
        );
        await logAdminAction(
          admin.uid,
          admin.email,
          'storage_b2_verified',
          `Backblaze B2 ${mode === 'key_only' ? 'clé vérifiée' : 'testé'} : OK (${data.latencyMs ?? 0} ms) — ${nextMeta.bucketName || 'bucket'}`,
        );
      } else {
        setB2Error(data.error || 'Échec de la vérification Backblaze B2.');
        if (!b2KeyIdInput.trim() && !b2Status?.b2Configured) {
          setShowB2Form(true);
        }
      }
    } catch (err) {
      setB2Error(err instanceof Error ? err.message : 'Route serveur /api/storage/b2/verify injoignable.');
    } finally {
      setB2Verifying(null);
    }
  };

  const handleAddCustomTag = () => {
    setIntError(null);
    const name = newTagName.trim();
    const content = newTagContent.trim();
    if (!/^[a-zA-Z0-9._:-]{1,64}$/.test(name)) {
      setIntError('Nom de balise meta invalide (lettres, chiffres, ".", "_", ":" ou "-" uniquement).');
      return;
    }
    if (!content || content.length > 240 || /[<>]/.test(content)) {
      setIntError('Contenu invalide (aucune balise HTML/script autorisée, max 240 caractères).');
      return;
    }
    if (customTags.length >= 15) {
      setIntError('Maximum 15 balises personnalisées.');
      return;
    }
    setCustomTags((prev) => [...prev, { name, content }]);
    setNewTagName('');
    setNewTagContent('');
  };

  const handleSaveIntegrations = async (e: React.FormEvent) => {
    e.preventDefault();
    setIntError(null);
    setIntSavedMsg('');

    const cleanGsc = gscCode.trim();
    const cleanGa4 = ga4Id.trim().toUpperCase();
    const cleanPixel = metaPixelId.trim();
    const cleanHilltop = hilltopCode.trim();
    const cleanMonetagCode = monetagCode.trim();
    const cleanMonetagZone = monetagZoneId.trim();

    if (cleanGsc && (cleanGsc.length > 200 || /[<>]/.test(cleanGsc))) {
      setIntError('Jeton Google Search Console invalide (collez uniquement la valeur de content="...").');
      return;
    }
    if (cleanGa4 && !/^G-[A-Z0-9]{4,20}$/.test(cleanGa4)) {
      setIntError('Identifiant Google Analytics GA4 invalide (format attendu : G-XXXXXXXXXX).');
      return;
    }
    if (cleanPixel && !/^[0-9]{6,25}$/.test(cleanPixel)) {
      setIntError('Identifiant Meta Pixel invalide (chiffres uniquement, ex : 123456789012345).');
      return;
    }
    if (cleanHilltop && (cleanHilltop.length > 200 || /[<>]/.test(cleanHilltop))) {
      setIntError('Jeton de vérification HilltopAds invalide (valeur content="..." uniquement).');
      return;
    }
    if (cleanMonetagCode && (cleanMonetagCode.length > 200 || /[<>]/.test(cleanMonetagCode))) {
      setIntError('Jeton de vérification Monetag invalide (valeur content="..." uniquement).');
      return;
    }
    if (cleanMonetagZone && !/^[0-9]{1,20}$/.test(cleanMonetagZone)) {
      setIntError('Zone ID Monetag invalide (chiffres uniquement, ex : 12563347).');
      return;
    }

    const cleanRotation = Math.max(10, Math.min(300, Math.round(Number(adRotationSeconds) || 30)));
    setAdRotationSeconds(String(cleanRotation));

    setIntSaving(true);
    try {
      const payload: IntegrationsConfig = {
        gscVerificationCode: cleanGsc,
        gscEnabled,
        ga4MeasurementId: cleanGa4,
        ga4Enabled,
        metaPixelId: cleanPixel,
        metaPixelEnabled,
        hilltopVerificationCode: cleanHilltop,
        hilltopEnabled,
        monetagVerificationCode: cleanMonetagCode,
        monetagZoneId: cleanMonetagZone,
        monetagEnabled,
        adsEnabled,
        adRotationSeconds: cleanRotation,
        adTopBannerEnabled,
        adBottomBannerEnabled,
        adActiveNetworks,
        consentBannerEnabled,
        customMetaTags: customTags.slice(0, 15),
        updatedAt: new Date().toISOString(),
        updatedBy: admin.uid,
      };
      await setDoc(doc(db, 'config', 'integrations'), payload);
      await logAdminAction(
        admin.uid,
        admin.email,
        'integrations_updated',
        `Intégrations mises à jour (GSC: ${gscEnabled ? 'ON' : 'OFF'}, Pubs: ${adsEnabled ? `${cleanRotation}s` : 'OFF'}, Régies: ${adActiveNetworks.join('/') || 'aucune'})`,
      );
      setIntSavedMsg('Configuration enregistrée et appliquée immédiatement sans redéploiement.');
      onRefreshAll();
    } catch (err) {
      setIntError(err instanceof Error ? err.message : 'Erreur lors de la sauvegarde.');
    } finally {
      setIntSaving(false);
    }
  };

  const handleSaveVoiceConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    setVoiceSaving(true);
    setVoiceMsg(null);
    setVoiceErr(null);
    try {
      const payload: VoiceGlobalConfig = {
        ...voiceConfig,
        reminderMinutesBefore: Math.max(5, Math.min(240, Number(voiceConfig.reminderMinutesBefore) || 30)),
        maxBudgetEur: Math.max(0, Math.min(100000, Number(voiceConfig.maxBudgetEur) || 0)),
        maxRetries: Math.max(0, Math.min(5, Number(voiceConfig.maxRetries) || 0)),
        retentionDays: Math.max(0, Math.min(365, Number(voiceConfig.retentionDays) || 30)),
        updatedAt: new Date().toISOString(),
        updatedBy: admin.uid,
      };
      await setDoc(doc(db, 'config', 'voice'), payload);
      setVoiceConfig(payload);
      await logAdminAction(
        admin.uid,
        admin.email,
        'voice_config_updated',
        `Bookly Voice ${payload.enabled ? 'activé' : 'en pause'} (budget max ${payload.maxBudgetEur} €, ${payload.allowedHoursStart}–${payload.allowedHoursEnd})`,
      );
      setVoiceMsg('Configuration Bookly Voice enregistrée dans Firestore.');
    } catch (err) {
      setVoiceErr(err instanceof Error ? err.message : 'Erreur lors de la sauvegarde.');
    } finally {
      setVoiceSaving(false);
    }
  };

  const handleDispatchTestVoipCall = async () => {
    setVoiceTestingCall(true);
    setVoiceMsg(null);
    setVoiceErr(null);
    try {
      const idempotencyKey = `admin_test_${Date.now()}`;
      const res = await fetch('/api/voice/call/dispatch', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          idempotencyKey,
          targetRole: 'salon',
          triggerEvent: 'admin_test_voip',
          voiceEnabled: voiceConfig.enabled,
          recipientConsent: true,
          recipientOnline: true,
          currentSpendEur: voiceConfig.currentSpendEur,
          maxBudgetEur: voiceConfig.maxBudgetEur,
          allowedHoursStart: voiceConfig.allowedHoursStart,
          allowedHoursEnd: voiceConfig.allowedHoursEnd,
          language: voiceConfig.defaultLanguage,
        }),
      });
      const data = await res.json();
      const now = new Date().toISOString();
      const record: Omit<VoiceCallRecord, 'id'> = {
        salonId: salons[0]?.id || 'platform',
        salonName: salons[0]?.name || 'Bookly Admin',
        salonOwnerId: admin.uid,
        clientId: admin.uid,
        targetRole: 'salon',
        triggerEvent: 'admin_test_voip',
        transport: 'voip_webrtc',
        provider: 'livekit',
        status: data.status || (res.ok ? 'queued' : 'voip_not_configured'),
        durationSec: 0,
        estimatedCostEur: 0,
        attemptCount: 1,
        idempotencyKey,
        errorMessage: data.error || data.reason || '',
        createdAt: now,
        updatedAt: now,
      };
      const ref = await addDoc(collection(db, 'voiceCalls'), record);
      setVoiceCalls((prev) => [{ id: ref.id, ...record }, ...prev]);
      if (data.ok) {
        setVoiceMsg(data.message || 'Appel VoIP préparé.');
      } else {
        setVoiceErr(data.error || data.reason || `Statut honnête : ${record.status}`);
      }
    } catch (err) {
      setVoiceErr(err instanceof Error ? err.message : 'Erreur réseau lors du test VoIP.');
    } finally {
      setVoiceTestingCall(false);
    }
  };

  const navItems: Array<{ id: AdminTab; label: string; icon: React.ReactNode }> = [
    { id: 'overview', label: 'Administration', icon: <Home className="w-4 h-4" /> },
    { id: 'salons', label: 'Salons', icon: <Store className="w-4 h-4" /> },
    { id: 'users', label: 'Utilisateurs', icon: <Users className="w-4 h-4" /> },
    { id: 'bookings', label: 'Réservations', icon: <Calendar className="w-4 h-4" /> },
    { id: 'voice', label: 'Bookly Voice', icon: <Headphones className="w-4 h-4" /> },
    { id: 'automations', label: 'Automatisations', icon: <Zap className="w-4 h-4" /> },
    { id: 'ads', label: 'Publicités', icon: <Megaphone className="w-4 h-4" /> },
    { id: 'integrations', label: 'Codes & Intégrations', icon: <Code2 className="w-4 h-4" /> },
    { id: 'payments', label: 'Paiements', icon: <CreditCard className="w-4 h-4" /> },
    { id: 'phases', label: 'Phases 1 & 2', icon: <TrendingUp className="w-4 h-4" /> },
    { id: 'releases', label: 'Versions APK', icon: <Smartphone className="w-4 h-4" /> },
    { id: 'activity', label: 'Activité', icon: <Activity className="w-4 h-4" /> },
    { id: 'config', label: 'Stockage & API', icon: <Settings className="w-4 h-4" /> },
  ];

  // NOTE: ZERO ADS ARE EVER DISPLAYED INSIDE SUPER ADMIN!
  return (
    <div className="min-h-screen bg-[#F5F3FF]/60 flex flex-col lg:flex-row">
      {/* Dark Left Sidebar matching Administration mockup */}
      <aside className="lg:w-64 bg-[#0B0714] text-white flex flex-col justify-between shrink-0">
        <div className="p-5">
          <div className="flex items-center gap-2 mb-6">
            <BooklyLogo variant="light" size="md" />
          </div>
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

        <div className="hidden lg:block p-5 border-t border-white/10">
          <div className="flex items-center gap-2 text-xs text-[#C4B5FD] mb-3">
            <Shield className="w-4 h-4" />
            <span className="truncate font-medium">Super Admin</span>
          </div>
          <button
            type="button"
            onClick={() => onNavigate({ page: 'home' })}
            className="w-full inline-flex items-center justify-center gap-1.5 rounded-xl bg-white/10 hover:bg-white/15 py-2.5 px-3 text-xs font-semibold text-white cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5" /> Retour au site
          </button>
        </div>
      </aside>

      {/* Main Super Admin Canvas (Zero Ads!) */}
      <main className="flex-1 p-5 sm:p-8 max-w-6xl w-full mx-auto space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h1 className="font-display font-extrabold text-2xl sm:text-3xl text-[#120D1F] tracking-tight">
              Statistiques Globales
            </h1>
            <p className="text-xs text-[#5E5475] mt-0.5">
              Données réelles en direct · Aucune publicité affichée dans cet espace.
            </p>
          </div>
          <div className="flex items-center gap-2.5">
            {hasTestSalons && (
              <button
                type="button"
                disabled={seeding}
                onClick={handleDeleteTestSalons}
                className="rounded-xl bg-rose-600 hover:bg-rose-700 text-white px-4 py-2 text-xs font-semibold cursor-pointer"
              >
                {seeding ? 'Suppression...' : 'Supprimer les salons test'}
              </button>
            )}
            <button
              type="button"
              onClick={() =>
                exportCsv(
                  'bookly-reservations.csv',
                  bookingsList.map((b) => ({
                    ticket: b.ticketCode,
                    salon: b.salonName,
                    client: b.clientName,
                    service: b.serviceName,
                    coiffeur: b.staffName,
                    date: b.date,
                    heure: b.time,
                    prix_eur: b.priceEur,
                    statut: b.status,
                  })),
                )
              }
              className="inline-flex items-center gap-1.5 rounded-xl bg-white border border-[#E8E5F2] hover:bg-[#F5F3FF] px-4 py-2 text-xs font-semibold text-[#120D1F] cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" /> Exporter CSV
            </button>
          </div>
        </div>

        {tab === 'overview' && (
          <div className="space-y-6">
            {/* 4 Tinted KPI Cards matching Administration mockup */}
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
              <div className="rounded-2xl bg-[#EEF2FF] border border-indigo-100 p-5 text-center">
                <Store className="w-6 h-6 text-[#6D28D9] mx-auto mb-2" />
                <p className="font-display font-extrabold text-3xl text-[#120D1F] tabular-nums">{stats.totalSalons}</p>
                <p className="text-xs font-medium text-[#4A4260] mt-0.5">
                  Salons ({stats.activeSalons} actifs · {stats.suspendedSalons} susp.)
                </p>
              </div>
              <div className="rounded-2xl bg-[#F5F3FF] border border-purple-100 p-5 text-center">
                <Users className="w-6 h-6 text-[#7C3AED] mx-auto mb-2" />
                <p className="font-display font-extrabold text-3xl text-[#120D1F] tabular-nums">{stats.totalClients}</p>
                <p className="text-xs font-medium text-[#4A4260] mt-0.5">Utilisateurs inscrits</p>
              </div>
              <div className="rounded-2xl bg-emerald-50 border border-emerald-100 p-5 text-center">
                <Calendar className="w-6 h-6 text-emerald-600 mx-auto mb-2" />
                <p className="font-display font-extrabold text-3xl text-[#120D1F] tabular-nums">{stats.totalBookings}</p>
                <p className="text-xs font-medium text-[#4A4260] mt-0.5">
                  Aujourd’hui : {stats.todayBookings} · Annul. : {stats.cancelRate}%
                </p>
              </div>
              <div className="rounded-2xl bg-teal-50 border border-teal-100 p-5 text-center">
                <CreditCard className="w-6 h-6 text-teal-600 mx-auto mb-2" />
                <p className="font-display font-extrabold text-3xl text-[#120D1F] tabular-nums">
                  {stats.collectedRevenue.toFixed(0)} €
                </p>
                <p className="text-xs font-medium text-[#4A4260] mt-0.5">
                  Revenus ({stats.pendingPayments} en attente)
                </p>
              </div>
            </div>

            {/* Rounded Purple Bar Chart matching mockup */}
            <div className="rounded-2xl bg-white border border-[#E8E5F2] p-6">
              <div className="flex items-center justify-between mb-4">
                <h2 className="font-display font-bold text-base text-[#120D1F]">
                  Croissance des réservations (14 derniers jours)
                </h2>
                <span className="text-xs font-medium text-[#5E5475] tabular-nums">
                  Ce mois-ci : {stats.monthBookings}
                </span>
              </div>
              <div className="h-60 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={stats.barData} margin={{ top: 8, right: 8, left: -20, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#EFEBF9" vertical={false} />
                    <XAxis dataKey="day" tick={{ fontSize: 11, fill: '#5E5475' }} axisLine={false} tickLine={false} />
                    <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: '#5E5475' }} axisLine={false} tickLine={false} />
                    <Tooltip contentStyle={{ borderRadius: 12, border: '1px solid #E8E5F2', fontSize: 12 }} />
                    <Bar dataKey="total" name="Réservations" fill="#7C3AED" radius={[8, 8, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>
          </div>
        )}

        {tab === 'salons' && (
          <div className="rounded-2xl bg-white border border-[#E8E5F2] overflow-hidden">
            <div className="px-6 py-4 border-b border-[#E8E5F2]">
              <h2 className="font-display font-bold text-base text-[#120D1F]">Salons inscrits ({salons.length})</h2>
            </div>
            <div className="divide-y divide-[#F1EEF8]">
              {salons.map((s) => {
                const a = salonAnalyticsMap.get(s.id) || { total: 0, revenue: 0, clients: 0, cancelRate: 0, topService: '—' };
                const isOpen = expandedSalonId === s.id;
                return (
                  <div key={s.id} className="p-5 space-y-3">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                      <div>
                        <div className="flex items-center gap-1.5">
                          <p className="font-bold text-sm text-[#120D1F]">{s.name}</p>
                          {s.verified && <BadgeCheck className="w-4 h-4 text-[#7C3AED]" />}
                        </div>
                        <p className="text-xs text-[#5E5475] font-mono tabular-nums mt-0.5">
                          {s.city} · {a.total} RDV · {a.revenue.toFixed(0)} € · {s.status} ·{' '}
                          {(() => {
                            const rep = evaluateSalonCompleteness(s);
                            return rep.isComplete
                              ? 'Profil complet'
                              : `Incomplet (${rep.completedCount}/${rep.totalCount})`;
                          })()}
                          {s.status === 'deleted' && s.recoveryDeadline
                            ? ` · Récupérable (${getRecoveryDaysRemaining(s)} j)`
                            : ''}
                        </p>
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={() => setExpandedSalonId(isOpen ? null : s.id)}
                          className="rounded-xl border border-[#D4CDEE] bg-white hover:bg-[#F5F3FF] text-[#120D1F] px-3 py-1.5 text-xs font-semibold cursor-pointer"
                        >
                          {isOpen ? 'Masquer analytics' : 'Voir analytics'}
                        </button>
                        {s.status === 'deleted' && (
                          <button
                            type="button"
                            onClick={async () => {
                              await updateDoc(doc(db, 'salons', s.id), {
                                status: 'active',
                                deletedAt: '',
                                deletedBy: '',
                                recoveryDeadline: '',
                                deletionReason: '',
                                updatedAt: new Date().toISOString(),
                              });
                              await logAdminAction(
                                admin.uid,
                                admin.email,
                                'salon_restored',
                                `Salon restauré depuis la corbeille : ${s.name}`,
                              );
                              onRefreshAll();
                            }}
                            className="inline-flex items-center gap-1 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white px-3 py-1.5 text-xs font-semibold cursor-pointer"
                          >
                            <RotateCcw className="w-3.5 h-3.5" />
                            <span>Restaurer</span>
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => handleToggleVerifySalon(s)}
                          className="rounded-xl bg-[#F5F3FF] text-[#5B21B6] px-3 py-1.5 text-xs font-semibold cursor-pointer"
                        >
                          {s.verified ? 'Retirer badge' : 'Vérifier'}
                        </button>
                        {s.status !== 'deleted' && (
                          <button
                            type="button"
                            onClick={() => handleToggleSalonStatus(s)}
                            className={`rounded-xl px-3 py-1.5 text-xs font-semibold cursor-pointer ${
                              s.status === 'suspended' ? 'bg-emerald-600 text-white' : 'bg-rose-50 text-rose-700'
                            }`}
                          >
                            {s.status === 'suspended' ? 'Réactiver' : 'Suspendre'}
                          </button>
                        )}
                        {confirmDeleteSalonId === s.id ? (
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => handleDeleteSalon(s)}
                              className="rounded-xl bg-rose-600 text-white px-3 py-1.5 text-xs font-semibold cursor-pointer"
                            >
                              Confirmer
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteSalonId(null)}
                              className="rounded-xl bg-slate-100 text-slate-700 px-2.5 py-1.5 text-xs font-semibold cursor-pointer"
                            >
                              Annuler
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteSalonId(s.id)}
                            className="p-1.5 rounded-xl text-rose-600 hover:bg-rose-50 cursor-pointer"
                            title="Supprimer ce salon"
                            aria-label="Supprimer ce salon"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        )}
                      </div>
                    </div>

                    {isOpen && (
                      <div className="grid grid-cols-2 md:grid-cols-5 gap-3 rounded-2xl bg-[#F7F6FB] border border-[#E8E5F2] p-4 text-xs">
                        <div>
                          <p className="text-[#5E5475]">Réservations</p>
                          <p className="font-mono font-bold text-base text-[#120D1F] tabular-nums">{a.total}</p>
                        </div>
                        <div>
                          <p className="text-[#5E5475]">Volume (€)</p>
                          <p className="font-mono font-bold text-base text-[#6D28D9] tabular-nums">{a.revenue.toFixed(0)} €</p>
                        </div>
                        <div>
                          <p className="text-[#5E5475]">Clients uniques</p>
                          <p className="font-mono font-bold text-base text-[#120D1F] tabular-nums">{a.clients}</p>
                        </div>
                        <div>
                          <p className="text-[#5E5475]">Annulations</p>
                          <p className="font-mono font-bold text-base text-[#120D1F] tabular-nums">{a.cancelRate}%</p>
                        </div>
                        <div className="col-span-2 md:col-span-1">
                          <p className="text-[#5E5475]">Top service</p>
                          <p className="font-semibold text-[#120D1F] truncate mt-1">{a.topService}</p>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {tab === 'ads' && (
          <div className="space-y-6">
            <form onSubmit={handleCreateAd} className="rounded-2xl bg-white border border-[#E8E5F2] p-6 space-y-4">
              <div>
                <h2 className="font-display font-bold text-lg text-[#120D1F]">Gestion des publicités</h2>
                <p className="text-xs text-[#5E5475]">
                  Les codes HTML/JS (AdSense, HilltopAds, Monetag) sont exécutés dans une iframe isolée sans accès aux cookies ni au DOM Bookly. Domaines autorisés : <span className="font-mono">untimely-hello.com</span> (y compris zones <span className="font-mono">b/XLVjsyd...</span> &amp; <span className="font-mono">bNXJV.skd...</span>), <span className="font-mono">bauval.org</span>, <span className="font-mono">n6wxm.com</span>, <span className="font-mono">pagead2.googlesyndication.com</span>.
                </p>
              </div>
              {adError && <div className="rounded-xl bg-rose-50 border border-rose-200 px-4 py-3 text-xs text-rose-700">{adError}</div>}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <input required value={adTitle} onChange={(e) => setAdTitle(e.target.value)} placeholder="Titre / Accroche *" className="rounded-xl border border-[#D4CDEE] px-3 py-2.5 text-sm" />
                <input required value={adSponsor} onChange={(e) => setAdSponsor(e.target.value)} placeholder="Annonceur / Marque *" className="rounded-xl border border-[#D4CDEE] px-3 py-2.5 text-sm" />
              </div>
              <input value={adDesc} onChange={(e) => setAdDesc(e.target.value)} placeholder="Texte court (optionnel)" className="w-full rounded-xl border border-[#D4CDEE] px-3 py-2.5 text-sm" />

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <select value={adType} onChange={(e) => setAdType(e.target.value as Advertisement['adType'])} className="rounded-xl border border-[#D4CDEE] px-3 py-2.5 text-sm bg-white">
                  <option value="banner">Bannière image + texte</option>
                  <option value="link">Lien sponsorisé direct</option>
                  <option value="code">Code HTML/JS (iframe isolée)</option>
                </select>
                <select value={adNetwork} onChange={(e) => setAdNetwork(e.target.value as Advertisement['network'])} className="rounded-xl border border-[#D4CDEE] px-3 py-2.5 text-sm bg-white">
                  <option value="direct">Annonce directe</option>
                  <option value="adsense">Google AdSense</option>
                  <option value="hilltopads">HilltopAds</option>
                  <option value="monetag">Monetag</option>
                  <option value="meta">Meta / Autre régie</option>
                  <option value="other">Partenaire local</option>
                </select>
                <select value={adPlacement} onChange={(e) => setAdPlacement(e.target.value as AdPlacement)} className="rounded-xl border border-[#D4CDEE] px-3 py-2.5 text-sm bg-white">
                  <option value="top_banner">Bannière haute</option>
                  <option value="mid_banner">Milieu de page</option>
                  <option value="sidebar">Colonne latérale</option>
                  <option value="footer_banner">Bas d’espace</option>
                </select>
              </div>

              {adType === 'code' ? (
                <textarea rows={4} value={adEmbed} onChange={(e) => setAdEmbed(e.target.value)} placeholder="Collez ici le snippet HTML/JS fourni par la régie publicitaire..." className="w-full rounded-xl border border-[#D4CDEE] px-3 py-2.5 text-xs font-mono" />
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <input value={adImage} onChange={(e) => setAdImage(e.target.value)} placeholder="URL image HTTPS (optionnel)" className="rounded-xl border border-[#D4CDEE] px-3 py-2.5 text-sm" />
                  <input value={adTarget} onChange={(e) => setAdTarget(e.target.value)} placeholder="Lien de destination HTTPS" className="rounded-xl border border-[#D4CDEE] px-3 py-2.5 text-sm" />
                </div>
              )}

              <div>
                <p className="text-xs font-semibold text-[#120D1F] mb-2">Pages d’affichage (jamais dans Super Admin ni pendant le paiement)</p>
                <div className="flex flex-wrap gap-2">
                  {ALL_AD_PAGES.map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => toggleAdPage(p.id)}
                      className={`px-3 py-1.5 rounded-xl text-xs font-semibold cursor-pointer ${
                        adPages.includes(p.id) ? 'bg-[#6D28D9] text-white' : 'bg-[#F5F3FF] text-[#4A4260]'
                      }`}
                    >
                      {p.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold mb-1">Date de début</label>
                  <input type="date" value={adStart} onChange={(e) => setAdStart(e.target.value)} className="w-full rounded-xl border border-[#D4CDEE] px-3 py-2 text-sm font-mono" />
                </div>
                <div>
                  <label className="block text-xs font-semibold mb-1">Date de fin</label>
                  <input type="date" value={adEnd} onChange={(e) => setAdEnd(e.target.value)} className="w-full rounded-xl border border-[#D4CDEE] px-3 py-2 text-sm font-mono" />
                </div>
              </div>

              <button type="submit" className="inline-flex items-center gap-2 rounded-xl bg-[#6D28D9] hover:bg-[#5B21B6] text-white px-5 py-2.5 text-sm font-semibold cursor-pointer">
                <Plus className="w-4 h-4" /> Créer la publicité
              </button>
            </form>

            <div className="rounded-2xl bg-white border border-[#E8E5F2] divide-y divide-[#F1EEF8]">
              {ads.length === 0 ? (
                <p className="p-6 text-sm text-[#5E5475]">Aucune publicité configurée.</p>
              ) : (
                ads.map((ad) => {
                  const ctr = ad.impressions > 0 ? ((ad.clicks / ad.impressions) * 100).toFixed(1) : '0.0';
                  return (
                    <div key={ad.id} className="p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                      <div>
                        <p className="font-bold text-sm text-[#120D1F]">
                          {ad.title} · <span className="text-[#6D28D9]">{ad.sponsorName}</span>
                        </p>
                        <p className="text-xs text-[#5E5475] font-mono tabular-nums mt-0.5">
                          {ad.network} · {ad.placement} · {ad.impressions} impr. · {ad.clicks} clics · CTR {ctr}%
                        </p>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() => handleToggleAd(ad)}
                          className={`rounded-xl px-3 py-1.5 text-xs font-semibold cursor-pointer ${
                            ad.active ? 'bg-emerald-50 text-emerald-700' : 'bg-slate-100 text-slate-600'
                          }`}
                        >
                          {ad.active ? 'Active' : 'Désactivée'}
                        </button>
                        <button type="button" onClick={() => handleDeleteAd(ad.id)} className="p-2 rounded-lg text-rose-600 hover:bg-rose-50 cursor-pointer">
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        )}

        {tab === 'integrations' && (
          <form onSubmit={handleSaveIntegrations} className="space-y-6 max-w-3xl">
            <div className="rounded-2xl bg-white border border-[#E8E5F2] p-6 space-y-2">
              <h2 className="font-display font-bold text-xl text-[#120D1F]">Codes et intégrations</h2>
              <p className="text-xs text-[#5E5475] leading-relaxed">
                Modifiable sans toucher au code ni redéployer l’application. Pour la sécurité des utilisateurs, aucun script JavaScript arbitraire n’est exécuté : seules les balises de vérification validées et les bibliothèques officielles (soumises au consentement) sont chargées.
              </p>
              {intError && (
                <div className="rounded-xl bg-rose-50 border border-rose-200 px-4 py-3 text-xs font-medium text-rose-700 mt-2">
                  {intError}
                </div>
              )}
              {intSavedMsg && (
                <div className="rounded-xl bg-emerald-50 border border-emerald-200 px-4 py-3 text-xs font-semibold text-emerald-700 inline-flex items-center gap-1.5 mt-2">
                  <Check className="w-4 h-4" /> {intSavedMsg}
                </div>
              )}
            </div>

            {/* Google Search Console */}
            <div className="rounded-2xl bg-white border border-[#E8E5F2] p-6 space-y-3">
              <div className="flex items-center justify-between gap-4">
                <div>
                  <h3 className="font-display font-bold text-base text-[#120D1F]">Google Search Console</h3>
                  <p className="text-xs text-[#5E5475]">Ajoutez uniquement la valeur de l’attribut content="..." de la balise de vérification.</p>
                </div>
                <label className="inline-flex items-center gap-2 text-xs font-semibold cursor-pointer shrink-0">
                  <input type="checkbox" checked={gscEnabled} onChange={(e) => setGscEnabled(e.target.checked)} className="w-4 h-4 accent-[#6D28D9]" />
                  <span>Actif</span>
                </label>
              </div>
              <input
                type="text"
                value={gscCode}
                onChange={(e) => setGscCode(e.target.value)}
                placeholder="Ex : abc123XYZ_votre_jeton_de_verification"
                className="w-full rounded-xl border border-[#D4CDEE] px-3.5 py-2.5 text-sm font-mono focus:outline-none focus:ring-2 focus:ring-[#7C3AED]"
              />
              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#5E5475]">
                <span className="font-mono break-all">
                  {gscCode.trim()
                    ? `<meta name="google-site-verification" content="${gscCode.trim()}" />`
                    : 'Aperçu de la balise injectée dans <head>'}
                </span>
                <span className={`font-semibold ${gscHeadPresent ? 'text-emerald-700' : 'text-amber-700'}`}>
                  {gscHeadPresent ? 'Présente dans <head>' : 'Non active dans <head>'}
                </span>
              </div>
            </div>

            {/* Google Analytics GA4 & Meta Pixel */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="rounded-2xl bg-white border border-[#E8E5F2] p-6 space-y-3">
                <div className="flex items-center justify-between gap-3">
                  <h3 className="font-display font-bold text-base text-[#120D1F]">Google Analytics (GA4)</h3>
                  <label className="inline-flex items-center gap-2 text-xs font-semibold cursor-pointer shrink-0">
                    <input type="checkbox" checked={ga4Enabled} onChange={(e) => setGa4Enabled(e.target.checked)} className="w-4 h-4 accent-[#6D28D9]" />
                    <span>Actif</span>
                  </label>
                </div>
                <input
                  type="text"
                  value={ga4Id}
                  onChange={(e) => setGa4Id(e.target.value)}
                  placeholder="G-XXXXXXXXXX"
                  className="w-full rounded-xl border border-[#D4CDEE] px-3.5 py-2.5 text-sm font-mono focus:outline-none focus:ring-2 focus:ring-[#7C3AED]"
                />
                <p className="text-[11px] text-[#6B6182]">Chargé uniquement après consentement sur les pages publiques (IP anonymisée).</p>
              </div>

              <div className="rounded-2xl bg-white border border-[#E8E5F2] p-6 space-y-3">
                <div className="flex items-center justify-between gap-3">
                  <h3 className="font-display font-bold text-base text-[#120D1F]">Meta Pixel</h3>
                  <label className="inline-flex items-center gap-2 text-xs font-semibold cursor-pointer shrink-0">
                    <input type="checkbox" checked={metaPixelEnabled} onChange={(e) => setMetaPixelEnabled(e.target.checked)} className="w-4 h-4 accent-[#6D28D9]" />
                    <span>Actif</span>
                  </label>
                </div>
                <input
                  type="text"
                  value={metaPixelId}
                  onChange={(e) => setMetaPixelId(e.target.value)}
                  placeholder="123456789012345"
                  className="w-full rounded-xl border border-[#D4CDEE] px-3.5 py-2.5 text-sm font-mono focus:outline-none focus:ring-2 focus:ring-[#7C3AED]"
                />
                <p className="text-[11px] text-[#6B6182]">Identifiant numérique uniquement. Respecte le choix de consentement.</p>
              </div>
            </div>

            {/* Régies publicitaires & HilltopAds */}
            <div className="rounded-2xl bg-white border border-[#E8E5F2] p-6 space-y-3">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <h3 className="font-display font-bold text-base text-[#120D1F]">Régies publicitaires & HilltopAds</h3>
                  <p className="text-xs text-[#5E5475]">Balise de vérification de domaine HilltopAds. Les annonces sont isolées sans pop-up ni redirection forcée.</p>
                </div>
                <label className="inline-flex items-center gap-2 text-xs font-semibold cursor-pointer shrink-0">
                  <input type="checkbox" checked={hilltopEnabled} onChange={(e) => setHilltopEnabled(e.target.checked)} className="w-4 h-4 accent-[#6D28D9]" />
                  <span>Actif</span>
                </label>
              </div>
              <input
                type="text"
                value={hilltopCode}
                onChange={(e) => setHilltopCode(e.target.value)}
                placeholder="Jeton hilltopads-site-verification (optionnel)"
                className="w-full rounded-xl border border-[#D4CDEE] px-3.5 py-2.5 text-sm font-mono focus:outline-none focus:ring-2 focus:ring-[#7C3AED]"
              />
              <button
                type="button"
                onClick={() => setTab('ads')}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[#F5F3FF] hover:bg-[#EDE9FE] text-[#5B21B6] px-4 py-2 text-xs font-semibold cursor-pointer"
              >
                <Megaphone className="w-3.5 h-3.5" /> Gérer les bannières, codes et statistiques HilltopAds / Monetag
              </button>
            </div>

            {/* Monetag */}
            <div className="rounded-2xl bg-white border border-[#E8E5F2] p-6 space-y-3">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <h3 className="font-display font-bold text-base text-[#120D1F]">Monetag</h3>
                  <p className="text-xs text-[#5E5475]">
                    Configurez votre balise de vérification et votre Zone ID Monetag. Le fichier importé est disponible à <code className="font-mono">/monetag-sw.js</code> sans écraser le Service Worker PWA principal (<code className="font-mono">/sw.js</code>).
                  </p>
                </div>
                <label className="inline-flex items-center gap-2 text-xs font-semibold cursor-pointer shrink-0">
                  <input type="checkbox" checked={monetagEnabled} onChange={(e) => setMonetagEnabled(e.target.checked)} className="w-4 h-4 accent-[#6D28D9]" />
                  <span>Actif</span>
                </label>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <input
                  type="text"
                  value={monetagCode}
                  onChange={(e) => setMonetagCode(e.target.value)}
                  placeholder='Jeton <meta name="monetag" content="...">'
                  className="w-full rounded-xl border border-[#D4CDEE] px-3.5 py-2.5 text-sm font-mono focus:outline-none focus:ring-2 focus:ring-[#7C3AED]"
                />
                <input
                  type="text"
                  value={monetagZoneId}
                  onChange={(e) => setMonetagZoneId(e.target.value)}
                  placeholder="Zone ID Monetag (ex : 12563347)"
                  className="w-full rounded-xl border border-[#D4CDEE] px-3.5 py-2.5 text-sm font-mono focus:outline-none focus:ring-2 focus:ring-[#7C3AED]"
                />
              </div>
              <p className="text-[11px] text-[#5E5475] font-mono break-all">
                {monetagCode.trim()
                  ? `<meta name="monetag" content="${monetagCode.trim()}" />`
                  : 'Pour ajouter un code de bannière Monetag, utilisez Publicités → régie Monetag → iframe isolée.'}
              </p>
            </div>

            {/* Rotation des régies & surveillance des erreurs */}
            <div className="rounded-2xl bg-white border border-[#E8E5F2] p-6 space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <h3 className="font-display font-bold text-base text-[#120D1F]">
                    Rotation des régies publicitaires & surveillance
                  </h3>
                  <p className="text-xs text-[#5E5475]">
                    Configurez l’alternance, la fréquence, les emplacements et suivez les erreurs isolées. Les publicités ne bloquent jamais les réservations, paiements, tickets ou appels.
                  </p>
                </div>
                <label className="inline-flex items-center gap-2 text-xs font-semibold cursor-pointer shrink-0">
                  <input
                    type="checkbox"
                    checked={adsEnabled}
                    onChange={(e) => setAdsEnabled(e.target.checked)}
                    className="w-4 h-4 accent-[#6D28D9]"
                  />
                  <span>{adsEnabled ? 'Diffuser' : 'En pause'}</span>
                </label>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-semibold mb-1 text-[#120D1F]">
                    Fréquence d’alternance (secondes)
                  </label>
                  <input
                    type="number"
                    min={10}
                    max={300}
                    value={adRotationSeconds}
                    onChange={(e) => setAdRotationSeconds(e.target.value)}
                    className="w-full rounded-xl border border-[#D4CDEE] px-3 py-2 text-sm font-mono tabular-nums"
                  />
                  <p className="text-[11px] text-[#6B6182] mt-1">Entre 10 et 300 s (défaut : 30 s)</p>
                </div>
                <label className="flex items-center gap-2.5 rounded-xl border border-[#E8E5F2] px-3.5 py-2.5 text-xs font-semibold cursor-pointer">
                  <input
                    type="checkbox"
                    checked={adTopBannerEnabled}
                    onChange={(e) => setAdTopBannerEnabled(e.target.checked)}
                    className="w-4 h-4 accent-[#6D28D9]"
                  />
                  <span>Bannière haute (pages publiques)</span>
                </label>
                <label className="flex items-center gap-2.5 rounded-xl border border-[#E8E5F2] px-3.5 py-2.5 text-xs font-semibold cursor-pointer">
                  <input
                    type="checkbox"
                    checked={adBottomBannerEnabled}
                    onChange={(e) => setAdBottomBannerEnabled(e.target.checked)}
                    className="w-4 h-4 accent-[#6D28D9]"
                  />
                  <span>Bannière basse (toutes pages)</span>
                </label>
              </div>

              <div>
                <p className="text-xs font-semibold text-[#120D1F] mb-2">Régies actives dans la rotation</p>
                <div className="flex flex-wrap gap-3">
                  {(
                    [
                      { id: 'hilltopads', label: 'HilltopAds (300x100)' },
                      { id: 'bauval', label: 'bauval.org (160x300)' },
                      { id: 'monetag', label: 'Monetag vignette' },
                    ] as Array<{ id: PartnerAdNetworkId; label: string }>
                  ).map((net) => {
                    const checked = adActiveNetworks.includes(net.id);
                    return (
                      <label
                        key={net.id}
                        className="inline-flex items-center gap-2 rounded-xl border border-[#E8E5F2] bg-[#F7F6FB] px-3.5 py-2 text-xs font-medium cursor-pointer"
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={(e) => {
                            if (e.target.checked) {
                              setAdActiveNetworks((prev) => Array.from(new Set([...prev, net.id])));
                            } else {
                              setAdActiveNetworks((prev) => prev.filter((id) => id !== net.id));
                            }
                          }}
                          className="w-4 h-4 accent-[#6D28D9]"
                        />
                        <span>{net.label}</span>
                      </label>
                    );
                  })}
                </div>
              </div>

              <div className="rounded-xl border border-[#E8E5F2] bg-[#F7F6FB] p-3.5 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-[#120D1F]">
                    Surveillance des erreurs publicitaires ({adErrorLogs.length})
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setAdErrorLogs(getAdErrorLogs())}
                      className="text-[11px] font-semibold text-[#5B21B6] hover:underline cursor-pointer"
                    >
                      Actualiser
                    </button>
                    {adErrorLogs.length > 0 && (
                      <button
                        type="button"
                        onClick={() => {
                          clearAdErrorLogs();
                          setAdErrorLogs([]);
                        }}
                        className="text-[11px] font-semibold text-rose-600 hover:underline cursor-pointer"
                      >
                        Effacer
                      </button>
                    )}
                  </div>
                </div>
                {adErrorLogs.length === 0 ? (
                  <p className="text-[11px] text-[#5E5475]">
                    Aucune erreur publicitaire locale détectée. Isolation iframe active (aucun accès aux cookies ni à Firebase).
                  </p>
                ) : (
                  <div className="max-h-32 overflow-y-auto divide-y divide-[#E8E5F2] text-[11px]">
                    {adErrorLogs.map((entry, idx) => (
                      <div key={`${entry.timestamp}-${idx}`} className="py-1.5 flex items-center justify-between gap-2">
                        <span className="truncate">
                          <strong className="font-mono text-[#6D28D9]">{entry.network}</strong> ({entry.position}/{entry.pageKey}) — {entry.message}
                        </span>
                        <span className="font-mono text-[#6B6182] shrink-0">{entry.timestamp.slice(11, 19)}</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="rounded-xl border border-[#E8E5F2] bg-white p-3.5 text-xs flex flex-wrap items-center justify-between gap-2">
                <span className="font-semibold text-[#120D1F]">Protection Firebase App Check (optionnelle)</span>
                <span className="font-mono text-[11px] text-[#5E5475]">
                  {(() => {
                    const ac = getAppCheckStatus();
                    if (ac.active) return 'Actif (reCAPTCHA v3)';
                    if (ac.configured) return `Configuré mais inactif (${ac.error || 'vérifier la clé'})`;
                    return 'Prêt (ajoutez VITE_RECAPTCHA_SITE_KEY pour activer)';
                  })()}
                </span>
              </div>
            </div>

            {/* Autres balises de vérification & métadonnées */}
            <div className="rounded-2xl bg-white border border-[#E8E5F2] p-6 space-y-4">
              <div>
                <h3 className="font-display font-bold text-base text-[#120D1F]">Autres balises de vérification & métadonnées</h3>
                <p className="text-xs text-[#5E5475]">Ajoutez des balises sécurisées name/content (ex : msvalidate.01, p:domain_verify, yandex-verification).</p>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5">
                <input
                  type="text"
                  value={newTagName}
                  onChange={(e) => setNewTagName(e.target.value)}
                  placeholder="name (ex : msvalidate.01)"
                  className="sm:col-span-5 rounded-xl border border-[#D4CDEE] px-3 py-2 text-sm font-mono"
                />
                <input
                  type="text"
                  value={newTagContent}
                  onChange={(e) => setNewTagContent(e.target.value)}
                  placeholder="content (valeur)"
                  className="sm:col-span-5 rounded-xl border border-[#D4CDEE] px-3 py-2 text-sm font-mono"
                />
                <button
                  type="button"
                  onClick={handleAddCustomTag}
                  className="sm:col-span-2 rounded-xl bg-[#F5F3FF] hover:bg-[#EDE9FE] text-[#5B21B6] px-3 py-2 text-xs font-semibold cursor-pointer"
                >
                  Ajouter
                </button>
              </div>
              {customTags.length > 0 && (
                <div className="divide-y divide-[#F1EEF8] border border-[#E8E5F2] rounded-xl overflow-hidden">
                  {customTags.map((tag, idx) => (
                    <div key={`${tag.name}-${idx}`} className="px-4 py-2.5 flex items-center justify-between gap-3 text-xs">
                      <span className="font-mono truncate">
                        <strong>{tag.name}</strong> = {tag.content}
                      </span>
                      <button
                        type="button"
                        onClick={() => setCustomTags((prev) => prev.filter((_, i) => i !== idx))}
                        className="p-1 text-rose-600 hover:bg-rose-50 rounded-lg cursor-pointer shrink-0"
                        aria-label="Supprimer la balise"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Consentement utilisateurs */}
            <div className="rounded-2xl bg-white border border-[#E8E5F2] p-6 flex items-center justify-between gap-4">
              <div>
                <h3 className="font-display font-bold text-base text-[#120D1F]">Bandeau de consentement utilisateurs</h3>
                <p className="text-xs text-[#5E5475]">Recommandé (RGPD) : demande l’accord explicite avant d’activer Google Analytics ou Meta Pixel.</p>
              </div>
              <label className="inline-flex items-center gap-2 text-xs font-semibold cursor-pointer shrink-0">
                <input
                  type="checkbox"
                  checked={consentBannerEnabled}
                  onChange={(e) => setConsentBannerEnabled(e.target.checked)}
                  className="w-4 h-4 accent-[#6D28D9]"
                />
                <span>{consentBannerEnabled ? 'Activé' : 'Désactivé'}</span>
              </label>
            </div>

            <button
              type="submit"
              disabled={intSaving}
              className="rounded-xl bg-[#6D28D9] hover:bg-[#5B21B6] disabled:opacity-50 text-white px-6 py-3 text-sm font-semibold cursor-pointer"
            >
              {intSaving ? 'Enregistrement...' : 'Enregistrer les codes & intégrations'}
            </button>
          </form>
        )}

        {tab === 'phases' && (
          <div className="rounded-2xl bg-white border border-[#E8E5F2] p-6 sm:p-8 space-y-6 max-w-2xl">
            <h2 className="font-display font-bold text-xl text-[#120D1F]">Contrôle des Phases 1 & 2</h2>
            <p className="text-sm text-[#4A4260]">
              Phase actuelle : <strong className="text-[#6D28D9]">Phase {platformConfig.phase}</strong> ({platformConfig.phase === 1 ? '100 % gratuit' : `${platformConfig.subscriptionPriceEur} € / 3 mois`}).
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div>
                <label className="block text-xs font-semibold mb-1">Prix Phase 2 (€ / 3 mois)</label>
                <input type="number" value={subPrice} onChange={(e) => setSubPrice(e.target.value)} className="w-full rounded-xl border border-[#D4CDEE] px-3 py-2.5 text-sm font-mono" />
              </div>
              <div>
                <label className="block text-xs font-semibold mb-1">Essai gratuit (jours)</label>
                <input type="number" value={trialDays} onChange={(e) => setTrialDays(e.target.value)} className="w-full rounded-xl border border-[#D4CDEE] px-3 py-2.5 text-sm font-mono" />
              </div>
              <div>
                <label className="block text-xs font-semibold mb-1">Date prévue Phase 2</label>
                <input type="date" value={phase2Date} onChange={(e) => setPhase2Date(e.target.value)} className="w-full rounded-xl border border-[#D4CDEE] px-3 py-2.5 text-sm font-mono" />
              </div>
            </div>
            <div className="flex flex-wrap gap-3">
              <button
                type="button"
                onClick={() => handleSwitchPhase(1)}
                className={`rounded-xl px-5 py-3 text-sm font-semibold cursor-pointer ${
                  platformConfig.phase === 1 ? 'bg-emerald-600 text-white' : 'bg-[#F5F3FF] text-[#120D1F]'
                }`}
              >
                Activer Phase 1 (Gratuit)
              </button>
              <button
                type="button"
                onClick={() => handleSwitchPhase(2)}
                className={`rounded-xl px-5 py-3 text-sm font-semibold cursor-pointer ${
                  platformConfig.phase === 2 ? 'bg-[#6D28D9] text-white' : 'border border-[#6D28D9] text-[#6D28D9]'
                }`}
              >
                Passer en Phase 2 ({subPrice} € / 3 mois)
              </button>
            </div>
          </div>
        )}

        {tab === 'users' && (
          <div className="rounded-2xl bg-white border border-[#E8E5F2] overflow-hidden">
            <div className="px-6 py-4 border-b border-[#E8E5F2] font-display font-bold text-base">
              Utilisateurs ({usersList.length})
            </div>
            <div className="divide-y divide-[#F1EEF8]">
              {usersList.map((u) => (
                <div key={u.uid} className="px-6 py-4 flex items-center justify-between text-sm">
                  <div>
                    <p className="font-semibold text-[#120D1F]">{u.displayName}</p>
                    <p className="text-xs text-[#5E5475]">{u.email}</p>
                  </div>
                  <span className="text-xs font-mono text-[#6D28D9] tabular-nums">{u.role} · {u.loyaltyPoints} pts</span>
                </div>
              ))}
            </div>
          </div>
        )}

        {tab === 'bookings' && (
          <div className="rounded-2xl bg-white border border-[#E8E5F2] overflow-hidden">
            <div className="px-6 py-4 border-b border-[#E8E5F2] font-display font-bold text-base">
              Toutes les réservations ({bookingsList.length})
            </div>
            <div className="divide-y divide-[#F1EEF8]">
              {bookingsList.map((b) => (
                <div key={b.id} className="px-6 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
                  <div>
                    <span className="font-mono font-bold text-[#6D28D9]">{b.ticketCode}</span> · <strong>{b.salonName}</strong> · {b.clientName} ({b.serviceName})
                  </div>
                  <div className="font-mono tabular-nums text-[#5E5475]">
                    {b.date} {b.time} · {b.priceEur} € · {b.status}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {tab === 'payments' && (
          <div className="rounded-2xl bg-white border border-[#E8E5F2] p-6 space-y-4">
            <h2 className="font-display font-bold text-base text-[#120D1F]">Historique des paiements ({paymentsList.length})</h2>
            {paymentsList.length === 0 ? (
              <p className="text-sm text-[#5E5475]">
                Aucun paiement enregistré (Phase 1 gratuite). Aucune carte bancaire n’est stockée sur le serveur.
              </p>
            ) : (
              paymentsList.map((p) => (
                <div key={p.id} className="flex items-center justify-between text-sm border-b border-[#F1EEF8] pb-3">
                  <span className="font-mono text-xs">{p.invoiceNumber || p.id} · {p.type}</span>
                  <span className="font-mono font-bold tabular-nums">{p.amountEur} € ({p.status})</span>
                </div>
              ))
            )}
          </div>
        )}

        {tab === 'releases' && (
          <AdminReleaseManager
            admin={admin}
            releaseConfig={releaseConfig}
            platformConfig={platformConfig}
            onRefreshAll={onRefreshAll}
          />
        )}

        {tab === 'activity' && (
          <div className="rounded-2xl bg-white border border-[#E8E5F2] p-6 space-y-3">
            <h2 className="font-display font-bold text-base text-[#120D1F]">Journal d’activité</h2>
            {auditLogs.length === 0 ? (
              <p className="text-sm text-[#5E5475]">Aucune action enregistrée.</p>
            ) : (
              auditLogs.map((l) => (
                <div key={l.id} className="text-xs border-b border-[#F1EEF8] pb-2.5 flex justify-between gap-4">
                  <span><strong>{l.action}</strong> — {l.summary}</span>
                  <span className="font-mono text-[#6B6182] shrink-0">{(l.createdAt || '').slice(0, 16).replace('T', ' ')}</span>
                </div>
              ))
            )}
          </div>
        )}

        {tab === 'config' && (() => {
          const usedGb = (b2Meta.usedBytes ?? 0) / (1024 * 1024 * 1024);
          const quotaGb = b2Meta.quotaGb > 0 ? b2Meta.quotaGb : 10;
          const usedPct = Math.min(100, (usedGb / quotaGb) * 100);
          const displayBucket = b2Meta.bucketName || b2Status?.bucketName || 'Non configuré';
          const displayRegion = b2Meta.region || b2Status?.region || '—';
          const displayEndpoint = b2Meta.endpoint || b2Status?.endpoint || '—';
          const displayMaskedKeyId = b2Meta.maskedKeyId || b2Status?.maskedKeyId || '——';
          const displayMaskedAppKey = b2Meta.maskedAppKey || b2Status?.maskedAppKey || '——';
          const isError = b2Meta.lastTestStatus === 'ERREUR';

          return (
            <div className="space-y-6">
              {/* Primary Backblaze B2 Card (#1) */}
              <div className="rounded-2xl bg-white border border-[#E8E5F2] p-6 space-y-5">
                <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                  <div className="space-y-1.5 min-w-0">
                    <div className="flex flex-wrap items-center gap-2.5">
                      <span className="font-mono text-xs font-bold text-[#6D28D9]">#1</span>
                      <h3 className="font-display font-bold text-lg text-[#120D1F] truncate">
                        {displayBucket}
                      </h3>
                      <span className="text-[11px] font-semibold uppercase tracking-wide px-2 py-0.5 rounded-md bg-[#F5F3FF] text-[#5B21B6]">
                        Principal
                      </span>
                      <span
                        className={`inline-flex items-center gap-1 text-[11px] font-semibold px-2 py-0.5 rounded-md ${
                          b2Meta.verified
                            ? 'bg-emerald-50 text-emerald-700'
                            : isError
                              ? 'bg-rose-50 text-rose-700'
                              : 'bg-amber-50 text-amber-700'
                        }`}
                      >
                        <span
                          className={`w-1.5 h-1.5 rounded-full ${
                            b2Meta.verified ? 'bg-emerald-500' : isError ? 'bg-rose-500' : 'bg-amber-500'
                          }`}
                        />
                        {b2Meta.verified ? 'Vérifié' : isError ? 'Erreur' : 'Non vérifié'}
                      </span>
                    </div>
                    <p className="text-xs text-[#5E5475] break-all">
                      <strong className="text-[#120D1F]">Backblaze B2</strong>
                      {' · '}
                      {displayBucket}
                      {' · '}
                      {displayRegion}
                      {' · '}
                      <span className="font-mono">{displayEndpoint}</span>
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <button
                      type="button"
                      disabled={b2Verifying !== null}
                      onClick={() => handleVerifyB2('full')}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-[#6D28D9] hover:bg-[#5B21B6] disabled:opacity-50 text-white px-4 py-2 text-xs font-semibold cursor-pointer transition-colors"
                    >
                      <RefreshCw className={`w-3.5 h-3.5 ${b2Verifying === 'full' ? 'animate-spin' : ''}`} />
                      {b2Verifying === 'full' ? 'Test...' : 'Tester'}
                    </button>
                    <button
                      type="button"
                      disabled={b2Verifying !== null}
                      onClick={() => handleVerifyB2('key_only')}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-[#F5F3FF] hover:bg-[#EDE9FE] disabled:opacity-50 text-[#5B21B6] border border-[#DDD6FE] px-4 py-2 text-xs font-semibold cursor-pointer transition-colors"
                    >
                      <KeyRound className="w-3.5 h-3.5" />
                      {b2Verifying === 'key_only' ? 'Vérif...' : 'Vérifier clé'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setShowB2Form((prev) => !prev)}
                      className="rounded-xl border border-[#E8E5F2] hover:bg-[#F7F6FB] text-[#4A4260] px-3.5 py-2 text-xs font-semibold cursor-pointer transition-colors"
                    >
                      {showB2Form ? 'Masquer' : 'Configurer'}
                    </button>
                  </div>
                </div>

                {/* Usage Bar */}
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-semibold text-[#4A4260]">Espace utilisé</span>
                    <span className="font-mono tabular-nums text-[#120D1F]">
                      {usedGb.toFixed(3)} / {quotaGb.toFixed(2)} Go ({usedPct.toFixed(1)}%)
                    </span>
                  </div>
                  <div className="w-full h-2.5 rounded-full bg-[#EDE9FE] overflow-hidden">
                    <div
                      className="h-full rounded-full bg-[#7C3AED] transition-all duration-300"
                      style={{ width: `${usedPct}%` }}
                    />
                  </div>
                </div>

                {/* Metadata summary */}
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-2 border-t border-[#F1EEF8] text-xs">
                  <div>
                    <span className="text-[#6B6182]">Clés : </span>
                    <span className="font-mono text-[#120D1F]">
                      {displayMaskedKeyId} / {displayMaskedAppKey}
                    </span>
                  </div>
                  <div>
                    <span className="text-[#6B6182]">Fichiers liés : </span>
                    <span className="font-mono font-semibold tabular-nums text-[#120D1F]">
                      {b2Meta.fileCount !== null ? b2Meta.fileCount : '—'}
                    </span>
                  </div>
                  <div className="sm:text-right">
                    <span className="text-[#6B6182]">Dernier test : </span>
                    {b2Meta.lastTestStatus ? (
                      <span
                        className={`font-mono font-semibold tabular-nums ${
                          b2Meta.lastTestStatus === 'OK' ? 'text-emerald-700' : 'text-rose-700'
                        }`}
                      >
                        {b2Meta.lastTestStatus}
                        {b2Meta.lastLatencyMs !== null ? ` (${b2Meta.lastLatencyMs} ms)` : ''}
                      </span>
                    ) : (
                      <span className="font-mono text-[#5E5475]">Non testé</span>
                    )}
                  </div>
                </div>

                {b2Error && (
                  <p className="text-xs text-rose-700 bg-rose-50 border border-rose-200 rounded-xl p-3">
                    {b2Error}
                  </p>
                )}
                {b2Message && (
                  <p className="text-xs text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-xl p-3">
                    {b2Message}
                  </p>
                )}

                {showB2Form && (
                  <form
                    onSubmit={handleSaveB2Meta}
                    className="pt-4 border-t border-[#F1EEF8] space-y-4"
                  >
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                      <div>
                        <label className="block text-[11px] font-semibold text-[#4A4260] mb-1">
                          Nom du bucket
                        </label>
                        <input
                          type="text"
                          value={b2BucketInput}
                          onChange={(e) => setB2BucketInput(e.target.value)}
                          placeholder="ex : zuriplay-cloud-storage"
                          className="w-full rounded-xl border border-[#D4CDEE] px-3 py-2 text-xs font-mono focus:outline-none focus:ring-2 focus:ring-[#7C3AED]"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-semibold text-[#4A4260] mb-1">
                          Région
                        </label>
                        <input
                          type="text"
                          value={b2RegionInput}
                          onChange={(e) => setB2RegionInput(e.target.value)}
                          placeholder="ex : us-west-004"
                          className="w-full rounded-xl border border-[#D4CDEE] px-3 py-2 text-xs font-mono focus:outline-none focus:ring-2 focus:ring-[#7C3AED]"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-semibold text-[#4A4260] mb-1">
                          Endpoint S3
                        </label>
                        <input
                          type="url"
                          value={b2EndpointInput}
                          onChange={(e) => setB2EndpointInput(e.target.value)}
                          placeholder="https://s3.us-west-004.backblazeb2.com"
                          className="w-full rounded-xl border border-[#D4CDEE] px-3 py-2 text-xs font-mono focus:outline-none focus:ring-2 focus:ring-[#7C3AED]"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-semibold text-[#4A4260] mb-1">
                          Quota (Go)
                        </label>
                        <input
                          type="number"
                          step="0.1"
                          min="0.1"
                          max="10000"
                          value={b2QuotaInput}
                          onChange={(e) => setB2QuotaInput(e.target.value)}
                          className="w-full rounded-xl border border-[#D4CDEE] px-3 py-2 text-xs font-mono focus:outline-none focus:ring-2 focus:ring-[#7C3AED]"
                        />
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className="block text-[11px] font-semibold text-[#4A4260] mb-1">
                          Key ID (test en direct uniquement)
                        </label>
                        <input
                          type="password"
                          autoComplete="off"
                          value={b2KeyIdInput}
                          onChange={(e) => setB2KeyIdInput(e.target.value)}
                          placeholder={b2Status?.b2Configured ? 'Déjà configuré côté serveur (optionnel)' : 'Collé uniquement pour le test'}
                          className="w-full rounded-xl border border-[#D4CDEE] px-3 py-2 text-xs font-mono focus:outline-none focus:ring-2 focus:ring-[#7C3AED]"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-semibold text-[#4A4260] mb-1">
                          Application Key (test en direct uniquement)
                        </label>
                        <input
                          type="password"
                          autoComplete="off"
                          value={b2AppKeyInput}
                          onChange={(e) => setB2AppKeyInput(e.target.value)}
                          placeholder={b2Status?.b2Configured ? 'Déjà configuré côté serveur (optionnel)' : 'Collé uniquement pour le test'}
                          className="w-full rounded-xl border border-[#D4CDEE] px-3 py-2 text-xs font-mono focus:outline-none focus:ring-2 focus:ring-[#7C3AED]"
                        />
                      </div>
                    </div>

                    <p className="text-[11px] text-[#5E5475] bg-[#F7F6FB] border border-[#E8E5F2] rounded-xl p-3">
                      Sécurité : les clés secrètes brutes ne sont <strong>jamais</strong> enregistrées dans Firestore ni dans le navigateur. Elles servent uniquement à tester la connexion via <code className="font-mono">/api/storage/b2/verify</code> et seul un aperçu masqué est conservé. Pour une configuration permanente, définissez <code className="font-mono">B2_KEY_ID</code>, <code className="font-mono">B2_APPLICATION_KEY</code>, <code className="font-mono">B2_BUCKET_NAME</code>, <code className="font-mono">B2_REGION</code> et <code className="font-mono">B2_ENDPOINT</code> dans vos variables d’environnement serveur.
                    </p>

                    <div className="flex flex-wrap gap-2">
                      <button
                        type="submit"
                        disabled={b2Verifying !== null}
                        className="rounded-xl border border-[#D4CDEE] hover:bg-[#F5F3FF] text-[#120D1F] px-4 py-2 text-xs font-semibold cursor-pointer disabled:opacity-50"
                      >
                        {b2Verifying === 'save' ? 'Enregistrement...' : 'Enregistrer les infos'}
                      </button>
                      <button
                        type="button"
                        disabled={b2Verifying !== null}
                        onClick={() => handleVerifyB2('full')}
                        className="rounded-xl bg-[#6D28D9] hover:bg-[#5B21B6] text-white px-4 py-2 text-xs font-semibold cursor-pointer disabled:opacity-50"
                      >
                        Tester la connexion
                      </button>
                      <button
                        type="button"
                        disabled={b2Verifying !== null}
                        onClick={() => handleVerifyB2('key_only')}
                        className="rounded-xl bg-[#F5F3FF] hover:bg-[#EDE9FE] text-[#5B21B6] border border-[#DDD6FE] px-4 py-2 text-xs font-semibold cursor-pointer disabled:opacity-50"
                      >
                        Vérifier clé
                      </button>
                    </div>
                  </form>
                )}
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                <div className="rounded-2xl bg-white border border-[#E8E5F2] p-6 space-y-3">
                  <div className="flex items-center gap-2">
                    <Database className="w-5 h-5 text-[#6D28D9]" />
                    <h3 className="font-display font-bold text-base text-[#120D1F]">Diagnostic stockage & R2</h3>
                  </div>
                  <p className="text-xs text-[#4A4260]">
                    Cloudflare R2 : <strong>{b2Status?.r2Configured ? 'Connecté (binding BOOKLY_MEDIA)' : 'Optionnel — prêt dans wrangler.jsonc'}</strong>
                  </p>
                  <p className="text-xs text-[#4A4260]">
                    Variables serveur B2 : <strong>{b2Status?.b2Configured ? `Actives (${b2Status.bucketName})` : 'Non détectées dans l’environnement'}</strong>
                  </p>
                  {!b2Status?.configured && b2Status?.missingVars && (
                    <p className="text-xs font-mono text-amber-700 bg-amber-50 p-3 rounded-xl">
                      Variables B2 manquantes : {b2Status.missingVars.join(', ')}
                    </p>
                  )}
                  <p className="text-xs text-[#5E5475]">Les données restent dans Firebase Firestore (aucune migration D1 ni suppression). Les clés secrètes restent exclusivement côté serveur.</p>

                  <div className="pt-2 space-y-3 border-t border-[#F1EEF8]">
                    <button
                      type="button"
                      disabled={testingStorage}
                      onClick={handleTestStorage}
                      className="rounded-xl bg-[#6D28D9] hover:bg-[#5B21B6] disabled:opacity-50 text-white px-4 py-2.5 text-xs font-semibold cursor-pointer transition-colors"
                    >
                      {testingStorage ? 'Test en cours...' : 'Tester le stockage'}
                    </button>

                    {storageTestResults && (
                      <div className="space-y-2 rounded-xl bg-[#F7F6FB] border border-[#E8E5F2] p-3.5">
                        <p className="text-[11px] font-semibold text-[#5E5475]">
                          Résultat du test ({storageTestedAt})
                        </p>
                        {storageTestResults.map((item) => (
                          <div key={item.label} className="text-xs space-y-0.5">
                            <p className="font-semibold flex items-center gap-1.5 text-[#120D1F]">
                              <span
                                className={`inline-block w-2 h-2 rounded-full shrink-0 ${
                                  item.status === 'ok'
                                    ? 'bg-emerald-500'
                                    : item.status === 'pending'
                                      ? 'bg-amber-500'
                                      : 'bg-rose-500'
                                }`}
                              />
                              <span>{item.label}</span>
                            </p>
                            <p className="text-[11px] text-[#5E5475] pl-3.5">{item.detail}</p>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>

                <div className="rounded-2xl bg-white border border-[#E8E5F2] p-6 space-y-3">
                  <div className="flex items-center gap-2">
                    <CreditCard className="w-5 h-5 text-[#6D28D9]" />
                    <h3 className="font-display font-bold text-base text-[#120D1F]">Paiements Stripe (Phase 2)</h3>
                  </div>
                  <p className="text-xs text-[#4A4260]">
                    Statut serveur : <strong>{stripeStatus?.configured ? 'Clé Stripe détectée' : 'Non configuré (prêt à connecter)'}</strong>
                  </p>
                  <p className="text-xs text-[#5E5475]">
                    Webhook : {stripeStatus?.webhookConfigured ? 'Configuré' : 'À ajouter (STRIPE_WEBHOOK_SECRET)'}. Aucune donnée de carte bancaire n’est stockée sur Bookly.
                  </p>
                </div>
              </div>
            </div>
          );
        })()}

        {tab === 'voice' && (
          <div className="space-y-6">
            <form onSubmit={handleSaveVoiceConfig} className="rounded-2xl bg-white border border-[#E8E5F2] p-6 space-y-5">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <h2 className="font-display font-bold text-xl text-[#120D1F]">Contrôle global BOOKLY VOICE (VoIP IA)</h2>
                  <p className="text-xs text-[#5E5475]">
                    Appels 100 % Internet (WebRTC / LiveKit) uniquement — aucun appel GSM ou téléphonie classique.
                  </p>
                </div>
                <label className="inline-flex items-center gap-2 text-xs font-semibold cursor-pointer bg-[#F5F3FF] px-3.5 py-2 rounded-xl text-[#5B21B6]">
                  <input
                    type="checkbox"
                    checked={voiceConfig.enabled}
                    onChange={(e) => setVoiceConfig({ ...voiceConfig, enabled: e.target.checked })}
                    className="w-4 h-4 accent-[#6D28D9]"
                  />
                  <span>{voiceConfig.enabled ? 'Bookly Voice ACTIF' : 'En pause'}</span>
                </label>
              </div>

              {voiceMsg && <div className="rounded-xl bg-emerald-50 border border-emerald-200 px-4 py-3 text-xs font-semibold text-emerald-800">{voiceMsg}</div>}
              {voiceErr && <div className="rounded-xl bg-rose-50 border border-rose-200 px-4 py-3 text-xs font-medium text-rose-700">{voiceErr}</div>}

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 text-xs">
                <div>
                  <label className="block font-semibold mb-1">Heure début autorisée</label>
                  <input type="time" value={voiceConfig.allowedHoursStart} onChange={(e) => setVoiceConfig({ ...voiceConfig, allowedHoursStart: e.target.value })} className="w-full rounded-xl border border-[#D4CDEE] px-3 py-2 font-mono" />
                </div>
                <div>
                  <label className="block font-semibold mb-1">Heure fin autorisée</label>
                  <input type="time" value={voiceConfig.allowedHoursEnd} onChange={(e) => setVoiceConfig({ ...voiceConfig, allowedHoursEnd: e.target.value })} className="w-full rounded-xl border border-[#D4CDEE] px-3 py-2 font-mono" />
                </div>
                <div>
                  <label className="block font-semibold mb-1">Rappel avant RDV (min)</label>
                  <input type="number" min="5" max="240" value={voiceConfig.reminderMinutesBefore} onChange={(e) => setVoiceConfig({ ...voiceConfig, reminderMinutesBefore: Number(e.target.value) })} className="w-full rounded-xl border border-[#D4CDEE] px-3 py-2 font-mono" />
                </div>
                <div>
                  <label className="block font-semibold mb-1">Voix IA</label>
                  <select value={voiceConfig.voiceName} onChange={(e) => setVoiceConfig({ ...voiceConfig, voiceName: e.target.value as VoiceGlobalConfig['voiceName'] })} className="w-full rounded-xl border border-[#D4CDEE] px-3 py-2 bg-white">
                    <option value="Aoede">Aoede (chaleureuse)</option>
                    <option value="Kore">Kore (professionnelle)</option>
                    <option value="Charon">Charon (posée)</option>
                    <option value="Fenrir">Fenrir (dynamique)</option>
                  </select>
                </div>
                <div>
                  <label className="block font-semibold mb-1">Langue par défaut</label>
                  <select value={voiceConfig.defaultLanguage} onChange={(e) => setVoiceConfig({ ...voiceConfig, defaultLanguage: e.target.value as 'fr' | 'en' | 'es' })} className="w-full rounded-xl border border-[#D4CDEE] px-3 py-2 bg-white">
                    <option value="fr">Français</option>
                    <option value="en">English</option>
                    <option value="es">Español</option>
                  </select>
                </div>
                <div>
                  <label className="block font-semibold mb-1">Plafond budget mensuel (€)</label>
                  <input type="number" min="0" value={voiceConfig.maxBudgetEur} onChange={(e) => setVoiceConfig({ ...voiceConfig, maxBudgetEur: Number(e.target.value) })} className="w-full rounded-xl border border-[#D4CDEE] px-3 py-2 font-mono" />
                </div>
                <div>
                  <label className="block font-semibold mb-1">Tentatives max.</label>
                  <input type="number" min="0" max="5" value={voiceConfig.maxRetries} onChange={(e) => setVoiceConfig({ ...voiceConfig, maxRetries: Number(e.target.value) })} className="w-full rounded-xl border border-[#D4CDEE] px-3 py-2 font-mono" />
                </div>
                <div>
                  <label className="block font-semibold mb-1">Rétention journaux (jours)</label>
                  <input type="number" min="0" max="365" value={voiceConfig.retentionDays} onChange={(e) => setVoiceConfig({ ...voiceConfig, retentionDays: Number(e.target.value) })} className="w-full rounded-xl border border-[#D4CDEE] px-3 py-2 font-mono" />
                </div>
                <div className="flex flex-col justify-center gap-2">
                  <label className="inline-flex items-center gap-2 cursor-pointer">
                    <input type="checkbox" checked={voiceConfig.autoPauseOnBudgetExceeded} onChange={(e) => setVoiceConfig({ ...voiceConfig, autoPauseOnBudgetExceeded: e.target.checked })} className="w-4 h-4 accent-[#6D28D9]" />
                    <span>Auto-pause si budget atteint</span>
                  </label>
                  <label className="inline-flex items-center gap-2 cursor-pointer">
                    <input type="checkbox" checked={voiceConfig.recordConversations} onChange={(e) => setVoiceConfig({ ...voiceConfig, recordConversations: e.target.checked })} className="w-4 h-4 accent-[#6D28D9]" />
                    <span>Conserver résumés (opt-in)</span>
                  </label>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-3">
                <button type="submit" disabled={voiceSaving} className="rounded-xl bg-[#6D28D9] hover:bg-[#5B21B6] text-white px-5 py-2.5 text-xs font-semibold cursor-pointer">
                  {voiceSaving ? 'Enregistrement...' : 'Enregistrer la configuration Voice'}
                </button>
                <button type="button" disabled={voiceTestingCall} onClick={handleDispatchTestVoipCall} className="rounded-xl border border-[#6D28D9] text-[#6D28D9] hover:bg-[#F5F3FF] px-4 py-2.5 text-xs font-semibold cursor-pointer">
                  {voiceTestingCall ? 'Test serveur...' : 'Tester le dispatch VoIP (serveur)'}
                </button>
                <span className="text-xs font-mono text-[#5E5475] tabular-nums">
                  Dépense estimée : {voiceConfig.currentSpendEur.toFixed(4)} € / {voiceConfig.maxBudgetEur.toFixed(2)} €
                </span>
              </div>
            </form>

            <BooklyCallPanel
              user={admin}
              title="BOOKLY CALL — Appels WebRTC & diagnostic infrastructure"
              contacts={(() => {
                const map = new Map<string, CallContactOption>();
                for (const s of salons) {
                  if (s.ownerId && s.ownerId !== admin.uid && !map.has(s.ownerId)) {
                    map.set(s.ownerId, {
                      uid: s.ownerId,
                      name: s.name,
                      subtitle: `Propriétaire · ${s.city || 'Salon'}`,
                      salonId: s.id,
                      salonName: s.name,
                    });
                  }
                }
                return Array.from(map.values()).slice(0, 30);
              })()}
            />

            <BooklyVoicePanel
              role="super_admin"
              language={voiceConfig.defaultLanguage}
              calls={voiceCalls}
            />
          </div>
        )}

        {tab === 'automations' && (
          <div className="space-y-6">
            <div className="rounded-2xl bg-white border border-[#E8E5F2] overflow-hidden">
              <div className="px-6 py-4 border-b border-[#E8E5F2] flex items-center justify-between">
                <h2 className="font-display font-bold text-base text-[#120D1F]">
                  Journal des automatisations idempotentes ({automationJobs.length})
                </h2>
                <span className="text-xs text-[#5E5475]">Anti-doublon actif</span>
              </div>
              {automationJobs.length === 0 ? (
                <p className="p-6 text-sm text-[#5E5475]">Aucun événement d’automatisation enregistré.</p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-xs">
                    <thead className="bg-[#F7F6FB] text-[#5E5475]">
                      <tr>
                        <th className="text-left px-4 py-2.5 font-semibold">Date</th>
                        <th className="text-left px-4 py-2.5 font-semibold">Événement</th>
                        <th className="text-left px-4 py-2.5 font-semibold">Détail</th>
                        <th className="text-left px-4 py-2.5 font-semibold">Statut</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#F1EEF8]">
                      {automationJobs.slice(0, 60).map((job) => (
                        <tr key={job.id}>
                          <td className="px-4 py-2.5 font-mono tabular-nums whitespace-nowrap">{(job.createdAt || '').slice(0, 16).replace('T', ' ')}</td>
                          <td className="px-4 py-2.5 font-mono text-[#6D28D9]">{job.eventType}</td>
                          <td className="px-4 py-2.5 text-[#120D1F]">{job.payloadSummary}</td>
                          <td className="px-4 py-2.5 font-semibold text-emerald-700">{job.status}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            <div className="rounded-2xl bg-white border border-[#E8E5F2] overflow-hidden">
              <div className="px-6 py-4 border-b border-[#E8E5F2] flex items-center gap-2">
                <Flag className="w-4 h-4 text-rose-600" />
                <h2 className="font-display font-bold text-base text-[#120D1F]">
                  Signalements de modération ({reportsList.length})
                </h2>
              </div>
              {reportsList.length === 0 ? (
                <p className="p-6 text-sm text-[#5E5475]">Aucun signalement reçu.</p>
              ) : (
                <div className="divide-y divide-[#F1EEF8]">
                  {reportsList.map((rep) => (
                    <div key={rep.id} className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
                      <div>
                        <p className="font-bold text-[#120D1F]">{rep.salonName || 'Salon'} — {rep.reason}</p>
                        {rep.details && <p className="text-[#5E5475] mt-0.5">{rep.details}</p>}
                        <p className="text-[11px] text-[#6B6182] mt-0.5">Par {rep.reporterName || rep.reporterUid} · {(rep.createdAt || '').slice(0, 10)}</p>
                      </div>
                      <div className="flex items-center gap-2">
                        <span className="px-2.5 py-1 rounded-lg bg-[#F5F3FF] text-[#5B21B6] font-semibold">{rep.status}</span>
                        {rep.status !== 'resolved' && (
                          <button
                            type="button"
                            onClick={async () => {
                              await updateDoc(doc(db, 'reports', rep.id), { status: 'resolved' });
                              setReportsList((prev) => prev.map((r) => (r.id === rep.id ? { ...r, status: 'resolved' } : r)));
                            }}
                            className="rounded-lg bg-emerald-600 text-white px-3 py-1 font-semibold cursor-pointer"
                          >
                            Résolu
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}
      </main>
    </div>
  );
};
