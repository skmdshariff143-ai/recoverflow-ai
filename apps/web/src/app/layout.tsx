import type { Metadata, Viewport } from 'next';
import { AUTHOR_NAME, SITE_DESCRIPTION, SITE_URL as siteUrl } from '@/lib/site';
import './globals.css';

export const viewport: Viewport = {
  themeColor: '#080b10',
  width: 'device-width',
  initialScale: 1,
  maximumScale: 5,
};

export const metadata: Metadata = {
  metadataBase: new URL(siteUrl),
  title: {
    default: 'RecoverFlow AI: failed payment recovery demo',
    template: '%s · RecoverFlow AI',
  },
  description: SITE_DESCRIPTION,
  authors: [{ name: AUTHOR_NAME }],
  openGraph: {
    title: 'RecoverFlow AI: failed payment recovery demo',
    description: SITE_DESCRIPTION,
    siteName: 'RecoverFlow AI',
    locale: 'en_US',
    type: 'website',
  },
  twitter: {
    card: 'summary_large_image',
    title: 'RecoverFlow AI: failed payment recovery demo',
    description: SITE_DESCRIPTION,
  },
  robots: {
    index: true,
    follow: true,
    googleBot: {
      index: true,
      follow: true,
      'max-video-preview': -1,
      'max-image-preview': 'large',
      'max-snippet': -1,
    },
  },
  manifest: '/manifest.webmanifest',
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className="dark">
      <body className="bg-[#080b10] text-slate-100 antialiased min-h-screen">
        {children}
      </body>
    </html>
  );
}
