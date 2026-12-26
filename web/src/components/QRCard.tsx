'use client';

import { useState } from 'react';
import Image from 'next/image';
import { resolveMediaUrl } from '@/lib/api';

type QRCardProps = {
  qrCodeUrl: string;
  label?: string;
  sublabel?: string;
  size?: number;
};

export default function QRCard({
  qrCodeUrl,
  label = 'Your QR Code',
  sublabel = 'Present this at the venue entrance to check in',
  size = 180,
}: QRCardProps) {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(qrCodeUrl);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      // Ignore clipboard errors (e.g., insecure context)
    }
  };

  return (
    <div className="w-full bg-white/70 backdrop-blur-xl rounded-3xl border border-white/40 shadow-xl p-5 sm:p-6 text-center">
      <p className="text-xs font-label font-semibold text-brand uppercase tracking-widest mb-4">{label}</p>
      <div className="flex justify-center">
        <button
          type="button"
          onClick={handleCopy}
          className="transition-transform motion-safe:hover:scale-[1.02] motion-safe:hover:rotate-1 motion-safe:active:scale-[0.98] bg-white rounded-2xl p-4 shadow-md border border-outline-variant/20 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-lp-background"
          aria-label="Copy QR code image URL to clipboard"
        >
          <Image
            src={resolveMediaUrl(qrCodeUrl)}
            alt="QR Code"
            width={size}
            height={size}
          />
        </button>
      </div>
      <p className="text-center text-xs text-on-surface-variant mt-4">
        {copied ? 'Copied to clipboard!' : sublabel}
      </p>
    </div>
  );
}
