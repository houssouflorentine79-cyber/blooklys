import React, { useState } from 'react';
import {
  ArrowRight,
  CalendarCheck,
  ShieldCheck,
  Star,
  Headphones,
  MapPin,
  BadgeCheck,
  QrCode,
  Bell,
  Store,
  X,
} from 'lucide-react';
import { BOOKLY_ASSETS, type Advertisement, type AppView, type PlatformConfig, type Salon } from '../types/bookly';
import { BooklyLogo } from '../components/BooklyLogo';
import { AdSlot } from '../components/AdSlot';
import { safeUrl } from '../lib/firebase';
import { useI18n } from '../lib/i18n';

interface HomePageProps {
  salons: Salon[];
  ads: Advertisement[];
  platformConfig: PlatformConfig;
  isAdmin: boolean;
  onNavigate: (view: AppView) => void;
  onSeedSample?: () => void;
}

export const HomePage: React.FC<HomePageProps> = ({
  salons,
  ads,
  platformConfig,
  isAdmin,
  onNavigate,
  onSeedSample,
}) => {
  const { t } = useI18n();
  const featured = [...salons]
    .filter((s) => s.status !== 'suspended')
    .sort((a, b) => (b.rating ?? 0) - (a.rating ?? 0) || (b.reviewCount ?? 0) - (a.reviewCount ?? 0))
    .slice(0, 3);
  const [quickBookOpen, setQuickBookOpen] = useState(false);
  const [quickCity, setQuickCity] = useState('');

  const bookableSalons = salons.filter(
    (s) =>
      s.status !== 'suspended' &&
      (!quickCity.trim() ||
        s.name.toLowerCase().includes(quickCity.trim().toLowerCase()) ||
        s.city.toLowerCase().includes(quickCity.trim().toLowerCase())),
  );

  return (
    <div className="bg-white">
      {/* HERO SECTION — Obsidian Black + Royal Violet Glow matching mockup */}
      <section className="relative bg-[#0B0714] overflow-hidden">
        {/* Background generated beauty editorial portrait */}
        <img
          src={BOOKLY_ASSETS.heroBraids}
          alt="Bookly beauté et coiffure"
          referrerPolicy="no-referrer"
          className="absolute inset-0 w-full h-full object-cover object-[72%_center] opacity-90 pointer-events-none select-none"
        />
        {/* Measured scrim ensuring high text legibility on left half */}
        <div className="absolute inset-0 bg-gradient-to-r from-[#0B0714] via-[#0B0714]/88 to-[#0B0714]/25 pointer-events-none" />
        <div className="absolute inset-0 bg-gradient-to-t from-[#0B0714] via-transparent to-transparent pointer-events-none" />

        <div className="relative max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-14 pb-12 sm:pt-20 sm:pb-16 lg:pt-24 lg:pb-20">
          <div className="max-w-xl">
            <BooklyLogo variant="light" size="hero" />
            <h1 className="font-display font-extrabold text-white text-2xl sm:text-4xl tracking-tight mt-5 leading-tight text-balance">
              {t.heroTitle}
            </h1>
            <p className="text-base sm:text-lg text-white/75 mt-4 leading-relaxed max-w-md">
              {t.heroSub}
            </p>

            <div className="mt-8 flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={() => setQuickBookOpen(true)}
                className="inline-flex items-center gap-2 rounded-2xl bg-[#7C3AED] hover:bg-[#6D28D9] text-white font-semibold px-6 py-3.5 text-sm sm:text-base transition-colors shadow-lg shadow-[#7C3AED]/30 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <CalendarCheck className="w-4 h-4" />
                <span>{t.ctaBookNow}</span>
              </button>
              <button
                type="button"
                onClick={() => onNavigate({ page: 'discover' })}
                className="inline-flex items-center gap-2 rounded-2xl border border-white/25 bg-white/10 hover:bg-white/15 text-white font-semibold px-5 py-3.5 text-sm transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <span>{t.ctaDiscover}</span>
                <ArrowRight className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => onNavigate({ page: 'salon_dashboard' })}
                className="inline-flex items-center gap-2 rounded-2xl border border-white/15 bg-transparent hover:bg-white/10 text-white/90 font-medium px-4 py-3.5 text-sm transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Store className="w-4 h-4 text-[#C4B5FD]" />
                <span>{t.ctaOpenSalon}</span>
              </button>
            </div>
          </div>

          {/* Optional Super Admin managed hero banner ad (matches mockup) */}
          <div className="mt-10 sm:mt-14">
            <AdSlot ads={ads} page="home" placement="top_banner" dismissible />
          </div>
        </div>
      </section>

      {/* 4-COLUMN TRUST STRIP (exact layout below hero in mockup) */}
      <section className="bg-white border-b border-[#E8E5F2]">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6">
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-6 text-center">
            <div className="flex flex-col items-center gap-2">
              <CalendarCheck className="w-6 h-6 text-[#120D1F]" strokeWidth={1.8} />
              <span className="text-sm font-semibold text-[#120D1F]">{t.trustFast}</span>
            </div>
            <div className="flex flex-col items-center gap-2">
              <ShieldCheck className="w-6 h-6 text-[#120D1F]" strokeWidth={1.8} />
              <span className="text-sm font-semibold text-[#120D1F]">{t.trustVerified}</span>
            </div>
            <div className="flex flex-col items-center gap-2">
              <Star className="w-6 h-6 text-[#120D1F]" strokeWidth={1.8} />
              <span className="text-sm font-semibold text-[#120D1F]">{t.trustReviews}</span>
            </div>
            <div className="flex flex-col items-center gap-2">
              <Headphones className="w-6 h-6 text-[#120D1F]" strokeWidth={1.8} />
              <span className="text-sm font-semibold text-[#120D1F]">{t.trustReminder}</span>
            </div>
          </div>
        </div>
      </section>

      {/* FEATURED SALONS (live Firestore data, sorted by top rating) */}
      <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-16">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 mb-8">
          <div>
            <p className="text-xs font-semibold text-[#6D28D9]">{t.featuredKicker}</p>
            <h2 className="font-display font-extrabold text-2xl sm:text-3xl text-[#120D1F] tracking-tight mt-1">
              {t.featuredTitle}
            </h2>
          </div>
          <button
            type="button"
            onClick={() => onNavigate({ page: 'discover' })}
            className="inline-flex items-center gap-1.5 text-sm font-semibold text-[#6D28D9] hover:text-[#5B21B6] transition-colors cursor-pointer"
          >
            <span>{t.seeAllCatalog}</span>
            <ArrowRight className="w-4 h-4" />
          </button>
        </div>

        {featured.length > 0 ? (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
            {featured.map((salon) => {
              const cover = safeUrl(salon.coverUrl) || BOOKLY_ASSETS.salonElegance;
              return (
                <button
                  key={salon.id}
                  type="button"
                  onClick={() => onNavigate({ page: 'salon', salonId: salon.id })}
                  className="group text-left rounded-2xl bg-white border border-[#E8E5F2] overflow-hidden hover:border-[#C4B5FD] hover:shadow-lg transition-all cursor-pointer flex flex-col"
                >
                  <div className="relative h-48 overflow-hidden bg-[#120D1F]">
                    <img
                      src={cover}
                      alt={salon.name}
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                    />
                    <div className="absolute inset-0 bg-gradient-to-t from-black/60 via-transparent to-transparent" />
                    <div className="absolute bottom-3 left-3 flex items-center gap-2 text-white text-xs font-medium">
                      <MapPin className="w-3.5 h-3.5 text-[#C4B5FD]" />
                      <span>{salon.city}</span>
                    </div>
                  </div>
                  <div className="p-5 flex-1 flex flex-col justify-between">
                    <div>
                      <div className="flex items-center gap-1.5">
                        <h3 className="font-display font-bold text-lg text-[#120D1F] truncate">
                          {salon.name}
                        </h3>
                        {salon.verified && <BadgeCheck className="w-4 h-4 text-[#7C3AED] shrink-0" />}
                      </div>
                      <p className="text-sm text-[#5E5475] mt-1 line-clamp-2">
                        {salon.tagline || salon.description || 'Salon partenaire Bookly'}
                      </p>
                      <div className="mt-3 flex items-center gap-2 text-xs text-[#5E5475]">
                        <span>{(salon.categories || ['Coiffure']).slice(0, 3).join(' · ')}</span>
                      </div>
                    </div>
                    <div className="mt-4 pt-4 border-t border-[#F1EEF8] flex items-center justify-between text-xs">
                      <span className="inline-flex items-center gap-1 font-semibold text-[#120D1F] tabular-nums">
                        <Star className="w-3.5 h-3.5 fill-amber-400 text-amber-400" />
                        {(salon.rating ?? 0).toFixed(1)}
                        <span className="text-[#6B6182] font-normal">({salon.reviewCount ?? 0} {t.reviewsCount})</span>
                        {(salon.rating ?? 0) >= 4.5 && (
                          <span className="ml-1 text-[#6D28D9] font-semibold">· {t.topRatedLabel}</span>
                        )}
                      </span>
                      <span className="font-semibold text-[#6D28D9] group-hover:translate-x-0.5 transition-transform">
                        {t.bookShort}
                      </span>
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        ) : (
          <div className="rounded-3xl bg-[#F7F6FB] border border-[#E8E5F2] p-10 text-center">
            <Store className="w-10 h-10 text-[#6D28D9] mx-auto mb-3" />
            <h3 className="font-display font-bold text-lg text-[#120D1F]">
              Aucun salon publié pour le moment
            </h3>
            <p className="text-sm text-[#5E5475] mt-1 max-w-md mx-auto">
              Créez votre premier salon professionnel gratuitement dès aujourd’hui pour apparaître sur Bookly.
            </p>
            <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
              <button
                type="button"
                onClick={() => onNavigate({ page: 'salon_dashboard' })}
                className="rounded-xl bg-[#6D28D9] hover:bg-[#5B21B6] text-white px-5 py-2.5 text-sm font-semibold transition-colors cursor-pointer"
              >
                Inscrire mon salon
              </button>
              {isAdmin && onSeedSample && (
                <button
                  type="button"
                  onClick={onSeedSample}
                  className="rounded-xl border border-[#C4B5FD] bg-white hover:bg-[#F5F3FF] text-[#5B21B6] px-5 py-2.5 text-sm font-semibold transition-colors cursor-pointer"
                >
                  Initialiser 3 salons de départ
                </button>
              )}
            </div>
          </div>
        )}
      </section>

      {/* Mid-page AdSlot */}
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pb-12">
        <AdSlot ads={ads} page="home" placement="mid_banner" />
      </div>

      {/* HOW IT WORKS — Clean editorial split */}
      <section className="bg-[#F7F6FB] border-y border-[#E8E5F2]">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-16">
          <div className="max-w-2xl mb-12">
            <p className="text-xs font-semibold text-[#6D28D9]">Simple, fiable et installable</p>
            <h2 className="font-display font-extrabold text-2xl sm:text-3xl text-[#120D1F] tracking-tight mt-1 text-balance">
              Une expérience conçue pour les clients et les professionnels
            </h2>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
            <div className="rounded-2xl bg-white border border-[#E8E5F2] p-6">
              <div className="w-11 h-11 rounded-xl bg-[#F5F3FF] text-[#6D28D9] flex items-center justify-center mb-4">
                <CalendarCheck className="w-5 h-5" />
              </div>
              <h3 className="font-display font-bold text-lg text-[#120D1F]">01. Réservation en temps réel</h3>
              <p className="text-sm text-[#5E5475] mt-2 leading-relaxed">
                Choisissez le service, le coiffeur et l’horaire exact. Notre serveur empêche toute double réservation.
              </p>
            </div>
            <div className="rounded-2xl bg-white border border-[#E8E5F2] p-6">
              <div className="w-11 h-11 rounded-xl bg-[#F5F3FF] text-[#6D28D9] flex items-center justify-center mb-4">
                <QrCode className="w-5 h-5" />
              </div>
              <h3 className="font-display font-bold text-lg text-[#120D1F]">02. Ticket numérique QR</h3>
              <p className="text-sm text-[#5E5475] mt-2 leading-relaxed">
                Chaque rendez-vous génère un numéro unique et un QR code téléchargeable à présenter au salon.
              </p>
            </div>
            <div className="rounded-2xl bg-white border border-[#E8E5F2] p-6">
              <div className="w-11 h-11 rounded-xl bg-[#F5F3FF] text-[#6D28D9] flex items-center justify-center mb-4">
                <Bell className="w-5 h-5" />
              </div>
              <h3 className="font-display font-bold text-lg text-[#120D1F]">03. Rappels automatiques</h3>
              <p className="text-sm text-[#5E5475] mt-2 leading-relaxed">
                Client et salon reçoivent un rappel 30 minutes avant la prestation, avec gestion des empêchements.
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* PROFESSIONAL PRICING BANNER (Phase 1 vs Phase 2 transparent) */}
      <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-16">
        <div className="rounded-3xl bg-[#0B0714] text-white p-8 sm:p-12 flex flex-col lg:flex-row lg:items-center justify-between gap-8 relative overflow-hidden">
          <div className="absolute -right-24 -top-24 w-72 h-72 rounded-full bg-[#7C3AED]/30 blur-3xl pointer-events-none" />
          <div className="relative max-w-xl">
            <p className="text-xs font-semibold text-[#C4B5FD]">
              {platformConfig.phase === 1 ? 'Phase 1 active — Lancement 100 % gratuit' : `Phase 2 active — ${platformConfig.subscriptionPriceEur} € / ${platformConfig.subscriptionMonths} mois`}
            </p>
            <h2 className="font-display font-extrabold text-2xl sm:text-3xl tracking-tight mt-2 text-balance">
              {platformConfig.phase === 1
                ? 'Toutes les fonctionnalités Bookly sont gratuites pour les salons'
                : `${platformConfig.trialDays} jours d’essai gratuit, puis ${platformConfig.subscriptionPriceEur} € pour ${platformConfig.subscriptionMonths} mois`}
            </h2>
            <p className="text-sm text-white/70 mt-3 leading-relaxed">
              Page publique unique, QR code partageable, calendrier, gestion d’équipe, publications et statistiques réelles sans aucun prélèvement automatique surprise.
            </p>
          </div>
          <div className="relative shrink-0">
            <button
              type="button"
              onClick={() => onNavigate({ page: 'salon_dashboard' })}
              className="inline-flex items-center gap-2 rounded-2xl bg-[#7C3AED] hover:bg-[#6D28D9] text-white font-semibold px-6 py-3.5 text-sm transition-colors whitespace-nowrap cursor-pointer"
            >
              <span>Créer mon espace salon</span>
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>
        </div>
      </section>

      {/* Quick Booking Salon Picker Modal (no ads) */}
      {quickBookOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#0B0714]/75 backdrop-blur-sm p-4">
          <div className="w-full max-w-lg rounded-3xl bg-white border border-[#E8E5F2] shadow-2xl overflow-hidden">
            <div className="bg-[#0B0714] px-6 py-5 flex items-center justify-between text-white">
              <div>
                <p className="text-xs text-[#C4B5FD]">Réservation rapide</p>
                <h2 className="font-display font-bold text-lg">Choisissez un salon</h2>
              </div>
              <button
                type="button"
                onClick={() => setQuickBookOpen(false)}
                className="p-1.5 rounded-xl hover:bg-white/10 cursor-pointer"
                aria-label="Fermer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-6 space-y-4">
              <input
                type="text"
                value={quickCity}
                onChange={(e) => setQuickCity(e.target.value)}
                placeholder="Filtrer par nom de salon ou ville..."
                className="w-full rounded-xl border border-[#D4CDEE] px-4 py-3 text-sm focus:outline-none focus:ring-2 focus:ring-[#7C3AED]"
              />

              <div className="max-h-72 overflow-y-auto space-y-2.5">
                {bookableSalons.length === 0 ? (
                  <div className="rounded-2xl bg-[#F7F6FB] border border-[#E8E5F2] p-6 text-center">
                    <p className="text-sm font-semibold text-[#120D1F]">Aucun salon trouvé</p>
                    <p className="text-xs text-[#5E5475] mt-1">
                      Parcourez tout le catalogue ou créez votre propre salon.
                    </p>
                    <button
                      type="button"
                      onClick={() => {
                        setQuickBookOpen(false);
                        onNavigate({ page: 'salon_dashboard' });
                      }}
                      className="mt-3 rounded-xl bg-[#6D28D9] text-white px-4 py-2 text-xs font-semibold cursor-pointer"
                    >
                      Inscrire mon salon
                    </button>
                  </div>
                ) : (
                  bookableSalons.map((s) => (
                    <button
                      key={s.id}
                      type="button"
                      onClick={() => {
                        setQuickBookOpen(false);
                        onNavigate({ page: 'salon', salonId: s.id });
                      }}
                      className="w-full text-left rounded-2xl border border-[#E8E5F2] hover:border-[#7C3AED] hover:bg-[#F5F3FF]/60 p-3.5 flex items-center gap-3.5 transition-colors cursor-pointer"
                    >
                      <img
                        src={safeUrl(s.coverUrl) || BOOKLY_ASSETS.salonElegance}
                        alt={s.name}
                        referrerPolicy="no-referrer"
                        className="w-14 h-14 rounded-xl object-cover shrink-0 bg-[#120D1F]"
                      />
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1">
                          <p className="font-display font-bold text-sm text-[#120D1F] truncate">{s.name}</p>
                          {s.verified && <BadgeCheck className="w-4 h-4 text-[#7C3AED] shrink-0" />}
                        </div>
                        <p className="text-xs text-[#5E5475] truncate">{s.city} · {(s.categories || ['Coiffure']).slice(0, 2).join(', ')}</p>
                        <p className="text-xs font-semibold text-[#120D1F] inline-flex items-center gap-1 mt-0.5 tabular-nums">
                          <Star className="w-3 h-3 fill-amber-400 text-amber-400" /> {(s.rating ?? 0).toFixed(1)}
                        </p>
                      </div>
                      <span className="text-xs font-semibold text-[#6D28D9] whitespace-nowrap shrink-0">
                        Réserver →
                      </span>
                    </button>
                  ))
                )}
              </div>

              <button
                type="button"
                onClick={() => {
                  setQuickBookOpen(false);
                  onNavigate({ page: 'discover' });
                }}
                className="w-full rounded-xl border border-[#D4CDEE] hover:bg-[#F5F3FF] text-[#120D1F] py-2.5 text-xs font-semibold transition-colors cursor-pointer"
              >
                Voir tous les salons ({salons.length})
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
