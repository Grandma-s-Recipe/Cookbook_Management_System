'use client'
// Last resort, when even the site's header or layout fails. It replaces the whole page,
// so it brings its own <html> and <body> (NFR-24: problem, likely cause, what to do).

import './forkful.css'

export default function GlobalError({ error }: { error: Error & { digest?: string } }) {
  return (
    <html lang="en">
      <body>
        <main className="page narrow">
          <h1>Forkful couldn’t be loaded</h1>
          <div className="notice notice-error" role="alert">
            <p>Something went wrong on our side, most often because the database didn’t respond in time.</p>
            <p>Try again in a moment. If it keeps happening, come back later.</p>
          </div>
          <p className="actions">
            <button type="button" onClick={() => window.location.reload()}>
              Try again
            </button>
            {/* A full page load on purpose: the app around this page isn't working. */}
            {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
            <a href="/">Go to the home page</a>
          </p>
          {error.digest && <p className="hint">Error code for the Forkful team: {error.digest}</p>}
        </main>
      </body>
    </html>
  )
}
