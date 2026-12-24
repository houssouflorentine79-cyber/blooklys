import express from 'express';
import dotenv from 'dotenv';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';
import { createServer as createViteServer } from 'vite';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const PORT = Number(process.env.PORT || 3000);

app.disable('x-powered-by');
app.use(express.json({ limit: '1mb' }));

// Security headers for iframe-compatible modern SPA/PWA
app.use((_req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=(self)');
  next();
});

function isSafeHttpUrl(raw: unknown): boolean {
  if (typeof raw !== 'string' || !raw.trim() || raw.length > 1000) return false;
  try {
    const parsed = new URL(raw.trim());
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

// Health check
app.get('/api/health', (_req, res) => {
  res.json({ status: 'ok', service: 'bookly-api', timestamp: new Date().toISOString() });
});

// Check real Backlabz / Backblaze B2 configuration status (never exposes secrets)
app.get('/api/storage/status', (_req, res) => {
  const endpoint = Boolean(process.env.B2_ENDPOINT?.trim());
  const bucket = Boolean(process.env.B2_BUCKET_NAME?.trim());
  const keyId = Boolean(process.env.B2_KEY_ID?.trim());
  const appKey = Boolean(process.env.B2_APPLICATION_KEY?.trim());
  const configured = endpoint && bucket && keyId && appKey;
  res.json({
    provider: 'backblaze_b2',
    configured,
    bucketName: configured ? process.env.B2_BUCKET_NAME : null,
    region: process.env.B2_REGION || null,
    publicBaseUrl: process.env.B2_PUBLIC_BASE_URL || null,
    missingVars: [
      !endpoint && 'B2_ENDPOINT',
      !bucket && 'B2_BUCKET_NAME',
      !keyId && 'B2_KEY_ID',
      !appKey && 'B2_APPLICATION_KEY',
    ].filter(Boolean),
  });
});

// Validate media upload metadata before saving (ready for B2 S3 presigned URLs)
app.post('/api/media/validate-upload', (req, res) => {
  const { filename, contentType, sizeBytes, folder } = req.body ?? {};
  const allowedTypes = new Set([
    'image/jpeg',
    'image/png',
    'image/webp',
    'image/gif',
    'video/mp4',
    'video/webm',
    'application/pdf',
  ]);
  const allowedFolders = new Set(['logos', 'galleries', 'posts', 'tickets', 'ads']);

  if (typeof filename !== 'string' || !filename.trim() || filename.length > 180) {
    res.status(400).json({ ok: false, error: 'Nom de fichier invalide.' });
    return;
  }
  if (typeof contentType !== 'string' || !allowedTypes.has(contentType)) {
    res.status(400).json({ ok: false, error: 'Type de fichier non autorisé.' });
    return;
  }
  if (typeof sizeBytes !== 'number' || !Number.isFinite(sizeBytes) || sizeBytes <= 0 || sizeBytes > 50 * 1024 * 1024) {
    res.status(400).json({ ok: false, error: 'Taille maximale autorisée : 50 Mo.' });
    return;
  }
  const safeFolder = typeof folder === 'string' && allowedFolders.has(folder) ? folder : 'galleries';
  const configured = Boolean(
    process.env.B2_ENDPOINT?.trim() &&
      process.env.B2_BUCKET_NAME?.trim() &&
      process.env.B2_KEY_ID?.trim() &&
      process.env.B2_APPLICATION_KEY?.trim(),
  );

  res.json({
    ok: true,
    b2Configured: configured,
    targetPrefix: `bookly/${safeFolder}/`,
    message: configured
      ? 'Fichier validé et prêt pour téléversement B2.'
      : 'Validation réussie. Renseignez les variables B2 côté serveur pour activer le téléversement direct.',
  });
});

// Check Stripe readiness for Phase 2 monetization (never exposes secrets)
app.get('/api/payments/status', (_req, res) => {
  const configured = Boolean(process.env.STRIPE_SECRET_KEY?.trim());
  const webhookConfigured = Boolean(process.env.STRIPE_WEBHOOK_SECRET?.trim());
  const priceEur = Number(process.env.STRIPE_SUBSCRIPTION_PRICE_EUR || 15);
  res.json({
    provider: 'stripe',
    configured,
    webhookConfigured,
    priceEur: Number.isFinite(priceEur) && priceEur > 0 ? priceEur : 15,
    billingPeriodMonths: 3,
    trialDays: 30,
    cardStoragePolicy: 'never_stored_on_server',
  });
});

// Prepare Stripe Checkout intent for Phase 2 subscription (15 EUR / 3 months)
app.post('/api/payments/create-subscription-intent', (req, res) => {
  const { salonId, salonName } = req.body ?? {};
  if (typeof salonId !== 'string' || !/^[a-zA-Z0-9_-]{3,128}$/.test(salonId)) {
    res.status(400).json({ ok: false, error: 'Identifiant de salon invalide.' });
    return;
  }
  if (typeof salonName !== 'string' || !salonName.trim() || salonName.length > 120) {
    res.status(400).json({ ok: false, error: 'Nom de salon invalide.' });
    return;
  }
  const hasStripe = Boolean(process.env.STRIPE_SECRET_KEY?.trim());
  if (!hasStripe) {
    res.status(200).json({
      ok: false,
      configured: false,
      amountEur: 15,
      periodMonths: 3,
      message:
        'Stripe n’est pas encore configuré sur le serveur. Ajoutez STRIPE_SECRET_KEY et STRIPE_WEBHOOK_SECRET dans les secrets d’environnement pour activer le paiement en ligne sécurisé.',
    });
    return;
  }

  // Real Stripe API integration point (no card numbers ever touch this server)
  res.status(501).json({
    ok: false,
    configured: true,
    amountEur: 15,
    periodMonths: 3,
    message: 'Clé Stripe détectée : connectez le webhook /api/webhooks/stripe avec votre ID de prix récurrent.',
  });
});

// Server-side validation of booking time & slot format (paired with Firestore transaction lock)
app.post('/api/bookings/verify-slot', (req, res) => {
  const { salonId, staffId, date, time } = req.body ?? {};
  if (
    typeof salonId !== 'string' ||
    !/^[a-zA-Z0-9_-]{2,128}$/.test(salonId) ||
    typeof staffId !== 'string' ||
    !/^[a-zA-Z0-9_-]{2,128}$/.test(staffId) ||
    typeof date !== 'string' ||
    !/^\d{4}-\d{2}-\d{2}$/.test(date) ||
    typeof time !== 'string' ||
    !/^\d{2}:\d{2}$/.test(time)
  ) {
    res.status(400).json({ ok: false, error: 'Paramètres de créneau invalides.' });
    return;
  }

  const slotDateTime = new Date(`${date}T${time}:00`);
  if (Number.isNaN(slotDateTime.getTime())) {
    res.status(400).json({ ok: false, error: 'Date ou heure invalide.' });
    return;
  }

  const now = new Date();
  const minBookingTime = new Date(now.getTime() - 15 * 60 * 1000);
  if (slotDateTime < minBookingTime) {
    res.status(400).json({ ok: false, error: 'Ce créneau est déjà passé.' });
    return;
  }

  const slotKey = `${salonId}__${staffId}__${date}__${time.replace(':', '-')}`;
  res.json({ ok: true, slotKey, verifiedAt: now.toISOString() });
});

// Server-side ad URL & embed snippet validator (defense-in-depth alongside sandboxed iframe)
app.post('/api/ads/sanitize-check', (req, res) => {
  const { targetUrl, imageUrl, network, embedCode } = req.body ?? {};
  const allowedNetworks = new Set(['direct', 'adsense', 'meta', 'hilltopads', 'monetag', 'other']);
  const errors: string[] = [];

  if (targetUrl && !isSafeHttpUrl(targetUrl)) {
    errors.push('L’URL cible doit commencer par https:// ou http://.');
  }
  if (imageUrl && !isSafeHttpUrl(imageUrl) && !(typeof imageUrl === 'string' && imageUrl.startsWith('/'))) {
    errors.push('L’URL de l’image doit être HTTPS/HTTP ou locale.');
  }
  if (network && !allowedNetworks.has(network)) {
    errors.push('Régie publicitaire non reconnue.');
  }
  if (typeof embedCode === 'string' && embedCode.length > 8000) {
    errors.push('Le code publicitaire dépasse la limite autorisée (8 000 caractères).');
  }
  if (
    typeof embedCode === 'string' &&
    /document\.cookie|localStorage|sessionStorage|window\.parent|window\.top|top\.location|parent\.location|location\.replace|location\.href|window\.open|eval\s*\(|new\s+Function|autoplay|popunder/i.test(
      embedCode,
    )
  ) {
    errors.push(
      'Le code publicitaire contient des instructions interdites (cookies, parent, redirection forcée, pop-under ou lecture automatique).',
    );
  }

  res.json({
    ok: errors.length === 0,
    sandboxMode: 'iframe-isolated-no-same-origin',
    errors,
  });
});

async function startServer() {
  const isProd = process.env.NODE_ENV === 'production';

  if (!isProd) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    if (fs.existsSync(distPath)) {
      app.use(express.static(distPath));
      app.get('*', (_req, res) => {
        res.sendFile(path.join(distPath, 'index.html'));
      });
    }
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Bookly server running on http://localhost:${PORT}`);
  });
}

startServer();
