import type { Metadata, Viewport } from 'next';
import './globals.css';
import InstallPrompt from '@/components/install-prompt';

function resolveAppUrl(): string {
  const candidate =
    process.env.APP_URL?.trim() ||
    (process.env.RAILWAY_PUBLIC_DOMAIN?.trim()
      ? `https://${process.env.RAILWAY_PUBLIC_DOMAIN.trim()}`
      : '') ||
    'http://localhost:3000';
  const normalized = /^https?:\/\//i.test(candidate) ? candidate : `https://${candidate}`;
  try {
    return new URL(normalized).origin;
  } catch {
    return 'http://localhost:3000';
  }
}

const appUrl = resolveAppUrl();
const siteTitle = 'Nexray — Node.js & Python Server Management Panel';
const siteDescription =
  'Panel manajemen server mandiri untuk mengelola aplikasi Node.js dan Python secara real-time di server maupun Railway.';

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  themeColor: [
    { media: '(prefers-color-scheme: dark)', color: '#09090B' },
    { media: '(prefers-color-scheme: light)', color: '#ffffff' },
  ],
};

export const metadata: Metadata = {
  metadataBase: new URL(appUrl),
  applicationName: 'Nexray',
  icons: { icon: 'https://files.catbox.moe/mel2kc.webp', apple: 'https://files.catbox.moe/mel2kc.webp' },
  title: {
    default: siteTitle,
    template: '%s | Nexray',
  },
  description: siteDescription,
  keywords: [
    'Nexray',
    'server panel',
    'Node.js manager',
    'Python server',
    'host dashboard',
    'process monitor',
    'file manager',
  ],
  authors: [{ name: 'Nexray' }],
  creator: 'Nexray',
  publisher: 'Nexray',
  category: 'Developer Tools',
  alternates: {
    canonical: '/',
  },
  robots: {
    index: true,
    follow: true,
    googleBot: {
      index: true,
      follow: true,
      'max-snippet': -1,
      'max-image-preview': 'large',
      'max-video-preview': -1,
    },
  },
  openGraph: {
    type: 'website',
    locale: 'id_ID',
    url: '/',
    siteName: 'Nexray',
    title: siteTitle,
    description: siteDescription,
  },
  twitter: {
    card: 'summary_large_image',
    title: siteTitle,
    description: siteDescription,
  },
};

const structuredData = {
  '@context': 'https://schema.org',
  '@type': 'SoftwareApplication',
  name: 'Nexray',
  url: appUrl,
  applicationCategory: 'DeveloperApplication',
  operatingSystem: 'Linux',
  inLanguage: 'id',
  description: siteDescription,
  offers: {
    '@type': 'Offer',
    price: '0',
    priceCurrency: 'USD',
  },
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="id" className="dark" suppressHydrationWarning>
      <body
        className="font-sans antialiased bg-white text-zinc-950 dark:bg-[#09090B] dark:text-zinc-100 selection:bg-zinc-900 selection:text-white dark:selection:bg-zinc-100 dark:selection:text-zinc-950"
        suppressHydrationWarning
      >
        <script type="application/ld+json">{JSON.stringify(structuredData)}</script>
        {children}
        <InstallPrompt />
      </body>
    </html>
  );
}
