import React, { createContext, useContext, useEffect, useState } from 'react';

export type Lang = 'fr' | 'en' | 'es';

interface Dictionary {
  navHome: string;
  navDiscover: string;
  navAbout: string;
  navContact: string;
  signIn: string;
  signOut: string;
  clientSpace: string;
  salonSpace: string;
  registerSalon: string;
  superAdmin: string;
  heroTitle: string;
  heroSub: string;
  ctaBookNow: string;
  ctaDiscover: string;
  ctaOpenSalon: string;
  trustFast: string;
  trustVerified: string;
  trustReviews: string;
  trustReminder: string;
  featuredKicker: string;
  featuredTitle: string;
  topRatedLabel: string;
  seeAllCatalog: string;
  bookShort: string;
  quickBookTitle: string;
  quickBookSub: string;
  quickBookFilter: string;
  seeAllSalons: string;
  reviewsCount: string;
  sortTopRated: string;
  sortMostReviewed: string;
  sortRecent: string;
  discoverTitle: string;
  discoverSub: string;
  discoverPlaceholder: string;
  footerTagline: string;
  footerMadeBy: string;
  footerNavTitle: string;
  footerSpacesTitle: string;
  phase1Banner: string;
  phase2Banner: string;
  allCategories: string;
  changePhoto: string;
  saveProfile: string;
}

const TRANSLATIONS: Record<Lang, Dictionary> = {
  fr: {
    navHome: 'Accueil',
    navDiscover: 'Découvrir',
    navAbout: 'À propos',
    navContact: 'Contact',
    signIn: 'Se connecter',
    signOut: 'Se déconnecter',
    clientSpace: 'Mon espace client',
    salonSpace: 'Tableau de bord salon',
    registerSalon: 'Inscrire mon salon',
    superAdmin: 'Super Admin',
    heroTitle: 'Réservez. Beauté. Confiance.',
    heroSub:
      'Trouvez et réservez votre salon de coiffure en quelques clics. Recevez votre ticket numérique avec QR code et un rappel automatique.',
    ctaBookNow: 'Faire une réservation',
    ctaDiscover: 'Découvrir les salons',
    ctaOpenSalon: 'Ouvrir mon salon',
    trustFast: 'Réservation rapide',
    trustVerified: 'Créneaux vérifiés',
    trustReviews: 'Avis vérifiés',
    trustReminder: 'Rappel 30 min avant',
    featuredKicker: 'Les mieux notés · Sélection Bookly',
    featuredTitle: 'Salons mis en avant',
    topRatedLabel: 'Mieux noté',
    seeAllCatalog: 'Voir tout le catalogue',
    bookShort: 'Réserver →',
    quickBookTitle: 'Choisissez un salon',
    quickBookSub: 'Réservation rapide',
    quickBookFilter: 'Filtrer par nom de salon ou ville...',
    seeAllSalons: 'Voir tous les salons',
    reviewsCount: 'avis',
    sortTopRated: 'Mieux notés',
    sortMostReviewed: 'Plus d’avis',
    sortRecent: 'Récents',
    discoverTitle: 'Découvrir les salons',
    discoverSub: 'Comparez les prestations, les avis clients et les disponibilités en temps réel.',
    discoverPlaceholder: 'Rechercher un salon, une ville ou un soin...',
    footerTagline:
      'La plateforme de réservation professionnelle pour les salons de coiffure et instituts de beauté. Tickets QR code, gestion d’équipe et rappels automatiques.',
    footerMadeBy: 'Fait par',
    footerNavTitle: 'Navigation',
    footerSpacesTitle: 'Espaces dédiés',
    phase1Banner: 'Phase 1 active — Lancement 100 % gratuit',
    phase2Banner: 'Phase 2 active',
    allCategories: 'Tous',
    changePhoto: 'Changer la photo',
    saveProfile: 'Enregistrer',
  },
  en: {
    navHome: 'Home',
    navDiscover: 'Discover',
    navAbout: 'About',
    navContact: 'Contact',
    signIn: 'Sign in',
    signOut: 'Sign out',
    clientSpace: 'My client portal',
    salonSpace: 'Salon dashboard',
    registerSalon: 'List my salon',
    superAdmin: 'Super Admin',
    heroTitle: 'Book. Beauty. Confidence.',
    heroSub:
      'Find and book your hair salon in a few clicks. Get your digital QR ticket and an automatic reminder 30 minutes before.',
    ctaBookNow: 'Make a booking',
    ctaDiscover: 'Discover salons',
    ctaOpenSalon: 'List my salon',
    trustFast: 'Fast booking',
    trustVerified: 'Verified slots',
    trustReviews: 'Verified reviews',
    trustReminder: '30-min reminder',
    featuredKicker: 'Top rated · Bookly selection',
    featuredTitle: 'Featured salons',
    topRatedLabel: 'Top rated',
    seeAllCatalog: 'View all salons',
    bookShort: 'Book →',
    quickBookTitle: 'Pick a salon',
    quickBookSub: 'Quick booking',
    quickBookFilter: 'Filter by salon name or city...',
    seeAllSalons: 'View all salons',
    reviewsCount: 'reviews',
    sortTopRated: 'Top rated',
    sortMostReviewed: 'Most reviewed',
    sortRecent: 'Newest',
    discoverTitle: 'Discover salons',
    discoverSub: 'Compare services, real client reviews, and live availability.',
    discoverPlaceholder: 'Search a salon, city, or service...',
    footerTagline:
      'The professional booking platform for hair salons and beauty studios. QR tickets, team scheduling, and automatic reminders.',
    footerMadeBy: 'Made by',
    footerNavTitle: 'Navigation',
    footerSpacesTitle: 'Dedicated spaces',
    phase1Banner: 'Phase 1 live — 100% free launch',
    phase2Banner: 'Phase 2 live',
    allCategories: 'All',
    changePhoto: 'Change photo',
    saveProfile: 'Save',
  },
  es: {
    navHome: 'Inicio',
    navDiscover: 'Descubrir',
    navAbout: 'Acerca de',
    navContact: 'Contacto',
    signIn: 'Iniciar sesión',
    signOut: 'Cerrar sesión',
    clientSpace: 'Mi espacio cliente',
    salonSpace: 'Panel del salón',
    registerSalon: 'Registrar mi salón',
    superAdmin: 'Super Admin',
    heroTitle: 'Reserva. Belleza. Confianza.',
    heroSub:
      'Encuentra y reserva tu peluquería en pocos clics. Recibe tu ticket digital con código QR y un recordatorio automático.',
    ctaBookNow: 'Hacer una reserva',
    ctaDiscover: 'Descubrir salones',
    ctaOpenSalon: 'Abrir mi salón',
    trustFast: 'Reserva rápida',
    trustVerified: 'Horarios verificados',
    trustReviews: 'Reseñas verificadas',
    trustReminder: 'Recordatorio 30 min',
    featuredKicker: 'Mejor valorados · Selección Bookly',
    featuredTitle: 'Salones destacados',
    topRatedLabel: 'Mejor valorado',
    seeAllCatalog: 'Ver todo el catálogo',
    bookShort: 'Reservar →',
    quickBookTitle: 'Elige un salón',
    quickBookSub: 'Reserva rápida',
    quickBookFilter: 'Filtrar por nombre o ciudad...',
    seeAllSalons: 'Ver todos los salones',
    reviewsCount: 'reseñas',
    sortTopRated: 'Mejor valorados',
    sortMostReviewed: 'Más reseñas',
    sortRecent: 'Recientes',
    discoverTitle: 'Descubrir salones',
    discoverSub: 'Compara servicios, opiniones reales y disponibilidad en tiempo real.',
    discoverPlaceholder: 'Buscar un salón, ciudad o servicio...',
    footerTagline:
      'La plataforma profesional de reservas para peluquerías y salones de belleza. Tickets QR, equipo y recordatorios automáticos.',
    footerMadeBy: 'Hecho por',
    footerNavTitle: 'Navegación',
    footerSpacesTitle: 'Espacios dedicados',
    phase1Banner: 'Fase 1 activa — Lanzamiento 100 % gratuito',
    phase2Banner: 'Fase 2 activa',
    allCategories: 'Todos',
    changePhoto: 'Cambiar foto',
    saveProfile: 'Guardar',
  },
};

interface I18nContextValue {
  lang: Lang;
  setLang: (lang: Lang) => void;
  t: Dictionary;
}

const I18nContext = createContext<I18nContextValue>({
  lang: 'fr',
  setLang: () => {},
  t: TRANSLATIONS.fr,
});

export const I18nProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [lang, setLangState] = useState<Lang>(() => {
    try {
      const saved = localStorage.getItem('bookly_lang') as Lang | null;
      if (saved === 'fr' || saved === 'en' || saved === 'es') return saved;
    } catch {
      // ignore
    }
    return 'fr';
  });

  const setLang = (next: Lang) => {
    setLangState(next);
    try {
      localStorage.setItem('bookly_lang', next);
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    document.documentElement.lang = lang;
  }, [lang]);

  return (
    <I18nContext.Provider value={{ lang, setLang, t: TRANSLATIONS[lang] }}>
      {children}
    </I18nContext.Provider>
  );
};

export function useI18n() {
  return useContext(I18nContext);
}
