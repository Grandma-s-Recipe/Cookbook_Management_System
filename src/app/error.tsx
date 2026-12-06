'use client'
// Shown when a page fails in a way it doesn't handle itself (NFR-24: the problem, its likely
// cause, and what to do). The header and footer stay, so the rest of the site is still reachable.

import Link from 'next/link'
import { useEffect, useRef } from 'react'

export default function PageError({ error }: { error: Error & { digest?: string } }) {
  const headingRef = useRef<HTMLHeadingElement>(null)

  useEffect(() => {
    console.error(error)
    headingRef.current?.focus() // so keyboard and screen-reader users land on the message
  }, [error])

  return (
    <section className="narrow">
      <h1 ref={headingRef} tabIndex={-1}>This page couldn’t be loaded</h1>
      <div className="notice notice-error" role="alert">
        <p>Something went wrong on our side, most often because the database didn’t respond in time. Nothing you entered was lost or changed by this.</p>
        <p>Try again in a moment. If it keeps happening, come back later.</p>
      </div>
      <p className="actions">
        <button type="button" onClick={() => window.location.reload()}>
          Try again
        </button>
        <Link href="/">Go to the home page</Link>
      </p>
      {error.digest && <p className="hint">Error code for the Forkful team: {error.digest}</p>}
    </section>
  )
}
