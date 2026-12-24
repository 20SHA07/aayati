import type { Metadata, Viewport } from 'next';
import OfflineSupport from './offline-support';
import { Inter, Fraunces } from 'next/font/google';
import '@fontsource/noto-naskh-arabic/400.css';
import './globals.css';
import './theme.css';
import './shell.css';
import './home.css';
import './product.css';
import './advanced.css';
import './refinement.css';
import './home-refinement.css';
import './settings-refinement.css';
import './reader.css';
import './responsive.css';
import './responsive-settings.css';
import './voice-recitation.css';
import './reader-session.css';
import './home-sessions.css';
import './session-pages.css';
import './reader-practice.css';
import './reader-tajweed.css';
import './reader-tajweed-drill.css';
import './reader-glass.css';
import './glass.css';
import './ios-feel.css';
import './reader-phone.css';
import './calm.css';
import './liquid.css';

const inter = Inter({ variable: '--font-ui', subsets: ['latin'], display: 'swap' });
const fraunces = Fraunces({ variable: '--font-display', subsets: ['latin'], axes: ['opsz'], display: 'swap', adjustFontFallback: true });

export const metadata: Metadata = {
  title: 'Aayati — Recite, memorize & understand the Quran',
  description: 'A privacy-first Quran memorization, revision, recitation, and study companion.',
  applicationName: 'Aayati',
  appleWebApp: { capable: true, title: 'Aayati', statusBarStyle: 'default' },
  other: { 'apple-mobile-web-app-capable': 'yes' },
  keywords: ['Quran', 'memorization', 'Hifz', 'revision', 'recitation', 'study'],
  manifest: '/manifest.webmanifest',
  icons: { icon: [{ url: '/icon-192.png', type: 'image/png', sizes: '192x192' }, { url: '/favicon.ico' }], apple: '/apple-icon.png' },
  openGraph: {
    title: 'Aayati — Recite, memorize & understand the Quran',
    description: 'A privacy-first Quran memorization, revision, recitation, and study companion.',
    type: 'website',
    images: [{ url: '/og.png', width: 1200, height: 630, alt: 'Aayati, your companion on your Quran journey' }],
  },
  twitter: {
    card: 'summary_large_image',
    title: 'Aayati — Recite, memorize & understand the Quran',
    description: 'A privacy-first Quran memorization, revision, recitation, and study companion.',
    images: ['/og.png'],
  },
};

export const viewport: Viewport = {
  themeColor: '#F5F3EC',
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="en"><body className={`${inter.variable} ${fraunces.variable} antialiased`}>{children}<OfflineSupport /></body></html>;
}
