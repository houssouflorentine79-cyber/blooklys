export type UserRole = 'client' | 'salon_owner' | 'employee' | 'super_admin';

export type AppView =
  | { page: 'home' }
  | { page: 'discover' }
  | { page: 'about' }
  | { page: 'contact' }
  | { page: 'salon'; salonId: string }
  | { page: 'client' }
  | { page: 'salon_dashboard'; salonId?: string }
  | { page: 'admin' };

export interface PlatformConfig {
  phase: 1 | 2;
  phase2Date: string;
  subscriptionPriceEur: number;
  subscriptionMonths: number;
  trialDays: number;
  salonRecoveryDays?: number;
  updatedAt?: string;
  updatedBy?: string;
}

export interface UserProfile {
  uid: string;
  displayName: string;
  email: string;
  phone?: string;
  photoURL?: string;
  role: UserRole;
  salonId?: string;
  loyaltyPoints: number;
  favoriteSalonIds?: string[];
  voiceConsent?: boolean;
  voiceReminderEnabled?: boolean;
  pushNotificationsEnabled?: boolean;
  preferredLanguage?: 'fr' | 'en' | 'es';
  humanEscalationRequested?: boolean;
  createdAt?: string;
  updatedAt?: string;
}

export interface DayHours {
  day: string;
  open: string;
  close: string;
  closed: boolean;
}

export interface SalonVoiceSettings {
  enabled: boolean;
  callOnNewBooking: boolean;
  call30mBeforeClient: boolean;
  call30mBeforeSalon: boolean;
  callOnUnavailability: boolean;
  language?: 'fr' | 'en' | 'es';
}

export interface Salon {
  id: string;
  slug: string;
  name: string;
  tagline?: string;
  description?: string;
  address?: string;
  city: string;
  phone?: string;
  email?: string;
  logoUrl?: string;
  coverUrl?: string;
  categories?: string[];
  galleryUrls?: string[];
  hours?: DayHours[];
  closedDates?: string[];
  cancellationHoursBefore?: number;
  allowModification?: boolean;
  prepBufferMin?: number;
  delayMinutes?: number;
  delayMessage?: string;
  voiceSettings?: SalonVoiceSettings;
  ownerId: string;
  status: 'active' | 'trial' | 'suspended' | 'pending' | 'inactive' | 'deleted';
  verified?: boolean;
  profileComplete?: boolean;
  activeServiceCount?: number;
  deactivatedAt?: string;
  deletedAt?: string;
  deletedBy?: string;
  recoveryDeadline?: string;
  deletionReason?: string;
  subscriptionStatus: 'free_phase1' | 'trial' | 'active' | 'expired' | 'declined';
  phase2Decision?: 'accepted_trial' | 'subscribed' | 'declined';
  trialEndsAt?: string;
  subscriptionEndsAt?: string;
  rating?: number;
  reviewCount?: number;
  createdAt?: string;
  updatedAt?: string;
}

export interface ServiceItem {
  id: string;
  name: string;
  category: string;
  description?: string;
  photoUrl?: string;
  priceEur: number;
  durationMin: number;
  prepBufferMin?: number;
  staffIds?: string[];
  active: boolean;
}

export interface StaffMember {
  id: string;
  name: string;
  role: string;
  photoUrl?: string;
  specialties?: string[];
  unavailableDates?: string[];
  unavailabilityReason?: string;
  workStart?: string;
  workEnd?: string;
  breakStart?: string;
  breakEnd?: string;
  offDays?: string[];
  available: boolean;
}

export interface SalonPost {
  id: string;
  title: string;
  body: string;
  type: 'photo' | 'video' | 'promo' | 'news';
  mediaUrl?: string;
  authorId: string;
  createdAt?: string;
}

export interface ReviewItem {
  id: string;
  authorId: string;
  authorName: string;
  rating: number;
  comment: string;
  createdAt?: string;
}

export type BookingStatus =
  | 'confirmed'
  | 'on_the_way'
  | 'arrived'
  | 'waiting'
  | 'in_progress'
  | 'completed'
  | 'cancelled'
  | 'no_show'
  | 'staff_unavailable';

export interface Booking {
  id: string;
  ticketCode: string;
  salonId: string;
  salonName: string;
  salonOwnerId: string;
  salonAddress?: string;
  salonPhone?: string;
  clientId: string;
  clientName: string;
  clientEmail?: string;
  clientPhone?: string;
  serviceId: string;
  serviceName: string;
  staffId: string;
  staffName: string;
  priceEur: number;
  durationMin?: number;
  prepBufferMin?: number;
  date: string;
  time: string;
  slotKey: string;
  status: BookingStatus;
  paymentStatus?: 'pay_on_site' | 'unpaid' | 'paid';
  reminderSent30m?: boolean;
  arrivedAt?: string;
  estimatedWaitMin?: number;
  delayMinutes?: number;
  delayMessage?: string;
  proposedSlotDate?: string;
  proposedSlotTime?: string;
  clientLateConfirmed?: boolean;
  rescheduleCount?: number;
  notes?: string;
  createdAt?: string;
  updatedAt?: string;
}

export type AdPage = 'home' | 'discover' | 'salon_profile' | 'client_dashboard' | 'salon_dashboard';
export type AdPlacement = 'top_banner' | 'mid_banner' | 'sidebar' | 'footer_banner';

export interface Advertisement {
  id: string;
  title: string;
  description?: string;
  sponsorName: string;
  adType: 'banner' | 'link' | 'code';
  network: 'direct' | 'adsense' | 'meta' | 'hilltopads' | 'monetag' | 'other';
  imageUrl?: string;
  targetUrl?: string;
  safeEmbedCode?: string;
  pages?: AdPage[];
  placement: AdPlacement;
  active: boolean;
  startDate?: string;
  endDate?: string;
  impressions: number;
  clicks: number;
  createdAt?: string;
  updatedAt?: string;
}

export interface CustomMetaTag {
  name: string;
  content: string;
}

export type PartnerAdNetworkId = 'hilltopads' | 'bauval' | 'monetag';

export interface IntegrationsConfig {
  gscVerificationCode: string;
  gscEnabled: boolean;
  ga4MeasurementId: string;
  ga4Enabled: boolean;
  metaPixelId: string;
  metaPixelEnabled: boolean;
  hilltopVerificationCode: string;
  hilltopEnabled: boolean;
  monetagVerificationCode?: string;
  monetagZoneId?: string;
  monetagEnabled?: boolean;
  adsEnabled?: boolean;
  adRotationSeconds?: number;
  adTopBannerEnabled?: boolean;
  adBottomBannerEnabled?: boolean;
  adActiveNetworks?: PartnerAdNetworkId[];
  consentBannerEnabled: boolean;
  customMetaTags: CustomMetaTag[];
  updatedAt?: string;
  updatedBy?: string;
}

export type NotificationType =
  | 'reminder_30m'
  | 'booking_confirmed'
  | 'booking_cancelled'
  | 'staff_unavailable'
  | 'client_arrived'
  | 'client_late'
  | 'salon_delay'
  | 'reschedule_proposed'
  | 'voice_call'
  | 'automation'
  | 'phase2_offer'
  | 'system';

export interface AppNotification {
  id: string;
  recipientUid: string;
  type: NotificationType;
  title: string;
  message: string;
  read: boolean;
  createdAt?: string;
}

export interface PaymentRecord {
  id: string;
  salonId: string;
  salonOwnerId: string;
  amountEur: number;
  currency: 'EUR';
  type: 'subscription' | 'booking';
  provider: 'stripe';
  status: 'pending' | 'succeeded' | 'failed';
  invoiceNumber?: string;
  periodMonths?: number;
  createdAt?: string;
}

export interface AuditLog {
  id: string;
  actorUid: string;
  actorEmail?: string;
  action: string;
  summary: string;
  createdAt?: string;
}

export interface VoiceGlobalConfig {
  enabled: boolean;
  allowedHoursStart: string;
  allowedHoursEnd: string;
  reminderMinutesBefore: number;
  voiceName: 'Aoede' | 'Kore' | 'Charon' | 'Fenrir';
  defaultLanguage: 'fr' | 'en' | 'es';
  supportedLanguages: Array<'fr' | 'en' | 'es'>;
  maxBudgetEur: number;
  currentSpendEur: number;
  maxRetries: number;
  autoPauseOnBudgetExceeded: boolean;
  recordConversations: boolean;
  retentionDays: number;
  provider: 'livekit_webrtc';
  updatedAt?: string;
  updatedBy?: string;
}

export type VoiceCallStatus =
  | 'queued'
  | 'ringing'
  | 'answered'
  | 'completed'
  | 'missed'
  | 'failed'
  | 'offline_device'
  | 'budget_blocked'
  | 'consent_denied'
  | 'voip_not_configured';

export type VoiceIntent =
  | 'confirm'
  | 'cancel'
  | 'late'
  | 'reschedule'
  | 'repeat'
  | 'question'
  | 'human_handoff'
  | 'acknowledge_salon'
  | 'unknown';

export interface VoiceCallRecord {
  id: string;
  bookingId?: string;
  salonId: string;
  salonName?: string;
  salonOwnerId: string;
  clientId: string;
  targetRole: 'client' | 'salon';
  triggerEvent: string;
  transport: 'voip_webrtc';
  provider: 'livekit' | 'webrtc_p2p' | 'gemini_ai_test';
  status: VoiceCallStatus;
  durationSec: number;
  estimatedCostEur: number;
  detectedIntent?: VoiceIntent;
  transcriptSummary?: string;
  aiReply?: string;
  requestedHuman?: boolean;
  attemptCount: number;
  idempotencyKey: string;
  errorMessage?: string;
  createdAt: string;
  updatedAt: string;
}

export type AutomationEventType =
  | 'booking_created'
  | 'booking_confirmed'
  | 'booking_cancelled'
  | 'booking_modified'
  | 'reminder_30m'
  | 'client_arrived'
  | 'client_late'
  | 'salon_delay'
  | 'staff_unavailable'
  | 'call_missed'
  | 'client_response';

export interface AutomationJob {
  id: string;
  eventType: AutomationEventType;
  idempotencyKey: string;
  salonId?: string;
  salonOwnerId?: string;
  clientId?: string;
  bookingId?: string;
  status: 'pending' | 'processed' | 'skipped' | 'failed';
  attempts: number;
  maxAttempts: number;
  lastError?: string;
  payloadSummary: string;
  createdAt: string;
  updatedAt: string;
}

export interface SalonReport {
  id: string;
  reporterUid: string;
  reporterName?: string;
  salonId?: string;
  salonName?: string;
  reason: string;
  details?: string;
  status: 'open' | 'reviewed' | 'resolved';
  createdAt: string;
}

// ==================== BOOKLY CALL — PROPRIETARY WEBRTC VoIP ====================

export type CallSessionStatus =
  | 'ringing'
  | 'accepted'
  | 'active'
  | 'rejected'
  | 'busy'
  | 'missed'
  | 'ended'
  | 'failed'
  | 'blocked'
  | 'offline';

export type CallRoomType = 'p2p_1to1' | 'group_sfu_reserved';
export type CallIcePathType = 'unknown' | 'direct_p2p' | 'turn_relay';

export interface CallSession {
  id: string;
  roomType: CallRoomType;
  maxParticipants: number;
  transport: 'webrtc_p2p';
  signalingMode: 'cloudflare_durable_objects' | 'firestore_fallback';
  callerId: string;
  callerName: string;
  calleeId: string;
  calleeName: string;
  salonId?: string;
  salonName?: string;
  bookingId?: string;
  participantKind?: 'human' | 'bookly_voice_ai';
  status: CallSessionStatus;
  icePath?: CallIcePathType;
  sdpOffer?: string;
  sdpAnswer?: string;
  callerCandidates?: string[];
  calleeCandidates?: string[];
  durationSec: number;
  endReason?: string;
  errorMessage?: string;
  createdAt: string;
  acceptedAt?: string;
  endedAt?: string;
  updatedAt: string;
}

export interface CallPresence {
  uid: string;
  displayName: string;
  role: UserRole;
  salonId?: string;
  status: 'online' | 'busy' | 'offline';
  lastSeenAt: string;
}

export interface CallBlock {
  id: string;
  blockerUid: string;
  blockedUid: string;
  blockedName?: string;
  reason?: string;
  createdAt: string;
}

export const SUPER_ADMIN_EMAIL = 'florentinehoussou4@gmail.com';

// Generated Bookly visual assets (exact paths from generate_image)
export const BOOKLY_ASSETS = {
  heroBraids: '/src/assets/images/hero_bookly_braids_1798139157936.jpg',
  salonElegance: '/src/assets/images/salon_elegance_cover_1798139159362.jpg',
  salonLumiere: '/src/assets/images/salon_lumiere_cover_1798139159438.jpg',
  salonAtelier: '/src/assets/images/salon_atelier_cover_1798139158658.jpg',
  stylist1: '/src/assets/images/stylist_portrait_1_1798139160967.jpg',
  stylist2: '/src/assets/images/stylist_portrait_2_1798139161443.jpg',
};
