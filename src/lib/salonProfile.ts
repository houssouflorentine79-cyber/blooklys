import type { Salon } from '../types/bookly';

export const DEFAULT_SALON_RECOVERY_DAYS = 30;
export const MIN_DESCRIPTION_LENGTH = 30;
export const MIN_GALLERY_PHOTOS = 2;

export interface SalonCompletenessItem {
  id: string;
  label: string;
  done: boolean;
  hint: string;
}

export interface SalonCompletenessReport {
  isComplete: boolean;
  completedCount: number;
  totalCount: number;
  percent: number;
  items: SalonCompletenessItem[];
  missingLabels: string[];
}

export function isValidMediaString(raw?: string | null): boolean {
  if (!raw || typeof raw !== 'string') return false;
  const trimmed = raw.trim();
  if (!trimmed) return false;
  return (
    trimmed.startsWith('https://') ||
    trimmed.startsWith('http://') ||
    trimmed.startsWith('/') ||
    trimmed.startsWith('data:image/jpeg;base64,') ||
    trimmed.startsWith('data:image/png;base64,') ||
    trimmed.startsWith('data:image/webp;base64,')
  );
}

/**
 * Evaluates whether a salon / professional profile meets all mandatory requirements
 * to be listed publicly in Bookly search and discovery results.
 */
export function evaluateSalonCompleteness(
  salon: Partial<Salon> | null | undefined,
  activeServiceCount?: number,
): SalonCompletenessReport {
  const s = salon || {};
  const hasName = typeof s.name === 'string' && s.name.trim().length >= 2;
  const descLen = typeof s.description === 'string' ? s.description.trim().length : 0;
  const hasDescription = descLen >= MIN_DESCRIPTION_LENGTH;
  const hasProfilePhoto = isValidMediaString(s.logoUrl) || isValidMediaString(s.coverUrl);
  const validGallery = Array.isArray(s.galleryUrls)
    ? s.galleryUrls.filter((u) => isValidMediaString(u))
    : [];
  const hasGallery = validGallery.length >= MIN_GALLERY_PHOTOS;
  const hasLocationAndContact =
    typeof s.city === 'string' &&
    s.city.trim().length >= 2 &&
    typeof s.address === 'string' &&
    s.address.trim().length >= 4 &&
    typeof s.phone === 'string' &&
    s.phone.trim().length >= 6;
  const hasHours = Array.isArray(s.hours) && s.hours.some((h) => h && !h.closed && h.open && h.close);
  const effectiveServiceCount =
    typeof activeServiceCount === 'number'
      ? activeServiceCount
      : typeof s.activeServiceCount === 'number'
        ? s.activeServiceCount
        : -1;
  // Backward compatible: if legacy salon record hasn't stored activeServiceCount yet,
  // allow listing if explicitly marked verified or wait until count is known.
  const hasServices =
    effectiveServiceCount >= 1 || (effectiveServiceCount === -1 && Boolean(s.verified));

  const items: SalonCompletenessItem[] = [
    {
      id: 'name',
      label: 'Nom du salon / activité',
      done: hasName,
      hint: 'Renseignez le nom commercial (min. 2 caractères).',
    },
    {
      id: 'description',
      label: 'Description détaillée',
      done: hasDescription,
      hint: `Décrivez votre savoir-faire (min. ${MIN_DESCRIPTION_LENGTH} caractères, actuellement ${descLen}).`,
    },
    {
      id: 'photo',
      label: 'Photo de profil / couverture',
      done: hasProfilePhoto,
      hint: 'Ajoutez un logo ou une photo de couverture.',
    },
    {
      id: 'gallery',
      label: `Galerie de créations (${validGallery.length}/${MIN_GALLERY_PHOTOS})`,
      done: hasGallery,
      hint: `Ajoutez au moins ${MIN_GALLERY_PHOTOS} photos de vos meilleures réalisations.`,
    },
    {
      id: 'contact',
      label: 'Adresse, ville et téléphone',
      done: hasLocationAndContact,
      hint: 'Complétez votre adresse exacte, ville et numéro de contact.',
    },
    {
      id: 'hours',
      label: 'Horaires d’ouverture',
      done: hasHours,
      hint: 'Définissez au moins un jour d’ouverture.',
    },
    {
      id: 'services',
      label: 'Services, tarifs et durées',
      done: hasServices,
      hint: 'Ajoutez au moins 1 prestation active avec prix et durée.',
    },
  ];

  const completedCount = items.filter((i) => i.done).length;
  const totalCount = items.length;
  const missingLabels = items.filter((i) => !i.done).map((i) => i.label);

  return {
    isComplete: completedCount === totalCount,
    completedCount,
    totalCount,
    percent: Math.round((completedCount / totalCount) * 100),
    items,
    missingLabels,
  };
}

/**
 * Determines if a salon is eligible to appear in public search / discovery / homepage.
 * Inactive, deleted, suspended, and incomplete profiles are hidden from public listings.
 */
export function isSalonPubliclyVisible(salon: Partial<Salon> | null | undefined): boolean {
  if (!salon) return false;
  if (salon.status !== 'active' && salon.status !== 'trial') return false;
  if (salon.deletedAt) return false;
  // Explicit profileComplete flag takes precedence when persisted; otherwise evaluate live fields.
  if (typeof salon.profileComplete === 'boolean') {
    return salon.profileComplete;
  }
  return evaluateSalonCompleteness(salon).isComplete;
}

export function computeRecoveryDeadlineIso(recoveryDays = DEFAULT_SALON_RECOVERY_DAYS): string {
  const safeDays = Math.max(1, Math.min(365, Math.round(Number(recoveryDays) || DEFAULT_SALON_RECOVERY_DAYS)));
  const d = new Date();
  d.setDate(d.getDate() + safeDays);
  return d.toISOString();
}

export function isSalonRecoverable(salon: Partial<Salon> | null | undefined, nowMs = Date.now()): boolean {
  if (!salon || salon.status !== 'deleted') return false;
  if (!salon.recoveryDeadline) return true;
  const deadlineMs = new Date(salon.recoveryDeadline).getTime();
  return Number.isNaN(deadlineMs) ? true : nowMs <= deadlineMs;
}

export function getRecoveryDaysRemaining(salon: Partial<Salon> | null | undefined, nowMs = Date.now()): number {
  if (!salon?.recoveryDeadline) return 0;
  const deadlineMs = new Date(salon.recoveryDeadline).getTime();
  if (Number.isNaN(deadlineMs)) return 0;
  return Math.max(0, Math.ceil((deadlineMs - nowMs) / (24 * 60 * 60 * 1000)));
}
