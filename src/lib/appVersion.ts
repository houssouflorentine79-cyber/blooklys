export const BOOKLY_APP_VERSION = '1.0.0';
export const BOOKLY_APP_VERSION_CODE = 10000;
export const DEFAULT_GITHUB_RELEASES_URL =
  'https://github.com/bookly-app/bookly/releases/latest/download/bookly-latest.apk';

export type ClientPlatform = 'android' | 'ios' | 'desktop';

export interface AppReleaseRecord {
  id: string;
  version: string;
  versionCode?: number;
  minMandatoryVersion: string;
  recommendedVersion: string;
  downloadUrl: string;
  releaseNotes: string;
  blockingEnabled: boolean;
  publishedAt: string;
  publishedBy?: string;
  isRollback?: boolean;
  previousVersion?: string;
}

export interface AppReleaseConfig {
  latestVersion: string;
  latestVersionCode?: number;
  minMandatoryVersion: string;
  recommendedVersion: string;
  downloadUrl: string;
  releaseNotes: string;
  blockingEnabled: boolean;
  githubRepoUrl?: string;
  updatedAt?: string;
  updatedBy?: string;
}

export const DEFAULT_APP_RELEASE_CONFIG: AppReleaseConfig = {
  latestVersion: BOOKLY_APP_VERSION,
  latestVersionCode: BOOKLY_APP_VERSION_CODE,
  minMandatoryVersion: '1.0.0',
  recommendedVersion: BOOKLY_APP_VERSION,
  downloadUrl: '',
  releaseNotes: 'Version initiale Bookly avec réservation QR code et Bookly Call WebRTC.',
  blockingEnabled: false,
  updatedAt: '',
};

const SEMVER_REGEX = /^(\d+)\.(\d+)\.(\d+)(?:-[a-zA-Z0-9.-]+)?$/;

export function parseSemver(raw: string): [number, number, number] | null {
  if (typeof raw !== 'string') return null;
  const clean = raw.trim().replace(/^v/i, '');
  const m = clean.match(SEMVER_REGEX);
  if (!m) return null;
  const major = Number(m[1]);
  const minor = Number(m[2]);
  const patch = Number(m[3]);
  if (![major, minor, patch].every((n) => Number.isFinite(n) && n >= 0 && n <= 9999)) {
    return null;
  }
  return [major, minor, patch];
}

/**
 * Returns -1 if a < b, 0 if equal, 1 if a > b, or null if either is invalid semver.
 */
export function compareSemver(a: string, b: string): -1 | 0 | 1 | null {
  const pa = parseSemver(a);
  const pb = parseSemver(b);
  if (!pa || !pb) return null;
  for (let i = 0; i < 3; i++) {
    if (pa[i] < pb[i]) return -1;
    if (pa[i] > pb[i]) return 1;
  }
  return 0;
}

export function isValidApkDownloadUrl(raw: string): { ok: true; url: string } | { ok: false; error: string } {
  if (typeof raw !== 'string' || !raw.trim()) {
    return { ok: false, error: 'Lien de téléchargement requis.' };
  }
  const trimmed = raw.trim();
  if (trimmed.length > 600) {
    return { ok: false, error: 'Lien trop long (max 600 caractères).' };
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:') {
      return { ok: false, error: 'Le lien APK doit impérativement utiliser HTTPS.' };
    }
    const host = parsed.hostname.toLowerCase();
    // Prevent loopback/private/local metadata hosts
    if (
      host === 'localhost' ||
      host === '127.0.0.1' ||
      host === '0.0.0.0' ||
      host.startsWith('10.') ||
      host.startsWith('192.168.') ||
      host.startsWith('169.254.') ||
      /^172\.(1[6-9]|2\d|3[0-1])\./.test(host)
    ) {
      return { ok: false, error: 'Hôte de téléchargement interdit.' };
    }
    return { ok: true, url: parsed.toString() };
  } catch {
    return { ok: false, error: 'URL de téléchargement invalide.' };
  }
}

export interface UpdateEvaluation {
  status: 'up_to_date' | 'recommended' | 'mandatory';
  installedVersion: string;
  latestVersion: string;
  minMandatoryVersion: string;
  recommendedVersion: string;
  blockingActive: boolean;
}

export function evaluateAppUpdateStatus(
  installedVersion: string,
  config: Partial<AppReleaseConfig> | null | undefined,
): UpdateEvaluation {
  const safeInstalled = parseSemver(installedVersion) ? installedVersion.trim().replace(/^v/i, '') : BOOKLY_APP_VERSION;
  const latest = config?.latestVersion && parseSemver(config.latestVersion)
    ? config.latestVersion.trim().replace(/^v/i, '')
    : BOOKLY_APP_VERSION;
  const minMandatory = config?.minMandatoryVersion && parseSemver(config.minMandatoryVersion)
    ? config.minMandatoryVersion.trim().replace(/^v/i, '')
    : '1.0.0';
  const recommended = config?.recommendedVersion && parseSemver(config.recommendedVersion)
    ? config.recommendedVersion.trim().replace(/^v/i, '')
    : latest;
  const blockingEnabled = Boolean(config?.blockingEnabled);

  const cmpMin = compareSemver(safeInstalled, minMandatory);
  if (blockingEnabled && cmpMin === -1) {
    return {
      status: 'mandatory',
      installedVersion: safeInstalled,
      latestVersion: latest,
      minMandatoryVersion: minMandatory,
      recommendedVersion: recommended,
      blockingActive: true,
    };
  }

  const cmpRec = compareSemver(safeInstalled, recommended);
  const cmpLatest = compareSemver(safeInstalled, latest);
  if (cmpRec === -1 || cmpLatest === -1) {
    return {
      status: 'recommended',
      installedVersion: safeInstalled,
      latestVersion: latest,
      minMandatoryVersion: minMandatory,
      recommendedVersion: recommended,
      blockingActive: false,
    };
  }

  return {
    status: 'up_to_date',
    installedVersion: safeInstalled,
    latestVersion: latest,
    minMandatoryVersion: minMandatory,
    recommendedVersion: recommended,
    blockingActive: false,
  };
}

export function detectClientPlatform(userAgent?: string): ClientPlatform {
  const ua = (userAgent ?? (typeof navigator !== 'undefined' ? navigator.userAgent : '')).toLowerCase();
  // Detect iOS (iPhone, iPad, iPod, plus iPadOS reporting MacIntel with touch)
  const isIPadOS =
    typeof navigator !== 'undefined' &&
    typeof userAgent === 'undefined' &&
    /macintosh/.test(ua) &&
    typeof navigator.maxTouchPoints === 'number' &&
    navigator.maxTouchPoints > 1;
  if (/iphone|ipad|ipod/.test(ua) || isIPadOS) return 'ios';
  if (/android/.test(ua)) return 'android';
  return 'desktop';
}

/**
 * Reads the installed app version. In Capacitor Android, window.__BOOKLY_APP_VERSION__
 * or Capacitor App plugin can inject the native versionName; defaults to web build version.
 */
export function getInstalledAppVersion(): string {
  if (typeof window !== 'undefined') {
    const win = window as unknown as {
      __BOOKLY_APP_VERSION__?: string;
      Capacitor?: { Plugins?: { BooklyMeta?: { versionName?: string } } };
    };
    const injected = win.__BOOKLY_APP_VERSION__ || win.Capacitor?.Plugins?.BooklyMeta?.versionName;
    if (injected && parseSemver(injected)) {
      return injected.trim().replace(/^v/i, '');
    }
    const param = new URLSearchParams(window.location.search).get('app_version');
    if (param && parseSemver(param)) {
      return param.trim().replace(/^v/i, '');
    }
  }
  return BOOKLY_APP_VERSION;
}

export function isRunningInNativeAndroidApp(): boolean {
  if (typeof window === 'undefined') return false;
  const win = window as unknown as {
    Capacitor?: { isNativePlatform?: () => boolean; getPlatform?: () => string };
  };
  return Boolean(win.Capacitor?.isNativePlatform?.() && win.Capacitor?.getPlatform?.() === 'android');
}
