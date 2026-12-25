import React, { useRef } from 'react';
import { QRCodeCanvas } from 'qrcode.react';
import {
  AlertCircle,
  Calendar,
  CheckCircle2,
  Clock,
  Download,
  MapPin,
  Navigation,
  Phone,
  Share2,
  User,
  X,
} from 'lucide-react';
import type { Booking } from '../types/bookly';
import { BOOKING_STATUS_META } from '../lib/booklyService';
import { BooklyLogo } from './BooklyLogo';

interface TicketModalProps {
  booking: Booking | null;
  onClose: () => void;
  onClientArrived?: (booking: Booking) => void;
  onClientLate?: (booking: Booking) => void;
}

export const TicketModal: React.FC<TicketModalProps> = ({
  booking,
  onClose,
  onClientArrived,
  onClientLate,
}) => {
  const qrContainerRef = useRef<HTMLDivElement>(null);

  if (!booking) return null;

  const qrPayload = JSON.stringify({
    platform: 'BOOKLY',
    ticket: booking.ticketCode,
    salon: booking.salonId,
    date: booking.date,
    time: booking.time,
  });

  const statusMeta = BOOKING_STATUS_META[booking.status] || BOOKING_STATUS_META.confirmed;
  const canCheckIn = ['confirmed', 'on_the_way'].includes(booking.status);

  const downloadQR = () => {
    const canvas = qrContainerRef.current?.querySelector('canvas');
    if (!canvas) return;
    const url = canvas.toDataURL('image/png');
    const a = document.createElement('a');
    a.href = url;
    a.download = `Bookly-Ticket-${booking.ticketCode}.png`;
    a.click();
  };

  const shareTicket = async () => {
    const text = `Ticket Bookly ${booking.ticketCode}\nSalon : ${booking.salonName}${booking.salonAddress ? ` (${booking.salonAddress})` : ''}\nService : ${booking.serviceName}\nCoiffeur : ${booking.staffName}\nDate : ${booking.date} à ${booking.time}\nPrix : ${booking.priceEur} €`;
    if (navigator.share) {
      try {
        await navigator.share({ title: `Ticket Bookly ${booking.ticketCode}`, text });
        return;
      } catch {
        // Fallback to clipboard
      }
    }
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      // ignore
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#0B0714]/75 backdrop-blur-sm p-4 overflow-y-auto">
      <div className="relative w-full max-w-md rounded-3xl bg-white shadow-2xl border border-[#E8E5F2] overflow-hidden my-6">
        {/* Top obsidian header strip */}
        <div className="bg-[#0B0714] px-6 py-4 flex items-center justify-between">
          <BooklyLogo variant="light" size="sm" />
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-xl text-white/70 hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
            aria-label="Fermer le ticket"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-6 max-h-[82vh] overflow-y-auto">
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-xs font-medium text-[#5E5475]">Numéro unique de réservation</p>
              <p className="font-mono font-bold text-lg text-[#120D1F] tracking-tight tabular-nums mt-0.5">
                {booking.ticketCode}
              </p>
            </div>
            <span className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-xs font-semibold ${statusMeta.badgeClass}`}>
              {['confirmed', 'arrived', 'completed'].includes(booking.status) ? (
                <CheckCircle2 className="w-3.5 h-3.5" />
              ) : (
                <AlertCircle className="w-3.5 h-3.5" />
              )}
              {statusMeta.label}
            </span>
          </div>

          {booking.delayMinutes && booking.delayMinutes > 0 ? (
            <div className="mt-4 rounded-2xl bg-amber-50 border border-amber-200 px-4 py-3 text-xs text-amber-900">
              <p className="font-bold">Retard signalé par le salon (+{booking.delayMinutes} min)</p>
              {booking.delayMessage && <p className="mt-0.5">{booking.delayMessage}</p>}
            </div>
          ) : null}

          {booking.estimatedWaitMin !== undefined && ['arrived', 'waiting'].includes(booking.status) ? (
            <div className="mt-3 rounded-2xl bg-[#F5F3FF] border border-[#DDD6FE] px-4 py-2.5 text-xs text-[#5B21B6]">
              Attente estimée actuellement : <strong className="font-mono">{booking.estimatedWaitMin} min</strong>
            </div>
          ) : null}

          {booking.proposedSlotDate && booking.proposedSlotTime ? (
            <div className="mt-3 rounded-2xl bg-sky-50 border border-sky-200 px-4 py-3 text-xs text-sky-900">
              <p className="font-bold">Nouveau créneau proposé par le salon</p>
              <p className="font-mono mt-0.5">{booking.proposedSlotDate} à {booking.proposedSlotTime}</p>
            </div>
          ) : null}

          {/* QR Code Frame */}
          <div
            ref={qrContainerRef}
            className="my-5 flex flex-col items-center justify-center rounded-2xl bg-[#F7F6FB] border border-dashed border-[#D6CEE8] py-4"
          >
            <QRCodeCanvas
              value={qrPayload}
              size={156}
              level="H"
              includeMargin
              fgColor="#120D1F"
              bgColor="#FFFFFF"
            />
            <p className="text-[11px] font-medium text-[#5E5475] mt-2">
              Présentez ce QR code au salon pour vérification
            </p>
          </div>

          {/* Booking Details */}
          <div className="space-y-2.5 text-sm border-t border-[#E8E5F2] pt-4">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[#5E5475]">Salon</span>
              <span className="font-semibold text-[#120D1F] text-right">{booking.salonName}</span>
            </div>
            {booking.salonAddress && (
              <div className="flex items-start justify-between gap-2 text-xs">
                <span className="text-[#5E5475] inline-flex items-center gap-1 shrink-0">
                  <MapPin className="w-3.5 h-3.5" /> Adresse
                </span>
                <span className="text-[#120D1F] text-right">{booking.salonAddress}</span>
              </div>
            )}
            {booking.salonPhone && (
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="text-[#5E5475] inline-flex items-center gap-1">
                  <Phone className="w-3.5 h-3.5" /> Contact
                </span>
                <span className="font-mono text-[#120D1F] tabular-nums">{booking.salonPhone}</span>
              </div>
            )}
            <div className="flex items-center justify-between gap-2">
              <span className="text-[#5E5475]">Service</span>
              <span className="font-medium text-[#120D1F] text-right">{booking.serviceName}</span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-[#5E5475] inline-flex items-center gap-1.5">
                <User className="w-3.5 h-3.5" /> Coiffeur
              </span>
              <span className="font-medium text-[#120D1F]">{booking.staffName}</span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-[#5E5475]">Client</span>
              <span className="font-medium text-[#120D1F]">{booking.clientName}</span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-[#5E5475] inline-flex items-center gap-1.5">
                <Calendar className="w-3.5 h-3.5" /> Date
              </span>
              <span className="font-mono font-medium text-[#120D1F] tabular-nums">{booking.date}</span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-[#5E5475] inline-flex items-center gap-1.5">
                <Clock className="w-3.5 h-3.5" /> Heure
              </span>
              <span className="font-mono font-medium text-[#120D1F] tabular-nums">{booking.time}</span>
            </div>
            <div className="flex items-center justify-between gap-2 pt-2 border-t border-[#E8E5F2]">
              <span className="font-semibold text-[#120D1F]">Tarif</span>
              <span className="font-mono font-bold text-lg text-[#6D28D9] tabular-nums">
                {booking.priceEur.toFixed(2)} €
              </span>
            </div>
          </div>

          {canCheckIn && (onClientArrived || onClientLate) && (
            <div className="mt-4 grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {onClientArrived && (
                <button
                  type="button"
                  onClick={() => onClientArrived(booking)}
                  className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold py-2.5 px-3 transition-colors cursor-pointer"
                >
                  <Navigation className="w-3.5 h-3.5" />
                  <span>Je suis arrivé</span>
                </button>
              )}
              {onClientLate && (
                <button
                  type="button"
                  onClick={() => onClientLate(booking)}
                  className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-amber-50 hover:bg-amber-100 border border-amber-200 text-amber-800 text-xs font-semibold py-2.5 px-3 transition-colors cursor-pointer"
                >
                  <Clock className="w-3.5 h-3.5" />
                  <span>Je suis en retard</span>
                </button>
              )}
            </div>
          )}

          <div className="mt-4 grid grid-cols-2 gap-3">
            <button
              type="button"
              onClick={downloadQR}
              className="inline-flex items-center justify-center gap-2 rounded-xl bg-[#6D28D9] hover:bg-[#5B21B6] text-white text-sm font-semibold py-2.5 px-4 transition-colors cursor-pointer"
            >
              <Download className="w-4 h-4" />
              <span>Télécharger</span>
            </button>
            <button
              type="button"
              onClick={shareTicket}
              className="inline-flex items-center justify-center gap-2 rounded-xl border border-[#D4CDEE] bg-white hover:bg-[#F5F3FF] text-[#120D1F] text-sm font-semibold py-2.5 px-4 transition-colors cursor-pointer"
            >
              <Share2 className="w-4 h-4" />
              <span>Partager</span>
            </button>
          </div>
          <p className="text-[11px] text-center text-[#6B6182] mt-3">
            Rappel automatique activé avant votre rendez-vous. Aucune attente nulle n’est promise : le salon actualise tout retard ici.
          </p>
        </div>
      </div>
    </div>
  );
};
