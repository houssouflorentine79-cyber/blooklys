// Pure Web-compatible release & media validation helpers shared by server.ts and worker/index.ts

const SEMVER_RE = /^(\d+)\.(\d+)\.(\d+)(?:-[a-zA-Z0-9.-]+)?$/;
const FIREBASE_PROJECT_DEFAULT = 'jittery-gauge-jdrm3';
const FIRESTORE_DB_DEFAULT = 'ai-studio-339554e9-7e99-4a4e-95fb-7b80a4d0405b';
const SUPER_ADMIN_EMAIL = 'florentinehoussou4@gmail.com';

export const ALLOWED_MEDIA_MIME_EXTENSIONS: Record<string, readonly string[]> = {
  'image/jpeg': ['.jpg', '.jpeg'],
  'image/png': ['.png'],
  'image/webp': ['.webp'],
  'image/gif': ['.gif'],
  'video/mp4': ['.mp4'],
  'video/webm': ['.webm'],
  'application/pdf': ['.pdf'],
};

export const ALLOWED_MEDIA_FOLDERS = new Set(['logos', 'galleries', 'posts', 'tickets', 'ads']);

export function validateMediaUploadMetadata(input: {
  filename?: unknown;
  contentType?: unknown;
  sizeBytes?: unknown;
  folder?: unknown;
  salonId?: unknown;
}):
  | { ok: true; safeFilename: string; safeFolder: string; targetPrefix: string; contentType: string; sizeBytes: number }
  | { ok: false; error: string } {
  const { filename, contentType, sizeBytes, folder, salonId } = input;
  if (typeof filename !== 'string' || !filename.trim() || filename.length > 180) {
    return { ok: false, error: 'Nom de fichier invalide.' };
  }
  const trimmedName = filename.trim();
  if (trimmedName.includes('..') || trimmedName.includes('/') || trimmedName.includes('\\') || trimmedName.includes('\0')) {
    return { ok: false, error: 'Nom de fichier non autorisé (caractères de chemin interdits).' };
  }
  if (typeof contentType !== 'string' || !(contentType in ALLOWED_MEDIA_MIME_EXTENSIONS)) {
    return { ok: false, error: 'Type de fichier non autorisé (SVG, HTML et exécutables interdits).' };
  }
  const lower = trimmedName.toLowerCase();
  const allowedExts = ALLOWED_MEDIA_MIME_EXTENSIONS[contentType];
  const matchedExt = allowedExts.some((ext) => lower.endsWith(ext));
  if (!matchedExt) {
    return { ok: false, error: `L’extension du fichier ne correspond pas au type ${contentType}.` };
  }
  const isImage = contentType.startsWith('image/');
  const maxBytes = isImage ? 15 * 1024 * 1024 : 50 * 1024 * 1024;
  if (typeof sizeBytes !== 'number' || !Number.isFinite(sizeBytes) || sizeBytes <= 0 || sizeBytes > maxBytes) {
    return { ok: false, error: isImage ? 'Image trop lourde (max 15 Mo).' : 'Taille maximale autorisée : 50 Mo.' };
  }
  const safeFolder = typeof folder === 'string' && ALLOWED_MEDIA_FOLDERS.has(folder) ? folder : 'galleries';
  const safeSalon =
    typeof salonId === 'string' && /^[a-zA-Z0-9_-]{2,128}$/.test(salonId.trim()) ? `${salonId.trim()}/` : '';
  const safeFilename = trimmedName.replace(/[^a-zA-Z0-9._-]/g, '_');

  return {
    ok: true,
    safeFilename,
    safeFolder,
    targetPrefix: `bookly/${safeFolder}/${safeSalon}`,
    contentType,
    sizeBytes,
  };
}

export function isValidSemverString(raw: unknown): raw is string {
  if (typeof raw !== 'string') return false;
  return SEMVER_RE.test(raw.trim().replace(/^v/i, ''));
}

export function compareSemverStrings(a: string, b: string): -1 | 0 | 1 | null {
  const ma = a.trim().replace(/^v/i, '').match(SEMVER_RE);
  const mb = b.trim().replace(/^v/i, '').match(SEMVER_RE);
  if (!ma || !mb) return null;
  for (let i = 1; i <= 3; i++) {
    const na = Number(ma[i]);
    const nb = Number(mb[i]);
    if (na < nb) return -1;
    if (na > nb) return 1;
  }
  return 0;
}

export function validateReleaseDownloadUrl(raw: unknown): { ok: true; url: string } | { ok: false; error: string } {
  if (raw === undefined || raw === null || raw === '') {
    return { ok: true, url: '' };
  }
  if (typeof raw !== 'string' || raw.trim().length > 600) {
    return { ok: false, error: 'URL de téléchargement invalide (max 600 caractères).' };
  }
  try {
    const parsed = new URL(raw.trim());
    if (parsed.protocol !== 'https:') {
      return { ok: false, error: 'Le lien de téléchargement APK doit utiliser HTTPS.' };
    }
    const host = parsed.hostname.toLowerCase();
    if (
      host === 'localhost' ||
      host === '127.0.0.1' ||
      host === '0.0.0.0' ||
      host.startsWith('10.') ||
      host.startsWith('192.168.') ||
      host.startsWith('169.254.') ||
      /^172\.(1[6-9]|2\d|3[0-1])\./.test(host)
    ) {
      return { ok: false, error: 'Adresse hôte interdite.' };
    }
    return { ok: true, url: parsed.toString() };
  } catch {
    return { ok: false, error: 'Format d’URL invalide.' };
  }
}

export function validateReleasePayload(body: Record<string, unknown>):
  | {
      ok: true;
      release: {
        version: string;
        minMandatoryVersion: string;
        recommendedVersion: string;
        downloadUrl: string;
        releaseNotes: string;
        blockingEnabled: boolean;
      };
    }
  | { ok: false; error: string } {
  if (!isValidSemverString(body.version)) {
    return { ok: false, error: 'Version invalide (format attendu : X.Y.Z, ex : 1.2.0).' };
  }
  if (!isValidSemverString(body.minMandatoryVersion)) {
    return { ok: false, error: 'Version minimale obligatoire invalide (format attendu : X.Y.Z).' };
  }
  if (!isValidSemverString(body.recommendedVersion)) {
    return { ok: false, error: 'Version recommandée invalide (format attendu : X.Y.Z).' };
  }
  const version = String(body.version).trim().replace(/^v/i, '');
  const minMandatoryVersion = String(body.minMandatoryVersion).trim().replace(/^v/i, '');
  const recommendedVersion = String(body.recommendedVersion).trim().replace(/^v/i, '');

  if (compareSemverStrings(minMandatoryVersion, version) === 1) {
    return { ok: false, error: 'La version minimale obligatoire ne peut pas dépasser la version publiée.' };
  }
  if (compareSemverStrings(recommendedVersion, version) === 1) {
    return { ok: false, error: 'La version recommandée ne peut pas dépasser la version publiée.' };
  }
  const urlCheck = validateReleaseDownloadUrl(body.downloadUrl);
  if (!urlCheck.ok) {
    return { ok: false, error: urlCheck.error };
  }
  const releaseNotes = typeof body.releaseNotes === 'string' ? body.releaseNotes.trim() : '';
  if (releaseNotes.length > 2000) {
    return { ok: false, error: 'Notes de mise à jour trop longues (max 2000 caractères).' };
  }
  return {
    ok: true,
    release: {
      version,
      minMandatoryVersion,
      recommendedVersion,
      downloadUrl: urlCheck.url,
      releaseNotes: releaseNotes || `Version ${version} disponible.`,
      blockingEnabled: Boolean(body.blockingEnabled),
    },
  };
}

export function isVerifiedSuperAdminEmail(email?: string | null, emailVerified?: boolean): boolean {
  return Boolean(emailVerified && email && email.toLowerCase() === SUPER_ADMIN_EMAIL.toLowerCase());
}

export async function fetchPublicAppReleaseConfig(opts?: {
  projectId?: string;
  databaseId?: string;
}): Promise<{
  latestVersion: string;
  minMandatoryVersion: string;
  recommendedVersion: string;
  downloadUrl: string;
  releaseNotes: string;
  blockingEnabled: boolean;
  source: 'firestore' | 'default';
}> {
  const fallback = {
    latestVersion: '1.0.0',
    minMandatoryVersion: '1.0.0',
    recommendedVersion: '1.0.0',
    downloadUrl: '',
    releaseNotes: 'Version initiale Bookly avec réservation QR code et Bookly Call WebRTC.',
    blockingEnabled: false,
    source: 'default' as const,
  };
  const projectId = opts?.projectId || FIREBASE_PROJECT_DEFAULT;
  const dbId = opts?.databaseId || FIRESTORE_DB_DEFAULT;
  const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(projectId)}/databases/${encodeURIComponent(dbId)}/documents/config/appRelease`;
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(4000) });
    if (!res.ok) return fallback;
    const json = (await res.json()) as { fields?: Record<string, { stringValue?: string; booleanValue?: boolean }> };
    const f = json.fields;
    if (!f) return fallback;
    const latest = f.latestVersion?.stringValue || '1.0.0';
    const minMand = f.minMandatoryVersion?.stringValue || '1.0.0';
    const rec = f.recommendedVersion?.stringValue || latest;
    const rawDl = f.downloadUrl?.stringValue || '';
    const checkedDl = validateReleaseDownloadUrl(rawDl);
    return {
      latestVersion: isValidSemverString(latest) ? latest : '1.0.0',
      minMandatoryVersion: isValidSemverString(minMand) ? minMand : '1.0.0',
      recommendedVersion: isValidSemverString(rec) ? rec : latest,
      downloadUrl: checkedDl.ok ? checkedDl.url : '',
      releaseNotes: String(f.releaseNotes?.stringValue || fallback.releaseNotes).slice(0, 2000),
      blockingEnabled: Boolean(f.blockingEnabled?.booleanValue),
      source: 'firestore',
    };
  } catch {
    return fallback;
  }
}

export function buildServerVersionResponse(params: {
  config: Awaited<ReturnType<typeof fetchPublicAppReleaseConfig>>;
  installedVersion?: string | null;
  platform?: string | null;
}) {
  const { config, installedVersion, platform } = params;
  const cleanInstalled =
    installedVersion && isValidSemverString(installedVersion)
      ? installedVersion.trim().replace(/^v/i, '')
      : null;

  let updateStatus: 'up_to_date' | 'recommended' | 'mandatory' | 'unknown' = 'unknown';
  let updateRequired = false;
  let updateRecommended = false;

  if (cleanInstalled) {
    if (config.blockingEnabled && compareSemverStrings(cleanInstalled, config.minMandatoryVersion) === -1) {
      updateStatus = 'mandatory';
      updateRequired = true;
      updateRecommended = true;
    } else if (
      compareSemverStrings(cleanInstalled, config.recommendedVersion) === -1 ||
      compareSemverStrings(cleanInstalled, config.latestVersion) === -1
    ) {
      updateStatus = 'recommended';
      updateRecommended = true;
    } else {
      updateStatus = 'up_to_date';
    }
  }

  return {
    ok: true,
    checkedAt: new Date().toISOString(),
    platform: platform === 'android' || platform === 'ios' ? platform : 'web',
    installedVersion: cleanInstalled,
    latestVersion: config.latestVersion,
    minMandatoryVersion: config.minMandatoryVersion,
    recommendedVersion: config.recommendedVersion,
    downloadUrl: config.downloadUrl,
    releaseNotes: config.releaseNotes,
    blockingEnabled: config.blockingEnabled,
    updateStatus,
    updateRequired,
    updateRecommended,
    silentInstallSupported: false,
    source: config.source,
  };
}
