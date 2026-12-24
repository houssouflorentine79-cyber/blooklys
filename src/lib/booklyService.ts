import {
  collection,
  doc,
  runTransaction,
  setDoc,
  updateDoc,
  deleteDoc,
  addDoc,
  getDocs,
  query,
  where,
  limit,
  increment,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from './firebase';
import {
  BOOKLY_ASSETS,
  type Booking,
  type DayHours,
  type PlatformConfig,
  type Salon,
  type ServiceItem,
  type StaffMember,
  type SalonPost,
} from '../types/bookly';

export const DEFAULT_HOURS: DayHours[] = [
  { day: 'Lundi', open: '09:00', close: '20:00', closed: false },
  { day: 'Mardi', open: '09:00', close: '20:00', closed: false },
  { day: 'Mercredi', open: '09:00', close: '20:00', closed: false },
  { day: 'Jeudi', open: '09:00', close: '20:00', closed: false },
  { day: 'Vendredi', open: '09:00', close: '20:00', closed: false },
  { day: 'Samedi', open: '08:30', close: '18:00', closed: false },
  { day: 'Dimanche', open: '10:00', close: '16:00', closed: true },
];

export const DEFAULT_PLATFORM_CONFIG: PlatformConfig = {
  phase: 1,
  phase2Date: '',
  subscriptionPriceEur: 15,
  subscriptionMonths: 3,
  trialDays: 30,
};

export function generateTicketCode(): string {
  const year = new Date().getFullYear();
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let rand = '';
  const bytes = new Uint8Array(6);
  crypto.getRandomValues(bytes);
  for (let i = 0; i < 6; i++) {
    rand += alphabet[bytes[i] % alphabet.length];
  }
  return `BK-${year}-${rand}`;
}

export function buildSlotKey(salonId: string, staffId: string, date: string, time: string): string {
  return `${salonId}__${staffId}__${date}__${time.replace(':', '-')}`.replace(/[^a-zA-Z0-9_-]/g, '_');
}

export function generateTimeSlots(open = '09:00', close = '19:30', stepMin = 30): string[] {
  const [oh, om] = open.split(':').map(Number);
  const [ch, cm] = close.split(':').map(Number);
  const start = oh * 60 + om;
  const end = ch * 60 + cm;
  const slots: string[] = [];
  for (let m = start; m < end; m += stepMin) {
    const h = String(Math.floor(m / 60)).padStart(2, '0');
    const min = String(m % 60).padStart(2, '0');
    slots.push(`${h}:${min}`);
  }
  return slots;
}

export async function createAtomicBooking(params: {
  salon: Salon;
  service: ServiceItem;
  staff: StaffMember;
  clientId: string;
  clientName: string;
  clientEmail?: string;
  clientPhone?: string;
  date: string;
  time: string;
  notes?: string;
}): Promise<Booking> {
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    throw new Error('Connexion Internet requise : impossible de confirmer une réservation hors ligne.');
  }

  // Step 1: Verify slot format and date server-side
  const serverRes = await fetch('/api/bookings/verify-slot', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      salonId: params.salon.id,
      staffId: params.staff.id,
      date: params.date,
      time: params.time,
    }),
  });
  const serverData = await serverRes.json();
  if (!serverRes.ok || !serverData.ok) {
    throw new Error(serverData.error || 'Créneau invalide ou déjà passé.');
  }

  const slotKey = buildSlotKey(params.salon.id, params.staff.id, params.date, params.time);
  const bookingId = `bk_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  const ticketCode = generateTicketCode();
  const now = new Date().toISOString();

  const bookingPayload: Omit<Booking, 'id'> = {
    ticketCode,
    salonId: params.salon.id,
    salonName: params.salon.name,
    salonOwnerId: params.salon.ownerId,
    clientId: params.clientId,
    clientName: params.clientName.slice(0, 120),
    clientEmail: (params.clientEmail || '').slice(0, 180),
    clientPhone: (params.clientPhone || '').slice(0, 40),
    serviceId: params.service.id,
    serviceName: params.service.name.slice(0, 120),
    staffId: params.staff.id,
    staffName: params.staff.name.slice(0, 120),
    priceEur: params.service.priceEur,
    durationMin: params.service.durationMin,
    date: params.date,
    time: params.time,
    slotKey,
    status: 'confirmed',
    paymentStatus: 'pay_on_site',
    reminderSent30m: false,
    notes: (params.notes || '').slice(0, 400),
    createdAt: now,
    updatedAt: now,
  };

  try {
    await runTransaction(db, async (tx) => {
      const slotRef = doc(db, 'bookingSlots', slotKey);
      const slotSnap = await tx.get(slotRef);
      if (slotSnap.exists()) {
        throw new Error('Ce créneau vient d’être réservé par un autre client. Veuillez en choisir un autre.');
      }
      const bookingRef = doc(db, 'bookings', bookingId);
      tx.set(slotRef, {
        salonId: params.salon.id,
        staffId: params.staff.id,
        date: params.date,
        time: params.time,
        bookingId,
        createdBy: params.clientId,
      });
      tx.set(bookingRef, bookingPayload);
    });

    // Best-effort confirmation notifications for client & salon owner + loyalty points (+10)
    await setDoc(doc(db, 'notifications', `notif_c_${bookingId}`), {
      recipientUid: params.clientId,
      type: 'booking_confirmed',
      title: 'Réservation confirmée',
      message: `${params.service.name} chez ${params.salon.name} le ${params.date} à ${params.time}. Ticket : ${ticketCode}.`,
      read: false,
      createdAt: now,
    }).catch(() => {});

    if (params.salon.ownerId && params.salon.ownerId !== params.clientId) {
      await setDoc(doc(db, 'notifications', `notif_s_${bookingId}`), {
        recipientUid: params.salon.ownerId,
        type: 'booking_confirmed',
        title: 'Nouvelle réservation reçue',
        message: `${params.clientName} a réservé ${params.service.name} (${params.staff.name}) le ${params.date} à ${params.time}.`,
        read: false,
        createdAt: now,
      }).catch(() => {});
    }

    await updateDoc(doc(db, 'users', params.clientId), {
      loyaltyPoints: increment(10),
      updatedAt: now,
    }).catch(() => {});

    return { id: bookingId, ...bookingPayload };
  } catch (err) {
    if (err instanceof Error && err.message.includes('vient d’être réservé')) {
      throw err;
    }
    handleFirestoreError(err, OperationType.WRITE, 'bookings');
  }
}

export async function cancelBookingAndReleaseSlot(booking: Booking, reason?: 'cancelled' | 'staff_unavailable'): Promise<void> {
  const newStatus = reason || 'cancelled';
  const now = new Date().toISOString();
  try {
    await updateDoc(doc(db, 'bookings', booking.id), {
      status: newStatus,
      updatedAt: now,
    });
    await deleteDoc(doc(db, 'bookingSlots', booking.slotKey)).catch(() => {});

    // Notify client if salon reported unavailability
    if (newStatus === 'staff_unavailable' && booking.clientId) {
      await setDoc(doc(db, 'notifications', `notif_unav_${booking.id}`), {
        recipientUid: booking.clientId,
        type: 'staff_unavailable',
        title: 'Empêchement signalé par le salon',
        message: `${booking.staffName} (${booking.salonName}) est indisponible le ${booking.date} à ${booking.time}. Vous pouvez choisir un autre créneau.`,
        read: false,
        createdAt: now,
      }).catch(() => {});
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `bookings/${booking.id}`);
  }
}

export async function getOccupiedSlots(salonId: string, staffId: string, date: string): Promise<string[]> {
  try {
    const q = query(
      collection(db, 'bookingSlots'),
      where('salonId', '==', salonId),
      limit(100),
    );
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => d.data())
      .filter((d) => d.staffId === staffId && d.date === date)
      .map((d) => String(d.time));
  } catch {
    return [];
  }
}

export async function logAdminAction(actorUid: string, actorEmail: string, action: string, summary: string) {
  try {
    await addDoc(collection(db, 'auditLogs'), {
      actorUid,
      actorEmail,
      action: action.slice(0, 100),
      summary: summary.slice(0, 400),
      createdAt: new Date().toISOString(),
    });
  } catch {
    // Non-blocking audit log
  }
}

export function exportCsv(filename: string, rows: Array<Record<string, unknown>>) {
  if (!rows.length) return;
  const headers = Object.keys(rows[0]);
  const escape = (val: unknown) => `"${String(val ?? '').replace(/"/g, '""')}"`;
  const csv = [headers.join(','), ...rows.map((row) => headers.map((h) => escape(row[h])).join(','))].join('\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export const TEST_SALON_IDS = ['salon-elegance', 'studio-lumiere', 'atelier-barber'] as const;

export async function deleteSalonAndSubcollections(salonId: string): Promise<void> {
  const subcols = ['services', 'staff', 'posts', 'reviews'] as const;
  for (const sub of subcols) {
    const snap = await getDocs(collection(db, 'salons', salonId, sub));
    for (const d of snap.docs) {
      await deleteDoc(doc(db, 'salons', salonId, sub, d.id)).catch(() => {});
    }
  }
  await deleteDoc(doc(db, 'salons', salonId));
}

export async function deleteTestSalons(): Promise<number> {
  let deleted = 0;
  for (const id of TEST_SALON_IDS) {
    try {
      await deleteSalonAndSubcollections(id);
      deleted += 1;
    } catch {
      // Skip if already deleted
    }
  }
  return deleted;
}

// Legacy helper kept inert from UI so test salons are not re-created automatically
export async function seedInitialSalons(adminUid: string): Promise<void> {
  const now = new Date().toISOString();

  const starterSalons: Array<{
    salon: Omit<Salon, 'id'>;
    id: string;
    services: Array<Omit<ServiceItem, 'id'>>;
    staff: Array<Omit<StaffMember, 'id'>>;
    posts: Array<Omit<SalonPost, 'id'>>;
  }> = [
    {
      id: 'salon-elegance',
      salon: {
        slug: 'salon-elegance',
        name: 'Salon Élégance',
        tagline: 'Haute coiffure, tresses d’art et soins capillaires d’exception',
        description:
          'Installé au cœur de la ville, Salon Élégance associe savoir-faire artisanal, diagnostic capillaire personnalisé et ambiance feutrée pour sublimer chaque texture de cheveux.',
        address: '123 Rue de la Beauté',
        city: 'Paris',
        phone: '+33 1 42 55 01 23',
        email: 'contact@salon-elegance.fr',
        logoUrl: '',
        coverUrl: BOOKLY_ASSETS.salonElegance,
        categories: ['Coupe', 'Tresses', 'Brushing', 'Coloration'],
        galleryUrls: [BOOKLY_ASSETS.salonElegance, BOOKLY_ASSETS.heroBraids],
        hours: DEFAULT_HOURS,
        closedDates: [],
        ownerId: adminUid,
        status: 'active',
        verified: true,
        subscriptionStatus: 'free_phase1',
        rating: 4.9,
        reviewCount: 0,
        createdAt: now,
        updatedAt: now,
      },
      services: [
        { name: 'Coupe Signature & Brushing', category: 'Coupe', description: 'Diagnostic, shampooing soin, coupe structurée et coiffage.', priceEur: 55, durationMin: 60, active: true },
        { name: 'Tresses Cornrows / Box Braids', category: 'Tresses', description: 'Tressage précis avec finition hydratante et protection des longueurs.', priceEur: 95, durationMin: 180, active: true },
        { name: 'Coloration Lumière & Soin', category: 'Coloration', description: 'Couleur sur-mesure sans ammoniaque et masque profond.', priceEur: 85, durationMin: 90, active: true },
        { name: 'Brushing Volume Soie', category: 'Brushing', description: 'Mise en forme brillante longue tenue.', priceEur: 35, durationMin: 40, active: true },
      ],
      staff: [
        { name: 'Nadia Diallo', role: 'Directrice Artistique', photoUrl: BOOKLY_ASSETS.stylist1, specialties: ['Tresses', 'Soins', 'Coloration'], unavailableDates: [], available: true },
        { name: 'Julien Moreau', role: 'Coiffeur Coloriste', photoUrl: BOOKLY_ASSETS.stylist2, specialties: ['Coupe', 'Coloration'], unavailableDates: [], available: true },
      ],
      posts: [
        {
          title: 'Nouvelle carte de soins botaniques',
          body: 'Découvrez notre rituel d’hydratation intense aux huiles végétales bio, offert sur votre prochaine prestation complète.',
          type: 'promo',
          mediaUrl: BOOKLY_ASSETS.salonElegance,
          authorId: adminUid,
          createdAt: now,
        },
      ],
    },
    {
      id: 'studio-lumiere',
      salon: {
        slug: 'studio-lumiere',
        name: 'Studio Lumière',
        tagline: 'Éclat parisien, balayages subtils et coupes modernes',
        description:
          'Un espace lumineux et minimaliste pensé pour des rendez-vous apaisants. Spécialistes des balayages naturels et des coupes faciles à vivre.',
        address: '48 Avenue des Lilas',
        city: 'Lyon',
        phone: '+33 4 72 18 44 10',
        email: 'bonjour@studio-lumiere.fr',
        logoUrl: '',
        coverUrl: BOOKLY_ASSETS.salonLumiere,
        categories: ['Coloration', 'Brushing', 'Soins'],
        galleryUrls: [BOOKLY_ASSETS.salonLumiere],
        hours: DEFAULT_HOURS,
        closedDates: [],
        ownerId: adminUid,
        status: 'active',
        verified: true,
        subscriptionStatus: 'free_phase1',
        rating: 4.8,
        reviewCount: 0,
        createdAt: now,
        updatedAt: now,
      },
      services: [
        { name: 'Balayage Soleil', category: 'Coloration', description: 'Éclaircissement naturel fondu et gloss brillance.', priceEur: 120, durationMin: 150, active: true },
        { name: 'Coupe Femme & Coiffage', category: 'Coupe', description: 'Coupe adaptée à la morphologie et coiffage naturel.', priceEur: 49, durationMin: 50, active: true },
        { name: 'Rituel Gloss & Massage', category: 'Soins', description: 'Soin miroir haute brillance avec massage crânien.', priceEur: 42, durationMin: 45, active: true },
      ],
      staff: [
        { name: 'Camille Laurent', role: 'Maître Coloriste', photoUrl: BOOKLY_ASSETS.stylist1, specialties: ['Coloration', 'Balayage'], unavailableDates: [], available: true },
      ],
      posts: [
        {
          title: 'Ouverture des créneaux du samedi matin',
          body: 'Réservez désormais dès 8h30 chaque samedi directement depuis Bookly avec confirmation instantanée.',
          type: 'news',
          mediaUrl: BOOKLY_ASSETS.salonLumiere,
          authorId: adminUid,
          createdAt: now,
        },
      ],
    },
    {
      id: 'atelier-barber',
      salon: {
        slug: 'atelier-barber',
        name: 'Atelier Barber Club',
        tagline: 'Coupes précises, dégradés américains et rituel barbe chaude',
        description:
          'Un salon masculin contemporain où précision des lignes, serviette chaude et produits naturels se rencontrent pour une expérience sur-mesure.',
        address: '17 Rue Saint-Jean',
        city: 'Montréal',
        phone: '+1 514 555 0198',
        email: 'rdv@atelier-barber.com',
        logoUrl: '',
        coverUrl: BOOKLY_ASSETS.salonAtelier,
        categories: ['Coupe Homme', 'Barbe', 'Soins'],
        galleryUrls: [BOOKLY_ASSETS.salonAtelier],
        hours: DEFAULT_HOURS,
        closedDates: [],
        ownerId: adminUid,
        status: 'active',
        verified: true,
        subscriptionStatus: 'free_phase1',
        rating: 4.9,
        reviewCount: 0,
        createdAt: now,
        updatedAt: now,
      },
      services: [
        { name: 'Dégradé & Finitions Rasoir', category: 'Coupe Homme', description: 'Fade propre, contours précis et coiffage mat.', priceEur: 32, durationMin: 35, active: true },
        { name: 'Taille Barbe & Serviette Chaude', category: 'Barbe', description: 'Sculpture de barbe, huiles essentielles et serviette chaude.', priceEur: 25, durationMin: 30, active: true },
        { name: 'Formule Complète Coupe + Barbe', category: 'Coupe Homme', description: 'Le rituel intégral avec soin visage.', priceEur: 52, durationMin: 60, active: true },
      ],
      staff: [
        { name: 'Marc-Antoine Roy', role: 'Maître Barbier', photoUrl: BOOKLY_ASSETS.stylist2, specialties: ['Coupe Homme', 'Barbe'], unavailableDates: [], available: true },
      ],
      posts: [
        {
          title: 'Nouvelle gamme d’huiles pour barbe',
          body: 'Disponibles au salon : notes cèdre, bergamote et vétiver pour un entretien quotidien naturel.',
          type: 'photo',
          mediaUrl: BOOKLY_ASSETS.salonAtelier,
          authorId: adminUid,
          createdAt: now,
        },
      ],
    },
  ];

  for (const item of starterSalons) {
    await setDoc(doc(db, 'salons', item.id), item.salon);
    for (let i = 0; i < item.services.length; i++) {
      await setDoc(doc(db, 'salons', item.id, 'services', `srv_${i + 1}`), item.services[i]);
    }
    for (let i = 0; i < item.staff.length; i++) {
      await setDoc(doc(db, 'salons', item.id, 'staff', `stf_${i + 1}`), item.staff[i]);
    }
    for (let i = 0; i < item.posts.length; i++) {
      await setDoc(doc(db, 'salons', item.id, 'posts', `pst_${i + 1}`), item.posts[i]);
    }
  }
}
