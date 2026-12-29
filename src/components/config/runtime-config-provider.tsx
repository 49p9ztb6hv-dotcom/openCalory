"use client";

import React, { useEffect, useState } from "react";
import { setServerLocalOnlyFlag } from "@/lib/config/local-only";

export interface RuntimeServerConfig {
  serverLocalOnly: boolean;
  syncKeyConfigured: boolean;
  allowUnauthenticatedSelfhost: boolean;
  analyticsEnabled: boolean;
  authRequired: boolean;
  authenticated: boolean;
  unconfiguredLock: boolean;
}

const RUNTIME_CONFIG_STORAGE_KEY = "opencalory_runtime_config_v1";

let resolvedRuntimeConfig: RuntimeServerConfig | null = null;
let runtimeConfigPromise: Promise<RuntimeServerConfig | null> | null = null;

function isJsdomEnvironment(): boolean {
  return typeof navigator !== "undefined" && /jsdom/i.test(navigator.userAgent);
}

function readCachedRuntimeConfig(): RuntimeServerConfig | null {
  try {
    if (typeof window === "undefined" || !window.localStorage) return null;
    const raw = window.localStorage.getItem(RUNTIME_CONFIG_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<RuntimeServerConfig>;
    if (typeof parsed.serverLocalOnly === "boolean") {
      return {
        serverLocalOnly: parsed.serverLocalOnly,
        syncKeyConfigured: Boolean(parsed.syncKeyConfigured),
        allowUnauthenticatedSelfhost: Boolean(parsed.allowUnauthenticatedSelfhost),
        analyticsEnabled: Boolean(parsed.analyticsEnabled),
        authRequired: Boolean(parsed.authRequired),
        authenticated: Boolean(parsed.authenticated),
        unconfiguredLock: Boolean(parsed.unconfiguredLock),
      };
    }
    return null;
  } catch {
    return null;
  }
}

function writeCachedRuntimeConfig(cfg: RuntimeServerConfig): void {
  try {
    if (typeof window !== "undefined" && window.localStorage) {
      window.localStorage.setItem(RUNTIME_CONFIG_STORAGE_KEY, JSON.stringify(cfg));
    }
  } catch {
    // ignore storage errors
  }
}

export async function waitForRuntimeConfig(): Promise<RuntimeServerConfig | null> {
  if (resolvedRuntimeConfig) return resolvedRuntimeConfig;
  if (runtimeConfigPromise) return runtimeConfigPromise;
  return readCachedRuntimeConfig();
}

export interface RuntimeConfigProviderProps {
  serverLocalOnly?: boolean;
  forceFetch?: boolean;
  children: React.ReactNode;
}

/**
 * Hydrates runtime server environment flags (e.g., `LOCAL_ONLY=true` in prebuilt Docker containers)
 * from static defaults + `/api/config`, keeping all pages statically prerenderable.
 */
export function RuntimeConfigProvider({
  serverLocalOnly = false,
  forceFetch = false,
  children,
}: RuntimeConfigProviderProps) {
  useState(() => {
    const cached = !serverLocalOnly ? readCachedRuntimeConfig() : null;
    setServerLocalOnlyFlag(Boolean(serverLocalOnly || cached?.serverLocalOnly), {
      silent: true,
    });
    return null;
  });

  useEffect(() => {
    if (serverLocalOnly) {
      setServerLocalOnlyFlag(true);
      return;
    }

    if (!forceFetch && isJsdomEnvironment()) {
      setServerLocalOnlyFlag(false);
      return;
    }

    if (typeof navigator !== "undefined" && navigator.onLine === false) {
      const cached = readCachedRuntimeConfig();
      if (cached) setServerLocalOnlyFlag(cached.serverLocalOnly);
      return;
    }

    let cancelled = false;
    const controller = typeof AbortController !== "undefined" ? new AbortController() : null;
    const timer = controller ? setTimeout(() => controller.abort(), 3000) : null;

    runtimeConfigPromise = fetch("/api/config", {
      method: "GET",
      cache: "no-store",
      ...(controller ? { signal: controller.signal } : {}),
    })
      .then(async (res) => {
        if (!res.ok) return null;
        const data = (await res.json()) as RuntimeServerConfig;
        resolvedRuntimeConfig = data;
        writeCachedRuntimeConfig(data);
        if (!cancelled) {
          setServerLocalOnlyFlag(Boolean(data.serverLocalOnly));
        }
        return data;
      })
      .catch(() => readCachedRuntimeConfig())
      .finally(() => {
        if (timer !== null) clearTimeout(timer);
      });

    return () => {
      cancelled = true;
      if (timer !== null) clearTimeout(timer);
      controller?.abort();
    };
  }, [serverLocalOnly, forceFetch]);

  return <>{children}</>;
}
