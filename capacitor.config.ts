// Capacitor configuration for building the native Android APK from the existing Bookly web app (dist/).
// Keeps Firebase Auth, Firestore, Backblaze B2, Cloudflare Workers, Bookly Call, and Ads intact.

const config = {
  appId: 'com.bookly.app',
  appName: 'BOOKLY',
  webDir: 'dist',
  bundledWebRuntime: false,
  server: {
    androidScheme: 'https',
    // Set this to your production Cloudflare Pages URL when using remote live shell loading;
    // omit it to bundle dist/ directly inside the APK for offline support & faster boot.
    // url: 'https://bookly.example.com',
    cleartext: false,
  },
  android: {
    allowMixedContent: false,
    captureInput: true,
    webContentsDebuggingEnabled: false,
    backgroundColor: '#0B0714',
  },
  plugins: {
    PushNotifications: {
      presentationOptions: ['badge', 'sound', 'alert'],
    },
    SplashScreen: {
      launchShowDuration: 1200,
      backgroundColor: '#0B0714',
      showSpinner: false,
    },
  },
};

export default config;
