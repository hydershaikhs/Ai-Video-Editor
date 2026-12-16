import type { Metadata } from 'next';
import './globals.css';
import { StudioProvider } from '@/components/StudioContext';
import { StudioShell } from '@/components/StudioShell';

export const metadata: Metadata = {
  title: 'Hyder AI Studio — Autonomous Computer Agent & Video Platform',
  description:
    'Personal autonomous Windows 11 AI agent, creative direction studio, and local media processing control plane.',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className="dark">
      <body className="antialiased">
        <StudioProvider>
          <StudioShell>{children}</StudioShell>
        </StudioProvider>
      </body>
    </html>
  );
}
