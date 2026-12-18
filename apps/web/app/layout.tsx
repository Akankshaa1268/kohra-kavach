import type { Metadata, Viewport } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: 'Kohra Kavach – fog crash shield',
  description: 'When one vehicle brakes hard in fog, every vehicle behind it is warned in under a second. Covers India’s major expressways. Built on AWS.'
};
export const viewport: Viewport = { width: 'device-width', initialScale: 1, themeColor: '#F2EDE6' };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link href="https://fonts.googleapis.com/css2?family=Inter+Tight:wght@400;500;600;700&family=Noto+Sans+Devanagari:wght@500;600&display=swap" rel="stylesheet" />
      </head>
      <body>{children}</body>
    </html>
  );
}
