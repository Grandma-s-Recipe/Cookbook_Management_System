// Scan a recipe: /recipe/new/scan (SRS §4.4 · UC-4 · REQ-4.1–4.13; decision 27).
// Logged-in users only (A1). The Library limit is checked before any scan (REQ-4.11).
// The scan itself never leaves the browser (REQ-4.9); see ScanRecipe.

import type { Metadata } from 'next'
import Link from 'next/link'
import { redirect } from 'next/navigation'
import { Suspense } from 'react'
import { getCurrentUser } from '@/lib/auth/session'
import { getLibraryUsage, libraryFullMessage, type LibraryUsage } from '@/lib/library'
import { createRecipeAction } from '../actions'
import { ScanRecipe } from './ScanRecipe'

export const metadata: Metadata = { title: 'Scan a recipe' }

export default function ScanRecipePage() {
  return (
    <section>
      <h1>Scan a recipe</h1>
      <Suspense fallback={<p className="loading" role="status">Loading…</p>}>
        <ScanContent />
      </Suspense>
    </section>
  )
}

async function ScanContent() {
  const user = await getCurrentUser()
  if (!user) redirect(`/login?next=${encodeURIComponent('/recipe/new/scan')}`)

  let usage: LibraryUsage | null = null
  try {
    usage = await getLibraryUsage(user.userId)
  } catch (err) {
    console.error('Checking the Library failed:', err) // the save checks the limit again anyway
  }

  if (usage?.full) {
    // REQ-4.11, A6: don't start a scan.
    return (
      <div className="notice" role="status">
        <p>{libraryFullMessage(usage.cap)}</p>
        <p>
          <Link href="/library">Delete some recipes in your Library</Link> to make room before scanning one.
        </p>
      </div>
    )
  }

  return (
    <>
      <p className="hint">
        Scan or photograph a printed recipe. The text is read in your browser, and the scan is never uploaded or saved.
        You check everything before it’s saved as a private recipe.
        {usage?.nearlyFull && ` You’re using ${usage.used} of your ${usage.cap} recipes.`}
      </p>
      <ScanRecipe action={createRecipeAction} draftKey={`forkful:draft:scan:${user.userId}`} />
    </>
  )
}
