import type { Metadata, Viewport } from 'next';
import OfflineSupport from './offline-support';
import { Geist } from 'next/font/google';
import '@fontsource/noto-naskh-arabic/400.css';
import './globals.css';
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

const geist = Geist({ variable: '--font-geist-sans', subsets: ['latin'] });

export const metadata: Metadata = {
  title: 'Hifz — Memorize with clarity',
  description: 'A privacy-first Quran memorization, revision, recitation, and study companion.',
  applicationName: 'Hifz',
  keywords: ['Quran', 'memorization', 'Hifz', 'revision', 'recitation', 'study'],
  manifest: '/manifest.webmanifest',
  openGraph: {
    title: 'Hifz — Memorize with clarity',
    description: 'A privacy-first Quran memorization, revision, recitation, and study companion.',
    type: 'website',
    images: [{ url: '/og.png', width: 1200, height: 630, alt: 'Hifz Quran memorization companion' }],
  },
  twitter: {
    card: 'summary_large_image',
    title: 'Hifz — Memorize with clarity',
    description: 'A privacy-first Quran memorization, revision, recitation, and study companion.',
    images: ['/og.png'],
  },
};

export const viewport: Viewport = {
  themeColor: '#121214',
  colorScheme: 'dark',
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="en"><body className={`${geist.variable} antialiased`}>{children}<OfflineSupport /></body></html>;
}
