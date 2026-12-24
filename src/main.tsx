import { createRoot } from 'react-dom/client';
import { registerSW } from 'virtual:pwa-register';
import { I18nProvider } from './lib/i18n.tsx';
import App from './App.tsx';
import './index.css';

// Register Bookly PWA service worker with auto-update
if (typeof window !== 'undefined') {
  registerSW({ immediate: true });
}

createRoot(document.getElementById('root')!).render(
  <I18nProvider>
    <App />
  </I18nProvider>,
);
