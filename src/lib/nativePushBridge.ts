// Safe, zero-dependency bridge between Bookly Web/PWA and optional Capacitor Android native shell.
// On standard Web/PWA browsers, every helper is a harmless no-op.

import { registerMyDevicePushToken } from './booklyCallService';

export interface NativeCallIntentAction {
  action: 'accept' | 'reject';
  callId: string;
}

interface CapacitorGlobal {
  isNativePlatform?: () => boolean;
  getPlatform?: () => string;
}

export function isCapacitorNativeAndroid(): boolean {
  if (typeof window === 'undefined') return false;
  const cap = (window as unknown as { Capacitor?: CapacitorGlobal }).Capacitor;
  if (!cap?.isNativePlatform?.()) return false;
  return (cap.getPlatform?.() || '').toLowerCase() === 'android';
}

export function parseIncomingCallActionFromUrl(search: string): NativeCallIntentAction | null {
  try {
    const params = new URLSearchParams(search);
    const action = params.get('booklyCallAction');
    const callId = (params.get('callId') || '').trim();
    if ((action === 'accept' || action === 'reject') && /^[a-zA-Z0-9_-]{6,128}$/.test(callId)) {
      return { action, callId };
    }
    return null;
  } catch {
    return null;
  }
}

export function attachNativeCallBridgeListeners(params: {
  uid: string;
  onCallAction: (intent: NativeCallIntentAction) => void;
}): () => void {
  if (typeof window === 'undefined' || !params.uid) return () => {};

  // Handle native Android token refresh dispatched by BooklyFirebaseMessagingService / Capacitor plugin
  const onFcmToken = (ev: Event) => {
    const detail = (ev as CustomEvent<{ token?: string; deviceLabel?: string }>).detail;
    const token = typeof detail?.token === 'string' ? detail.token.trim() : '';
    if (token.length >= 20) {
      registerMyDevicePushToken({
        uid: params.uid,
        token,
        platform: isCapacitorNativeAndroid() ? 'android' : 'web',
        deviceLabel: detail?.deviceLabel || (isCapacitorNativeAndroid() ? 'Android APK' : 'Navigateur'),
      }).catch(() => {});
    }
  };

  // Handle native Android lock-screen Accept / Reject actions dispatched from BooklyIncomingCallActivity
  const onCallAction = (ev: Event) => {
    const detail = (ev as CustomEvent<{ action?: string; callId?: string }>).detail;
    const action = detail?.action;
    const callId = typeof detail?.callId === 'string' ? detail.callId.trim() : '';
    if ((action === 'accept' || action === 'reject') && /^[a-zA-Z0-9_-]{6,128}$/.test(callId)) {
      params.onCallAction({ action, callId });
    }
  };

  window.addEventListener('bookly:fcmToken', onFcmToken);
  window.addEventListener('bookly:callAction', onCallAction);

  // Also check cold-start URL query params if launched directly from a native intent
  const initialIntent = parseIncomingCallActionFromUrl(window.location.search);
  if (initialIntent) {
    params.onCallAction(initialIntent);
  }

  return () => {
    window.removeEventListener('bookly:fcmToken', onFcmToken);
    window.removeEventListener('bookly:callAction', onCallAction);
  };
}
