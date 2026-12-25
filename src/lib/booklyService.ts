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
  type AutomationEventType,
  type Booking,
  type BookingStatus,
  type DayHours,
  type NotificationType,
  type PlatformConfig,
  type Salon,
  type ServiceItem,
  type StaffMember,
  type SalonPost,
  type VoiceGlobalConfig,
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

export const DEFAULT_VOICE_CONFIG: VoiceGlobalConfig = {
  enabled: false,
  allowedHoursStart: '08:00',
  allowedHoursEnd: '21:00',
  reminderMinutesBefore: 30,
  voiceName: 'Aoede',
  defaultLanguage: 'fr',
  supportedLanguages: ['fr', 'en', 'es'],
  maxBudgetEur: 20,
  currentSpendEur: 0,
  maxRetries: 2,
  autoPauseOnBudgetExceeded: true,
  recordConversations: false,
  retentionDays: 30,
  provider: 'livekit_webrtc',
};

export const BOOKING_STATUS_META: Record<
  BookingStatus,
  { label: string; badgeClass: string }
> = {
  confirmed: { label: 'Confirmée', badgeClass: 'text-emerald-700 bg-emerald-50 border-emerald-200' },
  on_the_way: { label: 'En route', badgeClass: 'text-sky-700 bg-sky-50 border-sky-200' },
  arrived: { label: 'Client arrivé', badgeClass: 'text-[#5B21B6] bg-[#F5F3FF] border-[#C4B5FD]' },
  waiting: { label: 'En attente', badgeClass: 'text-amber-700 bg-amber-50 border-amber-200' },
  in_progress: { label: 'En cours', badgeClass: 'text-indigo-700 bg-indigo-50 border-indigo-200' },
  completed: { label: 'Terminée', badgeClass: 'text-emerald-800 bg-emerald-100 border-emerald-300' },
  cancelled: { label: 'Annulée', badgeClass: 'text-rose-700 bg-rose-50 border-rose-200' },
  no_show: { label: 'Non présenté', badgeClass: 'text-amber-800 bg-amber-100 border-amber-300' },
  staff_unavailable: { label: 'Coiffeur empêché', badgeClass: 'text-orange-700 bg-orange-50 border-orange-200' },
};

const FRENCH_WEEKDAYS = ['Dimanche', 'Lundi', 'Mardi', 'Mercredi', 'Jeudi', 'Vendredi', 'Samedi'];

function hhmmToMin(hhmm: string): number {
  const [h, m] = (hhmm || '00:00').split(':').map(Number);
  return (Number.isFinite(h) ? h : 0) * 60 + (Number.isFinite(m) ? m : 0);
}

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
  const start = hhmmToMin(open);
  const end = hhmmToMin(close);
  const slots: string[] = [];
  for (let m = start; m < end; m += stepMin) {
    const h = String(Math.floor(m / 60)).padStart(2, '0');
    const min = String(m % 60).padStart(2, '0');
    slots.push(`${h}:${min}`);
  }
  return slots;
}

export interface SmartSlotResult {
  slots: string[];
  unavailableReason: string | null;
}

/**
 * Generates truly available time slots honoring:
 * - Salon opening hours & closedDates
 * - Staff workStart/workEnd, breakStart/breakEnd, offDays & unavailableDates
 * - Service durationMin + prepBufferMin (salon or service level)
 * - Existing occupied start times (with overlap awareness)
 */
export function generateSmartTimeSlots(params: {
  salon: Salon;
  staff: StaffMember | null;
  service: ServiceItem | null;
  date: string;
  occupiedTimes: string[];
  stepMin?: number;
}): SmartSlotResult {
  const { salon, staff, service, date, occupiedTimes, stepMin = 30 } = params;
  if (!date) return { slots: [], unavailableReason: 'Sélectionnez une date.' };
  if ((salon.closedDates || []).includes(date)) {
    return { slots: [], unavailableReason: 'Le salon est fermé exceptionnellement à cette date.' };
  }

  const parsedDate = new Date(`${date}T12:00:00`);
  const dayName = Number.isNaN(parsedDate.getTime()) ? '' : FRENCH_WEEKDAYS[parsedDate.getDay()];
  const hoursList = salon.hours && salon.hours.length > 0 ? salon.hours : DEFAULT_HOURS;
  const dayHours = hoursList.find((h) => h.day.toLowerCase() === dayName.toLowerCase());
  if (dayHours && dayHours.closed) {
    return { slots: [], unavailableReason: `Le salon est fermé le ${dayHours.day}.` };
  }

  if (staff) {
    if (!staff.available) {
      return { slots: [], unavailableReason: `${staff.name} n’est pas disponible actuellement.` };
    }
    if ((staff.unavailableDates || []).includes(date)) {
      return { slots: [], unavailableReason: `${staff.name} a signalé un empêchement à cette date.` };
    }
    if (dayName && (staff.offDays || []).some((d) => d.toLowerCase() === dayName.toLowerCase())) {
      return { slots: [], unavailableReason: `${staff.name} est en repos le ${dayName}.` };
    }
  }

  const salonOpen = hhmmToMin(dayHours?.open || '09:00');
  const salonClose = hhmmToMin(dayHours?.close || '19:30');
  const workStart = staff?.workStart ? Math.max(salonOpen, hhmmToMin(staff.workStart)) : salonOpen;
  const workEnd = staff?.workEnd ? Math.min(salonClose, hhmmToMin(staff.workEnd)) : salonClose;

  if (workEnd <= workStart) {
    return { slots: [], unavailableReason: 'Aucun horaire disponible pour ce coiffeur ce jour.' };
  }

  const breakStart = staff?.breakStart ? hhmmToMin(staff.breakStart) : null;
  const breakEnd = staff?.breakEnd ? hhmmToMin(staff.breakEnd) : null;
  const serviceDur = Math.max(15, Number(service?.durationMin || 30));
  const prepBuffer = Math.max(0, Number(service?.prepBufferMin ?? salon.prepBufferMin ?? 0));
  const totalBlockMin = serviceDur + prepBuffer;

  const occupiedMins = occupiedTimes.map(hhmmToMin);
  const now = new Date();
  const todayIso = now.toISOString().slice(0, 10);
  const nowMin = now.getHours() * 60 + now.getMinutes();

  const slots: string[] = [];
  for (let m = workStart; m + serviceDur <= workEnd; m += stepMin) {
    // Skip past slots today
    if (date === todayIso && m <= nowMin + 5) continue;
    // Skip staff break overlap
    if (breakStart !== null && breakEnd !== null && breakEnd > breakStart) {
      const overlapsBreak = m < breakEnd && m + serviceDur > breakStart;
      if (overlapsBreak) continue;
    }
    // Check overlap with occupied slots (default 30 min window per locked slot)
    const overlapsOccupied = occupiedMins.some(
      (occ) => m < occ + stepMin && m + totalBlockMin > occ,
    );
    if (overlapsOccupied) continue;

    const h = String(Math.floor(m / 60)).padStart(2, '0');
    const min = String(m % 60).padStart(2, '0');
    slots.push(`${h}:${min}`);
  }

  if (slots.length === 0) {
    return { slots: [], unavailableReason: 'Aucun créneau libre restant à cette date.' };
  }
  return { slots, unavailableReason: null };
}

export function canClientModifyBooking(booking: Booking, salon?: Salon | null): { allowed: boolean; reason?: string } {
  if (!['confirmed', 'on_the_way'].includes(booking.status)) {
    return { allowed: false, reason: 'Ce rendez-vous ne peut plus être modifié.' };
  }
  if (salon && salon.allowModification === false) {
    return { allowed: false, reason: 'Ce salon n’autorise pas la modification en ligne.' };
  }
  const minHours = salon?.cancellationHoursBefore ?? 2;
  const apptMs = new Date(`${booking.date}T${booking.time}:00`).getTime();
  if (!Number.isNaN(apptMs) && minHours > 0) {
    const diffHours = (apptMs - Date.now()) / 3600000;
    if (diffHours < minHours) {
      return {
        allowed: false,
        reason: `Modification/annulation impossible moins de ${minHours}h avant le rendez-vous.`,
      };
    }
  }
  return { allowed: true };
}

export async function dispatchAutomationEvent(params: {
  eventType: AutomationEventType;
  idempotencyKey: string;
  salonId?: string;
  salonOwnerId?: string;
  clientId?: string;
  bookingId?: string;
  payloadSummary: string;
}): Promise<void> {
  const now = new Date().toISOString();
  const safeKey = params.idempotencyKey.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 120);
  try {
    await setDoc(doc(db, 'automationJobs', `job_${safeKey}`), {
      eventType: params.eventType,
      idempotencyKey: params.idempotencyKey.slice(0, 180),
      salonId: params.salonId || '',
      salonOwnerId: params.salonOwnerId || '',
      clientId: params.clientId || '',
      bookingId: params.bookingId || '',
      status: 'processed',
      attempts: 1,
      maxAttempts: 3,
      payloadSummary: params.payloadSummary.slice(0, 400),
      createdAt: now,
      updatedAt: now,
    });
  } catch {
    // Non-blocking audit/automation log
  }
  // Best-effort server notification hook
  fetch('/api/automations/dispatch', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
  }).catch(() => {});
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

  // Step 2: Check overlap with existing occupied slots for service duration + prep buffer
  const existingOccupied = await getOccupiedSlots(params.salon.id, params.staff.id, params.date);
  const startMin = hhmmToMin(params.time);
  const totalBlock = Math.max(15, params.service.durationMin) + Math.max(0, params.service.prepBufferMin ?? params.salon.prepBufferMin ?? 0);
  const overlaps = existingOccupied.some((occ) => {
    const occMin = hhmmToMin(occ);
    return startMin < occMin + 30 && startMin + totalBlock > occMin;
  });
  if (overlaps) {
    throw new Error('Ce créneau chevauche un autre rendez-vous existant. Choisissez une autre heure.');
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
    salonAddress: `${params.salon.address ? `${params.salon.address}, ` : ''}${params.salon.city}`.slice(0, 240),
    salonPhone: (params.salon.phone || '').slice(0, 40),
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
    prepBufferMin: Math.max(0, params.service.prepBufferMin ?? params.salon.prepBufferMin ?? 0),
    date: params.date,
    time: params.time,
    slotKey,
    status: 'confirmed',
    paymentStatus: 'pay_on_site',
    reminderSent30m: false,
    rescheduleCount: 0,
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

    await dispatchAutomationEvent({
      eventType: 'booking_created',
      idempotencyKey: `booking_created_${bookingId}`,
      salonId: params.salon.id,
      salonOwnerId: params.salon.ownerId,
      clientId: params.clientId,
      bookingId,
      payloadSummary: `${params.clientName} — ${params.service.name} (${params.date} ${params.time})`,
    });

    return { id: bookingId, ...bookingPayload };
  } catch (err) {
    if (err instanceof Error && (err.message.includes('vient d’être réservé') || err.message.includes('chevauche'))) {
      throw err;
    }
    handleFirestoreError(err, OperationType.WRITE, 'bookings');
  }
}

export async function updateBookingAntiWaitStatus(
  booking: Booking,
  newStatus: BookingStatus,
  extra?: {
    estimatedWaitMin?: number;
    clientLateConfirmed?: boolean;
    notifyRecipientUid?: string;
    notificationTitle?: string;
    notificationMessage?: string;
    notificationType?: NotificationType;
    automationEvent?: AutomationEventType;
  },
): Promise<void> {
  const now = new Date().toISOString();
  const patch: Record<string, unknown> = {
    status: newStatus,
    updatedAt: now,
  };
  if (newStatus === 'arrived') {
    patch.arrivedAt = now;
  }
  if (typeof extra?.estimatedWaitMin === 'number') {
    patch.estimatedWaitMin = Math.max(0, Math.min(240, Math.round(extra.estimatedWaitMin)));
  }
  if (typeof extra?.clientLateConfirmed === 'boolean') {
    patch.clientLateConfirmed = extra.clientLateConfirmed;
  }

  await updateDoc(doc(db, 'bookings', booking.id), patch);

  if (extra?.notifyRecipientUid && extra.notificationTitle && extra.notificationMessage) {
    await setDoc(doc(db, 'notifications', `notif_${newStatus}_${booking.id}_${Date.now()}`), {
      recipientUid: extra.notifyRecipientUid,
      type: extra.notificationType || 'system',
      title: extra.notificationTitle.slice(0, 140),
      message: extra.notificationMessage.slice(0, 400),
      read: false,
      createdAt: now,
    }).catch(() => {});
  }

  if (extra?.automationEvent) {
    await dispatchAutomationEvent({
      eventType: extra.automationEvent,
      idempotencyKey: `${extra.automationEvent}_${booking.id}_${now.slice(0, 16)}`,
      salonId: booking.salonId,
      salonOwnerId: booking.salonOwnerId,
      clientId: booking.clientId,
      bookingId: booking.id,
      payloadSummary: `${booking.ticketCode} -> ${newStatus}${extra.estimatedWaitMin !== undefined ? ` (attente ${extra.estimatedWaitMin} min)` : ''}`,
    });
  }
}

export async function reportSalonDelay(
  booking: Booking,
  delayMinutes: number,
  message?: string,
): Promise<void> {
  const cleanMin = Math.max(0, Math.min(240, Math.round(delayMinutes)));
  const cleanMsg = (message || `Retard estimé de ${cleanMin} minutes au salon.`).slice(0, 300);
  const now = new Date().toISOString();
  await updateDoc(doc(db, 'bookings', booking.id), {
    delayMinutes: cleanMin,
    estimatedWaitMin: cleanMin,
    delayMessage: cleanMsg,
    updatedAt: now,
  });
  await setDoc(doc(db, 'notifications', `notif_delay_${booking.id}_${Date.now()}`), {
    recipientUid: booking.clientId,
    type: 'salon_delay',
    title: `Retard signalé (+${cleanMin} min)`,
    message: `${booking.salonName} : ${cleanMsg}`.slice(0, 400),
    read: false,
    createdAt: now,
  }).catch(() => {});
  await dispatchAutomationEvent({
    eventType: 'salon_delay',
    idempotencyKey: `salon_delay_${booking.id}_${cleanMin}_${now.slice(0, 16)}`,
    salonId: booking.salonId,
    salonOwnerId: booking.salonOwnerId,
    clientId: booking.clientId,
    bookingId: booking.id,
    payloadSummary: `Retard +${cleanMin} min pour ${booking.ticketCode}`,
  });
}

export async function proposeAlternativeSlot(
  booking: Booking,
  proposedDate: string,
  proposedTime: string,
): Promise<void> {
  const now = new Date().toISOString();
  await updateDoc(doc(db, 'bookings', booking.id), {
    proposedSlotDate: proposedDate,
    proposedSlotTime: proposedTime,
    status: 'staff_unavailable',
    updatedAt: now,
  });
  await deleteDoc(doc(db, 'bookingSlots', booking.slotKey)).catch(() => {});
  await setDoc(doc(db, 'notifications', `notif_prop_${booking.id}_${Date.now()}`), {
    recipientUid: booking.clientId,
    type: 'reschedule_proposed',
    title: 'Nouveau créneau proposé',
    message: `${booking.salonName} vous propose le ${proposedDate} à ${proposedTime} en remplacement du ${booking.date} à ${booking.time}.`,
    read: false,
    createdAt: now,
  }).catch(() => {});
  await dispatchAutomationEvent({
    eventType: 'staff_unavailable',
    idempotencyKey: `propose_slot_${booking.id}_${proposedDate}_${proposedTime}`,
    salonId: booking.salonId,
    salonOwnerId: booking.salonOwnerId,
    clientId: booking.clientId,
    bookingId: booking.id,
    payloadSummary: `Nouveau créneau proposé : ${proposedDate} ${proposedTime}`,
  });
}

export async function rescheduleBookingAtomic(
  booking: Booking,
  newDate: string,
  newTime: string,
  actorUid: string,
): Promise<Booking> {
  const newSlotKey = buildSlotKey(booking.salonId, booking.staffId, newDate, newTime);
  const now = new Date().toISOString();
  const nextCount = (booking.rescheduleCount || 0) + 1;

  await runTransaction(db, async (tx) => {
    const newSlotRef = doc(db, 'bookingSlots', newSlotKey);
    const snap = await tx.get(newSlotRef);
    if (snap.exists()) {
      throw new Error('Ce nouveau créneau vient d’être pris. Veuillez en choisir un autre.');
    }
    tx.set(newSlotRef, {
      salonId: booking.salonId,
      staffId: booking.staffId,
      date: newDate,
      time: newTime,
      bookingId: booking.id,
      createdBy: actorUid,
    });
    tx.update(doc(db, 'bookings', booking.id), {
      date: newDate,
      time: newTime,
      slotKey: newSlotKey,
      status: 'confirmed',
      proposedSlotDate: '',
      proposedSlotTime: '',
      rescheduleCount: nextCount,
      updatedAt: now,
    });
    if (booking.slotKey && booking.slotKey !== newSlotKey) {
      tx.delete(doc(db, 'bookingSlots', booking.slotKey));
    }
  });

  await setDoc(doc(db, 'notifications', `notif_resch_${booking.id}_${Date.now()}`), {
    recipientUid: actorUid === booking.clientId ? booking.salonOwnerId : booking.clientId,
    type: 'booking_confirmed',
    title: 'Rendez-vous déplacé',
    message: `Le ticket ${booking.ticketCode} est désormais fixé au ${newDate} à ${newTime}.`,
    read: false,
    createdAt: now,
  }).catch(() => {});

  await dispatchAutomationEvent({
    eventType: 'booking_modified',
    idempotencyKey: `booking_modified_${booking.id}_${newDate}_${newTime}`,
    salonId: booking.salonId,
    salonOwnerId: booking.salonOwnerId,
    clientId: booking.clientId,
    bookingId: booking.id,
    payloadSummary: `Déplacé vers ${newDate} ${newTime}`,
  });

  return {
    ...booking,
    date: newDate,
    time: newTime,
    slotKey: newSlotKey,
    status: 'confirmed',
    proposedSlotDate: '',
    proposedSlotTime: '',
    rescheduleCount: nextCount,
    updatedAt: now,
  };
}

export async function toggleFavoriteSalon(
  userId: string,
  currentIds: string[],
  salonId: string,
): Promise<string[]> {
  const exists = currentIds.includes(salonId);
  const nextIds = exists
    ? currentIds.filter((id) => id !== salonId)
    : [...currentIds, salonId].slice(0, 50);
  await updateDoc(doc(db, 'users', userId), {
    favoriteSalonIds: nextIds,
    updatedAt: new Date().toISOString(),
  });
  return nextIds;
}

export async function submitSalonReport(params: {
  reporterUid: string;
  reporterName?: string;
  salonId?: string;
  salonName?: string;
  reason: string;
  details?: string;
}): Promise<void> {
  await addDoc(collection(db, 'reports'), {
    reporterUid: params.reporterUid,
    reporterName: (params.reporterName || '').slice(0, 120),
    salonId: params.salonId || '',
    salonName: (params.salonName || '').slice(0, 120),
    reason: params.reason.slice(0, 200),
    details: (params.details || '').slice(0, 600),
    status: 'open',
    createdAt: new Date().toISOString(),
  });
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

    await dispatchAutomationEvent({
      eventType: newStatus === 'staff_unavailable' ? 'staff_unavailable' : 'booking_cancelled',
      idempotencyKey: `${newStatus}_${booking.id}`,
      salonId: booking.salonId,
      salonOwnerId: booking.salonOwnerId,
      clientId: booking.clientId,
      bookingId: booking.id,
      payloadSummary: `${booking.ticketCode} (${newStatus})`,
    });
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
