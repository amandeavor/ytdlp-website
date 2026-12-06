import type { ImageMetadata } from 'astro';

const modules = import.meta.glob<{ default: ImageMetadata }>('../assets/*.{jpg,jpeg,png,webp}', {
  eager: true,
});

/**
 * Resolve an asset file name (e.g. "hero-statue.jpg") to its imported metadata.
 * Returns null when the asset is missing so the UI can render a placeholder
 * instead of failing the build.
 */
export function getImage(name: string): ImageMetadata | null {
  const entry = Object.entries(modules).find(([path]) => path.endsWith(`/${name}`));
  return entry ? entry[1].default : null;
}
