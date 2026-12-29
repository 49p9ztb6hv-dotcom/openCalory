import type { MetadataRoute } from 'next';

const BASE_URL = (process.env.OPENCALORY_PUBLIC_URL?.trim() || 'https://opencalory.app').replace(/\/+$/, '');

export default function sitemap(): MetadataRoute.Sitemap {
  const routes = ['', '/log', '/recipes', '/trends', '/settings', '/privacy', '/terms'];
  return routes.map((route) => ({
    url: `${BASE_URL}${route || '/'}`,
    changeFrequency: route === '' ? 'weekly' : 'monthly',
    priority: route === '' ? 1 : 0.7,
  }));
}
