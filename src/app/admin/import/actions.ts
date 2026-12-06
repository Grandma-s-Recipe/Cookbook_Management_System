'use server'
// Import by URL actions (UC-12 · REQ-12.1–12.8 · BR-3; decision 32). Admins only (REQ-9.6).

import { redirect } from 'next/navigation'
import { confirmImport, discardImport, startImport, type ConfirmResult, type StartResult } from '@/lib/import/service'
import { requireAdminAction } from '../guard'

export type ImportFormState = {
  url?: string
  error?: string
  existing?: { catalogId: string; title: string; status: string }
}

/** UC-12 steps 2–5: check and read the page, then show the preview. */
export async function startImportAction(_prev: ImportFormState, form: FormData): Promise<ImportFormState> {
  const admin = await requireAdminAction()
  const url = String(form.get('url') ?? '')
  let result: StartResult
  try {
    result = await startImport(admin.userId, url)
  } catch (err) {
    console.error('Starting an import failed:', err)
    return { url, error: 'Nothing was imported. The database didn’t respond. Please try again in a moment.' }
  }
  if (result.kind === 'invalid' || result.kind === 'refused') return { url, error: result.message }
  if (result.kind === 'existing') return { url, existing: result }
  redirect(`/admin/import/${result.importId}`) // outside the try: redirect() works by throwing
}

export type ConfirmFormState = { error?: string; existingId?: string }

/** UC-12 steps 6–7: add the previewed recipe to the catalog. */
export async function confirmImportAction(_prev: ConfirmFormState, form: FormData): Promise<ConfirmFormState> {
  await requireAdminAction()
  const importId = String(form.get('importId') ?? '')
  if (form.get('termsOk') !== 'on') {
    return { error: 'Nothing was added yet. Tick the box to confirm you checked the site’s terms allow it (BR-3), then add it.' }
  }
  let result: ConfirmResult
  try {
    result = await confirmImport(importId)
  } catch (err) {
    console.error('Adding an imported recipe failed:', err)
    return { error: 'Nothing was added. The catalog database didn’t respond, or DATABASE_URL_CATALOG_WRITE isn’t set. Please try again in a moment.' }
  }
  if (result.ok) redirect(`/admin/import/${importId}?added=1`)
  if (result.reason === 'existing') return { error: 'This page is already in the catalog, so it wasn’t added again.', existingId: result.catalogId }
  return { error: 'This preview was already added or discarded. Reload the page to see what happened to it.' }
}

/** UC-12 A4: discard the preview. */
export async function discardImportAction(form: FormData): Promise<void> {
  await requireAdminAction()
  try {
    await discardImport(String(form.get('importId') ?? ''))
  } catch (err) {
    console.error('Discarding an import failed:', err)
    redirect('/admin/import?error=db')
  }
  redirect('/admin/import?done=discarded')
}
