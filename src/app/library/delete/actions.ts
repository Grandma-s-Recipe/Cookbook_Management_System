'use server'
// Delete recipes after the user confirms (REQ-5.2, 5.4, 5.5), with their own photos (REQ-3.8).

import { redirect } from 'next/navigation'
import { getCurrentUser } from '@/lib/auth/session'
import { deleteRecipesAndListPhotos } from '@/lib/library'
import { deletePhotos } from '@/lib/photos/store'

export async function deleteRecipesAction(form: FormData): Promise<void> {
  const user = await getCurrentUser()
  if (!user) redirect(`/login?next=${encodeURIComponent('/library')}`)

  const ids = form.getAll('id').filter((v): v is string => typeof v === 'string')
  let count: number
  try {
    const deleted = await deleteRecipesAndListPhotos(user.userId, ids) // only the user's own; any other id is ignored
    count = deleted.count
    await deletePhotos(deleted.photoUrls) // never throws; catalog photos on copies are never listed
  } catch (err) {
    console.error('Deleting recipes failed:', err)
    redirect('/library?deleteFailed=1')
  }
  redirect(`/library?deleted=${count}`)
}
