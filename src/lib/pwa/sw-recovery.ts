/**
 * Emergency Service Worker kill-switch & cache purge helper.
 * Unregisters all openCalory service worker registrations and deletes
 * Cache Storage entries without touching user IndexedDB nutrition records.
 */
export async function unregisterAndPurgeServiceWorker(): Promise<{
  unregistered: number;
  deletedCaches: number;
}> {
  let unregistered = 0;
  let deletedCaches = 0;

  if (typeof navigator !== 'undefined' && navigator.serviceWorker?.getRegistrations) {
    try {
      const regs = await navigator.serviceWorker.getRegistrations();
      const results = await Promise.all(regs.map((reg) => reg.unregister().catch(() => false)));
      unregistered = results.filter(Boolean).length;
    } catch {
      // ignore SW unregister errors
    }
  }

  if (typeof caches !== 'undefined' && typeof caches.keys === 'function') {
    try {
      const keys = await caches.keys();
      const deleted = await Promise.all(
        keys
          .filter((k) => k.startsWith('opencalory-'))
          .map((k) => caches.delete(k).catch(() => false))
      );
      deletedCaches = deleted.filter(Boolean).length;
    } catch {
      // ignore Cache Storage errors
    }
  }

  return { unregistered, deletedCaches };
}
