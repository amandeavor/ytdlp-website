import type { BrandName } from '../lib/brands';

export type SiteCategory = 'video' | 'social' | 'audio' | 'other';

export interface Site {
  name: string;
  description: string;
  category: SiteCategory;
  url: string;
  icon: BrandName;
}

export interface SiteCategoryFilter {
  id: 'all' | SiteCategory;
  label: string;
}

export const siteCategories: SiteCategoryFilter[] = [
  { id: 'all', label: 'All' },
  { id: 'video', label: 'Video' },
  { id: 'social', label: 'Social' },
  { id: 'audio', label: 'Audio' },
  { id: 'other', label: 'Other' },
];

export const sites: Site[] = [
  {
    name: 'YouTube',
    description: 'Videos, playlists and more.',
    category: 'video',
    url: 'https://www.youtube.com',
    icon: 'youtube',
  },
  {
    name: 'TikTok',
    description: 'Short videos and more.',
    category: 'social',
    url: 'https://www.tiktok.com',
    icon: 'tiktok',
  },
  {
    name: 'Vimeo',
    description: 'Videos in high quality.',
    category: 'video',
    url: 'https://vimeo.com',
    icon: 'vimeo',
  },
  {
    name: 'Facebook',
    description: 'Videos and more.',
    category: 'social',
    url: 'https://www.facebook.com',
    icon: 'facebook',
  },
  {
    name: 'Instagram',
    description: 'Photos, reels and more.',
    category: 'social',
    url: 'https://www.instagram.com',
    icon: 'instagram',
  },
  {
    name: 'X (Twitter)',
    description: 'Videos and more.',
    category: 'social',
    url: 'https://x.com',
    icon: 'x',
  },
  {
    name: 'SoundCloud',
    description: 'Audio and more.',
    category: 'audio',
    url: 'https://soundcloud.com',
    icon: 'soundcloud',
  },
  {
    name: 'Reddit',
    description: 'Videos and more.',
    category: 'social',
    url: 'https://www.reddit.com',
    icon: 'reddit',
  },
  {
    name: 'Bilibili',
    description: 'Videos and more.',
    category: 'video',
    url: 'https://www.bilibili.com',
    icon: 'bilibili',
  },
  {
    name: 'And More',
    description: 'Discover more supported sites.',
    category: 'other',
    url: 'https://github.com/yt-dlp/yt-dlp/blob/master/supportedsites.md',
    icon: 'more',
  },
];
