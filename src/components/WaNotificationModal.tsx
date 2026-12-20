import React, { useState } from 'react';
import {
  CheckCircle2,
  Copy,
  ExternalLink,
  MessageCircle,
  AlertTriangle,
  X,
  Check,
} from 'lucide-react';
import type { WaNotificationResponse } from '../lib/apiClient';

interface WaNotificationModalProps {
  open: boolean;
  onClose: () => void;
  title?: string;
  recipientLabel: string;
  senderLabel: string;
  result: WaNotificationResponse | null;
}

export function WaNotificationModal({
  open,
  onClose,
  title = 'Notifikasi WhatsApp Pengajuan Surat',
  recipientLabel,
  senderLabel,
  result,
}: WaNotificationModalProps) {
  const [copiedTarget, setCopiedTarget] = useState<'recipient' | 'sender' | null>(null);

  if (!open || !result) return null;

  const handleCopy = async (text: string, target: 'recipient' | 'sender') => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedTarget(target);
      window.setTimeout(() => setCopiedTarget(null), 1800);
    } catch {
      // Ignore clipboard restriction
    }
  };

  const cards = [
    {
      key: 'recipient' as const,
      heading: 'Notifikasi untuk Penerima',
      label: recipientLabel,
      phone: result.recipientPhone,
      status: result.recipientResult,
      message: result.recipientMessage,
      waUrl: result.recipientWaUrl,
      buttonLabel: 'Kirim WA ke Penerima',
    },
    {
      key: 'sender' as const,
      heading: 'Bukti Notifikasi untuk Pengirim',
      label: senderLabel,
      phone: result.senderPhone,
      status: result.senderResult,
      message: result.senderMessage,
      waUrl: result.senderWaUrl,
      buttonLabel: 'Kirim Bukti WA ke Pengirim',
    },
  ];

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 overflow-y-auto">
      <div className="w-full max-w-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden my-auto max-h-[90vh] flex flex-col">
        {/* Header */}
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-lg bg-emerald-50 dark:bg-emerald-950/70 text-emerald-700 dark:text-emerald-400 flex items-center justify-center shrink-0">
              <MessageCircle className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h3 className="text-base font-bold text-slate-900 dark:text-slate-100 truncate">
                {title}
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Pengajuan surat telah tersimpan di sistem dan siap dikirimkan notifikasinya.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 rounded-lg cursor-pointer"
            aria-label="Tutup dialog"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-4 text-xs">
          {/* Gateway status banner */}
          {result.configured ? (
            <div className="p-3 rounded-lg border border-emerald-200 dark:border-emerald-800 bg-emerald-50/60 dark:bg-emerald-950/40 text-emerald-900 dark:text-emerald-200 flex items-start gap-2">
              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-emerald-700 dark:text-emerald-400" />
              <p className="leading-relaxed">
                <strong>Gateway WhatsApp Otomatis Aktif.</strong> Status pengiriman ke penerima dan
                pengirim tertera pada masing-masing kartu di bawah.
              </p>
            </div>
          ) : (
            <div className="p-3 rounded-lg border border-amber-200 dark:border-amber-900 bg-amber-50/70 dark:bg-amber-950/30 text-amber-900 dark:text-amber-200 flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-600 dark:text-amber-400" />
              <p className="leading-relaxed">
                <strong>Mode Link Langsung WhatsApp (wa.me).</strong> Gateway pengiriman otomatis
                server belum diaktifkan. Klik tombol di bawah untuk langsung membuka pesan
                notifikasi siap kirim ke WhatsApp penerima dan pengirim, atau salin teks pesannya.
              </p>
            </div>
          )}

          <div className="grid md:grid-cols-2 gap-4">
            {cards.map((card) => (
              <div
                key={card.key}
                className="border border-slate-200 dark:border-slate-800 rounded-xl p-4 flex flex-col justify-between gap-3 bg-slate-50/50 dark:bg-slate-950/40"
              >
                <div className="space-y-2">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <p className="font-semibold text-sm text-slate-900 dark:text-slate-100">
                        {card.heading}
                      </p>
                      <p className="text-slate-500 dark:text-slate-400">{card.label}</p>
                    </div>
                  </div>

                  <p className="font-mono text-[11px] text-slate-600 dark:text-slate-300">
                    No. WA:{' '}
                    {card.phone ? (
                      <span className="font-semibold">{card.phone}</span>
                    ) : (
                      <span className="text-amber-600 dark:text-amber-400 italic font-sans">
                        Belum diisi (tetap bisa pilih kontak di WA)
                      </span>
                    )}
                  </p>

                  {result.configured && (
                    <p
                      className={`text-[11px] font-medium ${
                        card.status.ok
                          ? 'text-emerald-700 dark:text-emerald-400'
                          : 'text-red-600 dark:text-red-400'
                      }`}
                    >
                      {card.status.ok
                        ? 'Terkirim otomatis melalui gateway.'
                        : `Gagal kirim otomatis: ${card.status.error || 'Periksa nomor WA / gateway.'}`}
                    </p>
                  )}

                  <pre className="whitespace-pre-wrap break-words font-sans text-[11px] leading-relaxed p-2.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 max-h-44 overflow-y-auto text-slate-700 dark:text-slate-200">
                    {card.message}
                  </pre>
                </div>

                <div className="flex flex-wrap gap-2">
                  <a
                    href={card.waUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg transition-colors whitespace-nowrap"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                    {card.buttonLabel}
                  </a>
                  <button
                    type="button"
                    onClick={() => handleCopy(card.message, card.key)}
                    className="inline-flex items-center gap-1 px-3 py-2 font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-700 rounded-lg cursor-pointer"
                    title="Salin teks pesan"
                  >
                    {copiedTarget === card.key ? (
                      <>
                        <Check className="w-3.5 h-3.5 text-emerald-600" />
                        Disalin
                      </>
                    ) : (
                      <>
                        <Copy className="w-3.5 h-3.5" />
                        Salin
                      </>
                    )}
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Footer */}
        <div className="px-5 py-3.5 border-t border-slate-200 dark:border-slate-800 flex justify-end shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-lg cursor-pointer"
          >
            Selesai
          </button>
        </div>
      </div>
    </div>
  );
}
