// A recipe's thumbnail in a list (REQ-1.9, REQ-10.7, NFR-3): the small version
// only (at most 20 KB), loaded lazily, or a placeholder when there's no photo.
// Decorative: the recipe's title is right next to it.

export const PLACEHOLDER_PHOTO = '/recipe-placeholder.svg'

export function RecipeThumb({ url, size = 72 }: { url: string | null; size?: number }) {
  return (
    // eslint-disable-next-line @next/next/no-img-element -- already small WebP in Vercel Blob; no resizing needed
    <img className="recipe-thumb" src={url ?? PLACEHOLDER_PHOTO} alt="" width={size} height={size} loading="lazy" decoding="async" />
  )
}
