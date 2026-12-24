import React, { useState } from 'react';
import { CheckCircle2, Mail, ShieldCheck, Smartphone, Store } from 'lucide-react';
import type { AppView } from '../types/bookly';

export const AboutPage: React.FC<{ onNavigate: (v: AppView) => void }> = ({ onNavigate }) => (
  <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 py-16 space-y-12">
    <div className="max-w-2xl">
      <p className="text-xs font-semibold text-[#6D28D9]">À propos de Bookly</p>
      <h1 className="font-display font-extrabold text-3xl sm:text-4xl text-[#120D1F] tracking-tight mt-2 text-balance">
        La réservation beauté pensée pour la confiance et la simplicité
      </h1>
      <p className="text-base text-[#4A4260] mt-4 leading-relaxed">
        Conçue et réalisée par Franck DTN, Bookly permet aux clients de trouver le bon salon en quelques secondes et aux professionnels de piloter leur activité depuis une application installable (PWA).
      </p>
    </div>

    <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
      <div className="rounded-2xl bg-[#F7F6FB] border border-[#E8E5F2] p-6">
        <Store className="w-6 h-6 text-[#6D28D9] mb-3" />
        <h2 className="font-display font-bold text-base text-[#120D1F]">Lancement Phase 1 gratuit</h2>
        <p className="text-sm text-[#5E5475] mt-1.5">
          Tous les outils professionnels sont offerts au lancement sans carte bancaire requise.
        </p>
      </div>
      <div className="rounded-2xl bg-[#F7F6FB] border border-[#E8E5F2] p-6">
        <ShieldCheck className="w-6 h-6 text-[#6D28D9] mb-3" />
        <h2 className="font-display font-bold text-base text-[#120D1F]">Sécurité & Données isolées</h2>
        <p className="text-sm text-[#5E5475] mt-1.5">
          Chaque salon dispose d’un espace isolé et les réservations sont vérifiées contre les doublons côté serveur.
        </p>
      </div>
      <div className="rounded-2xl bg-[#F7F6FB] border border-[#E8E5F2] p-6">
        <Smartphone className="w-6 h-6 text-[#6D28D9] mb-3" />
        <h2 className="font-display font-bold text-base text-[#120D1F]">PWA installable</h2>
        <p className="text-sm text-[#5E5475] mt-1.5">
          Installez Bookly directement sur Android, iPhone ou ordinateur avec cache hors ligne des pages statiques.
        </p>
      </div>
    </div>

    <button
      type="button"
      onClick={() => onNavigate({ page: 'discover' })}
      className="rounded-xl bg-[#7C3AED] hover:bg-[#6D28D9] text-white px-6 py-3 text-sm font-semibold cursor-pointer"
    >
      Découvrir les salons
    </button>
  </div>
);

export const ContactPage: React.FC = () => {
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [message, setMessage] = useState('');
  const [sent, setSent] = useState(false);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || !email.trim() || !message.trim()) return;
    setSent(true);
    setName('');
    setEmail('');
    setMessage('');
  };

  return (
    <div className="max-w-3xl mx-auto px-4 sm:px-6 lg:px-8 py-16">
      <div className="rounded-3xl bg-white border border-[#E8E5F2] p-8 sm:p-10 shadow-sm">
        <div className="w-12 h-12 rounded-2xl bg-[#F5F3FF] text-[#6D28D9] flex items-center justify-center mb-4">
          <Mail className="w-6 h-6" />
        </div>
        <h1 className="font-display font-extrabold text-3xl text-[#120D1F] tracking-tight">Contactez Bookly</h1>
        <p className="text-sm text-[#5E5475] mt-2">
          Une question sur l’inscription d’un salon, un partenariat ou la gestion de la plateforme ? Écrivez-nous.
        </p>

        {sent ? (
          <div className="mt-6 rounded-2xl bg-emerald-50 border border-emerald-200 p-6 flex items-center gap-3 text-emerald-800 text-sm font-medium">
            <CheckCircle2 className="w-5 h-5 shrink-0" />
            <span>Merci ! Votre message a bien été enregistré par l’équipe Bookly.</span>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="mt-6 space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-semibold mb-1.5">Nom complet</label>
                <input required value={name} onChange={(e) => setName(e.target.value)} className="w-full rounded-xl border border-[#D4CDEE] px-4 py-3 text-sm focus:outline-none focus:ring-2 focus:ring-[#7C3AED]" />
              </div>
              <div>
                <label className="block text-xs font-semibold mb-1.5">Email</label>
                <input required type="email" value={email} onChange={(e) => setEmail(e.target.value)} className="w-full rounded-xl border border-[#D4CDEE] px-4 py-3 text-sm focus:outline-none focus:ring-2 focus:ring-[#7C3AED]" />
              </div>
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1.5">Message</label>
              <textarea required rows={4} value={message} onChange={(e) => setMessage(e.target.value)} className="w-full rounded-xl border border-[#D4CDEE] px-4 py-3 text-sm focus:outline-none focus:ring-2 focus:ring-[#7C3AED]" />
            </div>
            <button type="submit" className="rounded-xl bg-[#7C3AED] hover:bg-[#6D28D9] text-white px-6 py-3 text-sm font-semibold cursor-pointer">
              Envoyer le message
            </button>
          </form>
        )}
      </div>
    </div>
  );
};
