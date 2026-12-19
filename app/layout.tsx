import type { Metadata } from 'next';
import './globals.css';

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
    <html lang="en">
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
        <link
          rel="stylesheet"
          href="https://fonts.googleapis.com/css2?family=DM+Sans:wght@400;500;600&family=JetBrains+Mono:wght@400;500;600&family=Plus+Jakarta+Sans:wght@500;600;700&display=swap"
        />
      </head>
      <body
        suppressHydrationWarning
        className="min-h-screen bg-[#F8FAFC] text-slate-900 font-sans antialiased selection:bg-blue-600/15 selection:text-blue-950"
      >
        {children}
      </body>
    </html>
  );
}
