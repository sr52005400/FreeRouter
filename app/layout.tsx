import type { Metadata } from 'next';
import { Plus_Jakarta_Sans, DM_Sans, JetBrains_Mono } from 'next/font/google';
import './globals.css';

const plusJakarta = Plus_Jakarta_Sans({
  subsets: ['latin'],
  weight: ['500', '600', '700'],
  variable: '--font-display',
  display: 'swap',
});

const dmSans = DM_Sans({
  subsets: ['latin'],
  weight: ['400', '500', '600'],
  variable: '--font-sans',
  display: 'swap',
});

const jetbrainsMono = JetBrains_Mono({
  subsets: ['latin'],
  weight: ['400', '500', '600'],
  variable: '--font-mono',
  display: 'swap',
});

export const metadata: Metadata = {
  title: 'FreeRouter — OpenAI-Compatible Passthrough Proxy & Encrypted Key Vault',
  description:
    'Zero-key OpenAI-compatible passthrough proxy at /api/v1 with AES-256-GCM encrypted key vault, smart model ID recognition, interactive playground, and health-aware routing.',
  openGraph: {
    title: 'FreeRouter — OpenAI-Compatible Passthrough Proxy & Encrypted Key Vault',
    description:
      'Zero-key OpenAI-compatible passthrough proxy at /api/v1 with AES-256-GCM encrypted key vault, smart model ID recognition, and health-aware routing.',
    type: 'website',
  },
  twitter: {
    card: 'summary_large_image',
    title: 'FreeRouter — OpenAI-Compatible Passthrough Proxy & Encrypted Key Vault',
    description:
      'Zero-key OpenAI-compatible passthrough proxy at /api/v1 with AES-256-GCM encrypted key vault, smart model ID recognition, and health-aware routing.',
  },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html
      lang="en"
      className={`${plusJakarta.variable} ${dmSans.variable} ${jetbrainsMono.variable}`}
    >
      <body
        suppressHydrationWarning
        className="min-h-screen bg-[#F8FAFC] text-slate-900 font-sans antialiased selection:bg-blue-600/15 selection:text-blue-950"
      >
        {children}
      </body>
    </html>
  );
}
