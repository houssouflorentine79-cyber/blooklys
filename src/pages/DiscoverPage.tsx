import React, { useMemo, useState } from 'react';
import { BadgeCheck, Heart, MapPin, Search, Star, Store } from 'lucide-react';
import { BOOKLY_ASSETS, type Advertisement, type AppView, type Salon, type UserProfile } from '../types/bookly';
import { AdSlot } from '../components/AdSlot';
import { safeUrl } from '../lib/firebase';
import { isSalonPubliclyVisible } from '../lib/salonProfile';
import { useI18n } from '../lib/i18n';

interface DiscoverPageProps {
  salons: Salon[];
  ads: Advertisement[];
  user?: UserProfile | null;
  onToggleFavorite?: (salonId: string) => void;
  onNavigate: (view: AppView) => void;
}

const CATEGORIES = ['Tous', 'Coupe', 'Tresses', 'Brushing', 'Coloration', 'Barbe', 'Soins'];

export const DiscoverPage: React.FC<DiscoverPageProps> = ({
  salons,
  ads,
  user,
  onToggleFavorite,
  onNavigate,
}) => {
  const { t } = useI18n();
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState('Tous');
  const [cityFilter, setCityFilter] = useState('Toutes');
  const [onlyFavorites, setOnlyFavorites] = useState(false);
  const [sortBy, setSortBy] = useState<'rating' | 'reviews' | 'recent'>('rating');

  const cities = useMemo(() => {
    const set = new Set<string>();
    salons.forEach((s) => {
      if (isSalonPubliclyVisible(s) && s.city?.trim()) set.add(s.city.trim());
    });
    return ['Toutes', ...Array.from(set).sort((a, b) => a.localeCompare(b, 'fr'))];
  }, [salons]);

  const favoriteIds = user?.favoriteSalonIds || [];

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = salons.filter((s) => {
      if (!isSalonPubliclyVisible(s)) return false;
      if (onlyFavorites && !favoriteIds.includes(s.id)) return false;
      const matchesCity = cityFilter === 'Toutes' || s.city.trim().toLowerCase() === cityFilter.toLowerCase();
      const matchesCat = category === 'Tous' || (s.categories || []).some((c) => c.toLowerCase().includes(category.toLowerCase()));
      const matchesQ =
        !q ||
        s.name.toLowerCase().includes(q) ||
        s.city.toLowerCase().includes(q) ||
        (s.address || '').toLowerCase().includes(q) ||
        (s.tagline || '').toLowerCase().includes(q) ||
        (s.categories || []).some((c) => c.toLowerCase().includes(q));
      return matchesCity && matchesCat && matchesQ;
    });
    if (sortBy === 'rating') {
      return [...list].sort((a, b) => (b.rating ?? 0) - (a.rating ?? 0) || (b.reviewCount ?? 0) - (a.reviewCount ?? 0));
    }
    if (sortBy === 'reviews') {
      return [...list].sort((a, b) => (b.reviewCount ?? 0) - (a.reviewCount ?? 0) || (b.rating ?? 0) - (a.rating ?? 0));
    }
    return [...list].sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
  }, [salons, query, category, cityFilter, onlyFavorites, favoriteIds, sortBy]);

  return (
    <div className="min-h-[70vh] bg-[#F7F6FB]">
      <div className="bg-[#0B0714] text-white py-12 border-b border-white/10">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <h1 className="font-display font-extrabold text-3xl sm:text-4xl tracking-tight">
            {t.discoverTitle}
          </h1>
          <p className="text-white/70 mt-2 text-sm sm:text-base max-w-xl">
            {t.discoverSub}
          </p>

          <div className="mt-6 flex flex-col sm:flex-row gap-3 max-w-3xl">
            <div className="relative flex-1">
              <Search className="w-5 h-5 text-white/50 absolute left-4 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={t.discoverPlaceholder}
                className="w-full rounded-2xl bg-white/10 border border-white/15 pl-12 pr-4 py-3.5 text-sm text-white placeholder:text-white/50 focus:outline-none focus:ring-2 focus:ring-[#7C3AED]"
              />
            </div>
            <select
              value={cityFilter}
              onChange={(e) => setCityFilter(e.target.value)}
              aria-label="Filtrer par ville"
              className="rounded-2xl bg-white/10 border border-white/15 px-4 py-3.5 text-sm text-white focus:outline-none focus:ring-2 focus:ring-[#7C3AED]"
            >
              {cities.map((city) => (
                <option key={city} value={city} className="text-[#120D1F]">
                  {city === 'Toutes' ? 'Toutes les villes' : city}
                </option>
              ))}
            </select>
          </div>

          <div className="mt-5 flex flex-wrap items-center gap-2">
            {CATEGORIES.map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => setCategory(cat)}
                className={`px-4 py-2 rounded-xl text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  category === cat
                    ? 'bg-[#7C3AED] text-white'
                    : 'bg-white/10 text-white/80 hover:bg-white/20'
                }`}
              >
                {cat === 'Tous' ? t.allCategories : cat}
              </button>
            ))}
            {user && (
              <button
                type="button"
                onClick={() => setOnlyFavorites((v) => !v)}
                className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  onlyFavorites
                    ? 'bg-rose-500 text-white'
                    : 'bg-white/10 text-white/80 hover:bg-white/20'
                }`}
              >
                <Heart className={`w-3.5 h-3.5 ${onlyFavorites ? 'fill-white' : ''}`} />
                <span>Favoris ({favoriteIds.length})</span>
              </button>
            )}
          </div>
        </div>
      </div>

      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-10 space-y-8">
        <AdSlot ads={ads} page="discover" placement="top_banner" dismissible />

        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-sm text-[#5E5475] tabular-nums">
            <strong className="text-[#120D1F]">{filtered.length}</strong> salon{filtered.length > 1 ? 's' : ''}
          </p>
          <select
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value as 'rating' | 'reviews' | 'recent')}
            className="rounded-xl border border-[#E8E5F2] bg-white px-3.5 py-2 text-xs font-semibold text-[#120D1F] focus:outline-none focus:ring-2 focus:ring-[#7C3AED]"
          >
            <option value="rating">{t.sortTopRated}</option>
            <option value="reviews">{t.sortMostReviewed}</option>
            <option value="recent">{t.sortRecent}</option>
          </select>
        </div>

        {filtered.length === 0 ? (
          <div className="rounded-3xl bg-white border border-[#E8E5F2] p-12 text-center">
            <Store className="w-10 h-10 text-[#6D28D9] mx-auto mb-3" />
            <h2 className="font-display font-bold text-lg text-[#120D1F]">
              Aucun salon ne correspond à votre recherche
            </h2>
            <p className="text-sm text-[#5E5475] mt-1">
              Essayez un autre mot-clé ou réinitialisez les filtres.
            </p>
            <button
              type="button"
              onClick={() => {
                setQuery('');
                setCategory('Tous');
                setCityFilter('Toutes');
                setOnlyFavorites(false);
              }}
              className="mt-5 rounded-xl bg-[#6D28D9] text-white px-5 py-2.5 text-sm font-semibold hover:bg-[#5B21B6] transition-colors cursor-pointer"
            >
              Réinitialiser
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
            {filtered.map((salon) => {
              const cover = safeUrl(salon.coverUrl) || BOOKLY_ASSETS.salonElegance;
              const isFav = favoriteIds.includes(salon.id);
              return (
                <div
                  key={salon.id}
                  className="group relative rounded-2xl bg-white border border-[#E8E5F2] overflow-hidden hover:border-[#C4B5FD] hover:shadow-lg transition-all flex flex-col"
                >
                  {onToggleFavorite && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onToggleFavorite(salon.id);
                      }}
                      aria-label={isFav ? 'Retirer des favoris' : 'Ajouter aux favoris'}
                      className="absolute top-3 right-3 z-10 p-2 rounded-full bg-black/45 hover:bg-black/70 backdrop-blur-sm text-white transition-colors cursor-pointer"
                    >
                      <Heart className={`w-4 h-4 ${isFav ? 'fill-rose-500 text-rose-500' : ''}`} />
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => onNavigate({ page: 'salon', salonId: salon.id })}
                    className="text-left flex-1 flex flex-col cursor-pointer"
                  >
                    <div className="relative h-48 bg-[#120D1F] overflow-hidden w-full">
                      <img
                        src={cover}
                        alt={salon.name}
                        referrerPolicy="no-referrer"
                        className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                      />
                      <div className="absolute inset-0 bg-gradient-to-t from-black/60 via-transparent to-transparent" />
                      <div className="absolute bottom-3 left-3 flex items-center gap-1.5 text-xs font-medium text-white">
                        <MapPin className="w-3.5 h-3.5 text-[#C4B5FD]" />
                        <span>{salon.city}</span>
                      </div>
                      {salon.delayMinutes && salon.delayMinutes > 0 ? (
                        <span className="absolute bottom-3 right-3 px-2 py-0.5 rounded-lg bg-amber-500 text-white text-[10px] font-bold">
                          Retard +{salon.delayMinutes} min
                        </span>
                      ) : null}
                    </div>
                    <div className="p-5 flex-1 flex flex-col justify-between w-full">
                      <div>
                        <div className="flex items-center gap-1.5">
                          <h3 className="font-display font-bold text-lg text-[#120D1F] truncate">
                            {salon.name}
                          </h3>
                          {salon.verified && <BadgeCheck className="w-4 h-4 text-[#7C3AED] shrink-0" />}
                        </div>
                        <p className="text-sm text-[#5E5475] mt-1 line-clamp-2">
                          {salon.tagline || salon.description}
                        </p>
                        <p className="text-xs text-[#6B6182] mt-3">
                          {(salon.categories || ['Coiffure']).slice(0, 4).join(' · ')}
                        </p>
                      </div>
                      <div className="mt-4 pt-4 border-t border-[#F1EEF8] flex items-center justify-between text-xs">
                        <span className="inline-flex items-center gap-1 font-semibold text-[#120D1F] tabular-nums">
                          <Star className="w-3.5 h-3.5 fill-amber-400 text-amber-400" />
                          {(salon.rating ?? 0).toFixed(1)}
                          <span className="text-[#6B6182] font-normal">({salon.reviewCount ?? 0})</span>
                        </span>
                        <span className="font-semibold text-[#6D28D9]">Voir le profil →</span>
                      </div>
                    </div>
                  </button>
                </div>
              );
            })}
          </div>
        )}

        <AdSlot ads={ads} page="discover" placement="footer_banner" />
      </div>
    </div>
  );
};
