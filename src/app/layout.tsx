import type { Metadata } from 'next'
import { Cormorant_Garamond } from 'next/font/google'
import Link from 'next/link'
import { Suspense } from 'react'
import { PaletteSwitcher } from '@/components/PaletteSwitcher'
import { UserMenu } from '@/components/UserMenu'
import { paletteScript } from '@/lib/palette'
import './forkful.css'

export const metadata: Metadata = {
  title: { default: 'Forkful', template: '%s · Forkful' },
  description: 'Save, edit, and scan recipes in your own private cookbook.',
}

// Heading font, downloaded at build time and served from our own site (no Google request from visitors).
const headingFont = Cormorant_Garamond({
  subsets: ['latin'],
  weight: ['600', '700'],
  style: ['normal', 'italic'],
  display: 'swap',
  variable: '--font-heading',
})

// §3.1: Home, Search, Library, Profile, and Help on every page.
// §6.4: privacy policy and terms linked from every page.
// suppressHydrationWarning: the palette script sets data-palette on <html> before React loads.
export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={headingFont.variable} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: paletteScript() }} />
      </head>
      <body>
        <a href="#main" className="skip-link">Skip to content</a>
        <header className="site-header">
          <nav aria-label="Main" className="site-nav">
            <Link href="/" className="brand">
              <svg className="brand-mark" viewBox="0 0 18 30" aria-hidden="true" focusable="false">
                <defs>
                  <linearGradient id="ff-fork-silver" x1="0" y1="0" x2="1" y2="0">
                    <stop offset="0" className="s2" />
                    <stop offset="0.45" className="s1" />
                    <stop offset="1" className="s2" />
                  </linearGradient>
                </defs>
                <path
                  fill="url(#ff-fork-silver)"
                  stroke="currentColor"
                  strokeWidth="0.6"
                  d="M3 1h1.6v8h1.9V1h1.6v8h1.9V1h1.6v8h1.9V1H15v9.5c0 2.6-1.9 4.6-4.4 5.1l.6 12.4a2.2 2.2 0 0 1-4.4 0l.6-12.4C4.9 15.1 3 13.1 3 10.5Z"
                />
              </svg>
              Forkful
            </Link>
            <ul className="nav-links">
              <li><Link href="/">Home</Link></li>
              <li><Link href="/catalog">Search</Link></li>
              <li><Link href="/library">Library</Link></li>
              <li><Link href="/profile">Profile</Link></li>
              <li><Link href="/help">Help</Link></li>
            </ul>
            <Suspense fallback={<div className="user-menu" />}>
              <UserMenu />
            </Suspense>
          </nav>
        </header>
        <main id="main" className="page">{children}</main>
        <footer className="site-footer">
          <p className="footer-links">
            <Link href="/help#privacy">Privacy policy</Link>
            <span aria-hidden="true"> · </span>
            <Link href="/help#terms">Terms of use</Link>
          </p>
          <PaletteSwitcher />
        </footer>
      </body>
    </html>
  )
}
