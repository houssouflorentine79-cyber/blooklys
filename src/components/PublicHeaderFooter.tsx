import React, { useState } from 'react';
import { LogOut, Menu, X, User as UserIcon, Store, Shield, Globe } from 'lucide-react';
import { BooklyLogo } from './BooklyLogo';
import { PWAInstallButton } from './PWAInstallButton';
import { DownloadAppButton } from './DownloadAppModal';
import { useI18n, type Lang } from '../lib/i18n';
import { safeUrl } from '../lib/firebase';
import type { AppView, UserProfile } from '../types/bookly';

interface PublicHeaderProps {
  view: AppView;
  user: UserProfile | null;
  isAdmin: boolean;
  hasSalon: boolean;
  variant?: 'hero' | 'solid';
  onNavigate: (view: AppView) => void;
  onSignIn: () => void;
  onSignOut: () => void;
  onOpenDownload?: () => void;
}

export const PublicHeader: React.FC<PublicHeaderProps> = ({
  view,
  user,
  isAdmin,
  hasSalon,
  variant = 'hero',
  onNavigate,
  onSignIn,
  onSignOut,
  onOpenDownload,
}) => {
  const [mobileOpen, setMobileOpen] = useState(false);
  const [accountOpen, setAccountOpen] = useState(false);
  const { lang, setLang, t } = useI18n();

  const isDark = variant === 'hero';
  const navItems: Array<{ label: string; target: AppView; active: boolean }> = [
    { label: t.navHome, target: { page: 'home' }, active: view.page === 'home' },
    { label: t.navDiscover, target: { page: 'discover' }, active: view.page === 'discover' || view.page === 'salon' },
    { label: t.navAbout, target: { page: 'about' }, active: view.page === 'about' },
    { label: t.navContact, target: { page: 'contact' }, active: view.page === 'contact' },
  ];

  const handleNav = (target: AppView) => {
    setMobileOpen(false);
    setAccountOpen(false);
    onNavigate(target);
  };

  return (
    <header
      className={`sticky top-0 z-40 w-full transition-colors ${
        isDark
          ? 'bg-[#0B0714]/90 backdrop-blur-md border-b border-white/10'
          : 'bg-white/95 backdrop-blur-md border-b border-[#E8E5F2]'
      }`}
    >
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-8">
        {/* Zone 1: Brand wordmark */}
        <button
          type="button"
          onClick={() => handleNav({ page: 'home' })}
          className="cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-[#7C3AED] rounded-lg"
        >
          <BooklyLogo variant={isDark ? 'light' : 'dark'} size="md" />
        </button>

        {/* Zone 2: 4 clean single-line navigation links */}
        <nav className="hidden md:flex items-center gap-7" aria-label="Navigation principale">
          {navItems.map((item) => (
            <button
              key={item.label}
              type="button"
              onClick={() => handleNav(item.target)}
              className={`text-sm font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer pb-0.5 border-b-2 ${
                item.active
                  ? isDark
                    ? 'text-white border-[#7C3AED]'
                    : 'text-[#6D28D9] border-[#6D28D9]'
                  : isDark
                    ? 'text-white/75 border-transparent hover:text-white'
                    : 'text-[#4A4260] border-transparent hover:text-[#120D1F]'
              }`}
            >
              {item.label}
            </button>
          ))}
        </nav>

        {/* Zone 3: Download App + Language switch + Account trigger */}
        <div className="flex items-center gap-2 shrink-0">
          {onOpenDownload && (
            <div className="hidden sm:block">
              <DownloadAppButton tone={isDark ? 'dark' : 'light'} onClick={onOpenDownload} compact />
            </div>
          )}
          <button
            type="button"
            onClick={() => setLang(lang === 'fr' ? 'en' : lang === 'en' ? 'es' : 'fr')}
            className={`inline-flex items-center gap-1 rounded-lg px-2 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              isDark ? 'text-white/80 hover:bg-white/10' : 'text-[#4A4260] hover:bg-[#F5F3FF]'
            }`}
            title="Changer de langue / Switch language"
          >
            <Globe className="w-3.5 h-3.5 text-[#A78BFA]" />
            <span>{lang.toUpperCase()}</span>
          </button>

          {user ? (
            <div className="relative">
              <button
                type="button"
                onClick={() => setAccountOpen((prev) => !prev)}
                className={`inline-flex items-center gap-2.5 rounded-xl px-3 py-2 text-sm font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  isDark
                    ? 'bg-white/10 hover:bg-white/15 text-white border border-white/15'
                    : 'bg-[#F5F3FF] hover:bg-[#EDE9FE] text-[#120D1F] border border-[#DDD6FE]'
                }`}
              >
                {safeUrl(user.photoURL) ? (
                  <img
                    src={safeUrl(user.photoURL)}
                    alt={user.displayName}
                    referrerPolicy="no-referrer"
                    className="w-6 h-6 rounded-full object-cover shrink-0"
                  />
                ) : (
                  <span className="w-6 h-6 rounded-full bg-[#7C3AED] text-white text-xs font-bold flex items-center justify-center shrink-0">
                    {user.displayName.charAt(0).toUpperCase()}
                  </span>
                )}
                <span className="max-w-[110px] truncate">{user.displayName.split(' ')[0]}</span>
              </button>

              {accountOpen && (
                <div className="absolute right-0 mt-2 w-60 rounded-2xl bg-white border border-[#E8E5F2] shadow-xl py-2 z-50">
                  <div className="px-4 py-2 border-b border-[#E8E5F2]">
                    <p className="text-sm font-semibold text-[#120D1F] truncate">{user.displayName}</p>
                    <p className="text-xs text-[#5E5475] truncate">{user.email}</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleNav({ page: 'client' })}
                    className="w-full px-4 py-2.5 text-left text-sm text-[#120D1F] hover:bg-[#F5F3FF] flex items-center gap-2.5 cursor-pointer"
                  >
                    <UserIcon className="w-4 h-4 text-[#6D28D9]" />
                    <span>{t.clientSpace}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleNav({ page: 'salon_dashboard' })}
                    className="w-full px-4 py-2.5 text-left text-sm text-[#120D1F] hover:bg-[#F5F3FF] flex items-center gap-2.5 cursor-pointer"
                  >
                    <Store className="w-4 h-4 text-[#6D28D9]" />
                    <span>{hasSalon ? t.salonSpace : t.registerSalon}</span>
                  </button>
                  {isAdmin && (
                    <button
                      type="button"
                      onClick={() => handleNav({ page: 'admin' })}
                      className="w-full px-4 py-2.5 text-left text-sm font-semibold text-[#5B21B6] hover:bg-[#F5F3FF] flex items-center gap-2.5 cursor-pointer"
                    >
                      <Shield className="w-4 h-4 text-[#6D28D9]" />
                      <span>{t.superAdmin}</span>
                    </button>
                  )}
                  <div className="border-t border-[#E8E5F2] mt-1 pt-1">
                    <button
                      type="button"
                      onClick={() => {
                        setAccountOpen(false);
                        onSignOut();
                      }}
                      className="w-full px-4 py-2.5 text-left text-sm text-rose-600 hover:bg-rose-50 flex items-center gap-2.5 cursor-pointer"
                    >
                      <LogOut className="w-4 h-4" />
                      <span>{t.signOut}</span>
                    </button>
                  </div>
                </div>
              )}
            </div>
          ) : (
            <button
              type="button"
              onClick={onSignIn}
              className="rounded-xl bg-[#7C3AED] hover:bg-[#6D28D9] text-white px-5 py-2.5 text-sm font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              {t.signIn}
            </button>
          )}

          <button
            type="button"
            onClick={() => setMobileOpen((prev) => !prev)}
            className={`md:hidden p-2 rounded-xl transition-colors cursor-pointer ${
              isDark ? 'text-white hover:bg-white/10' : 'text-[#120D1F] hover:bg-[#F5F3FF]'
            }`}
            aria-label="Ouvrir le menu"
          >
            {mobileOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
          </button>
        </div>
      </div>

      {/* Mobile Menu Drawer */}
      {mobileOpen && (
        <div
          className={`md:hidden border-t px-4 py-4 space-y-2 ${
            isDark ? 'bg-[#0B0714] border-white/10' : 'bg-white border-[#E8E5F2]'
          }`}
        >
          {navItems.map((item) => (
            <button
              key={item.label}
              type="button"
              onClick={() => handleNav(item.target)}
              className={`block w-full text-left px-3 py-2.5 rounded-xl text-sm font-medium cursor-pointer ${
                item.active
                  ? 'bg-[#7C3AED] text-white'
                  : isDark
                    ? 'text-white/80 hover:bg-white/10'
                    : 'text-[#120D1F] hover:bg-[#F5F3FF]'
              }`}
            >
              {item.label}
            </button>
          ))}
          <div className="pt-2 flex flex-wrap items-center gap-2">
            {onOpenDownload && (
              <DownloadAppButton
                tone={isDark ? 'dark' : 'light'}
                onClick={() => {
                  setMobileOpen(false);
                  onOpenDownload();
                }}
              />
            )}
            <PWAInstallButton tone={isDark ? 'dark' : 'light'} />
          </div>
        </div>
      )}
    </header>
  );
};

interface PublicFooterProps {
  onNavigate: (view: AppView) => void;
}

export const PublicFooter: React.FC<PublicFooterProps> = ({ onNavigate }) => {
  const { lang, setLang, t } = useI18n();
  return (
    <footer className="bg-[#0B0714] text-white border-t border-white/10">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-12">
        <div className="grid grid-cols-1 md:grid-cols-12 gap-8 pb-8 border-b border-white/10">
          <div className="md:col-span-5">
            <BooklyLogo variant="light" size="md" />
            <p className="text-sm text-white/65 mt-3 max-w-sm leading-relaxed">
              {t.footerTagline}
            </p>
            <div className="mt-4 flex flex-wrap items-center gap-3">
              <PWAInstallButton compact tone="dark" />
              <div className="inline-flex items-center gap-1 rounded-xl bg-white/10 p-1">
                {(['fr', 'en', 'es'] as Lang[]).map((code) => (
                  <button
                    key={code}
                    type="button"
                    onClick={() => setLang(code)}
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold cursor-pointer ${
                      lang === code ? 'bg-[#7C3AED] text-white' : 'text-white/70 hover:text-white'
                    }`}
                  >
                    {code.toUpperCase()}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="md:col-span-3 space-y-2.5">
            <p className="text-sm font-semibold text-white">{t.footerNavTitle}</p>
            <ul className="space-y-2 text-sm text-white/65">
              <li>
                <button type="button" onClick={() => onNavigate({ page: 'home' })} className="hover:text-white transition-colors cursor-pointer">
                  {t.navHome}
                </button>
              </li>
              <li>
                <button type="button" onClick={() => onNavigate({ page: 'discover' })} className="hover:text-white transition-colors cursor-pointer">
                  {t.ctaDiscover}
                </button>
              </li>
              <li>
                <button type="button" onClick={() => onNavigate({ page: 'about' })} className="hover:text-white transition-colors cursor-pointer">
                  {t.navAbout}
                </button>
              </li>
              <li>
                <button type="button" onClick={() => onNavigate({ page: 'contact' })} className="hover:text-white transition-colors cursor-pointer">
                  {t.navContact}
                </button>
              </li>
            </ul>
          </div>

          <div className="md:col-span-4 space-y-2.5">
            <p className="text-sm font-semibold text-white">{t.footerSpacesTitle}</p>
            <ul className="space-y-2 text-sm text-white/65">
              <li>
                <button type="button" onClick={() => onNavigate({ page: 'client' })} className="hover:text-white transition-colors cursor-pointer">
                  {t.clientSpace}
                </button>
              </li>
              <li>
                <button type="button" onClick={() => onNavigate({ page: 'salon_dashboard' })} className="hover:text-white transition-colors cursor-pointer">
                  {t.salonSpace}
                </button>
              </li>
              <li>
                <button type="button" onClick={() => onNavigate({ page: 'admin' })} className="hover:text-white transition-colors cursor-pointer">
                  {t.superAdmin}
                </button>
              </li>
            </ul>
          </div>
        </div>

        <div className="pt-6 flex flex-col sm:flex-row items-center justify-between gap-3 text-xs text-white/55">
          <p>© {new Date().getFullYear()} Bookly. Tous droits réservés.</p>
          <p className="font-medium text-white/85">
            {t.footerMadeBy} <span className="text-[#A78BFA] font-semibold">Franck DTN</span>
          </p>
        </div>
      </div>
    </footer>
  );
};
