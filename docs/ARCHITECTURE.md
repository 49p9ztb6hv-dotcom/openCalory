# openCalory Architecture

openCalory is a **single-owner, offline-first, self-hostable nutrition PWA** built with Next.js 16 (App Router), React 19, TypeScript 5, Dexie.js (IndexedDB), SQLite-WASM + Rust-WASM (OPFS), and optional libSQL / Turso server synchronization.

## High-Level System Architecture

```mermaid
flowchart TB
    subgraph Browser["Browser / Installed PWA (Local-First Primary)"]
        UI["Static Next.js App Shell\n(/, /log, /recipes, /trends, /settings, /privacy, /terms, /offline)"]
        SW["Service Worker v8 (public/sw.js)\nShell SWR, Static Cache-First, /offline Fallback"]
        IDB["Dexie.js v4 (IndexedDB)\nfoodLogs, foodsCache, customRecipes, userGoals,\nweightLogs, pinnedFoods, tombstones, trainingDays"]
        OPFS["OPFS Web Worker\nSQLite-WASM + Rust-WASM FTS5 Ranker\n(130,362-food catalog)"]
        Locks["Web Locks + BroadcastChannel\nCross-tab Sync Serialization"]
        UI <--> IDB
        UI <--> OPFS
        UI <--> Locks
        SW <--> UI
    end

    subgraph Server["Self-Hosted Next.js Runtime (Node.js / Docker / Vercel)"]
        Cfg["GET /api/config & GET /api/health"]
        Auth["Auth & Request Guards\nFail-closed SYNC_ACCESS_KEY (HMAC cookie/Bearer)\nCSRF Origin + Content-Type + Sliding-Window Rate Limiter"]
        SyncAPI["/api/db/sync\nInteractive LWW Transactions, Chunked Staging, Tombstones"]
        AiAPI["/api/ai/*\nMeal Scan, Refine, Label OCR, Meal Ideas\nMIME/Size Caps, Prompt Hygiene, Allergen Guard, Circuit Breaker"]
        FoodAPI["/api/foods/*, /api/usda/*, /api/off/*\nCatalog Redirect/Stream, Validated Upstream Proxies"]
        BridgeAPI["/api/weight/*, /api/suite/*\nApple Health Shortcuts & openLyft Bridge"]
        Logs["Structured JSON Diagnostics\nStdout + Optional JSONL (PII-Redacted)"]
        Auth --> SyncAPI
        Auth --> AiAPI
        Auth --> BridgeAPI
        SyncAPI --> Logs
        AiAPI --> Logs
    end

    subgraph External["Optional Persistence & External Providers"]
        DB["Local SQLite (file:./opencalory.db)\nor Turso Cloud (libsql://...)"]
        Redis["Optional Upstash Redis REST\n(Distributed Rate Limiting)"]
        LLM["OpenAI-Compatible Vision/LLM Endpoint\n(OpenRouter, OpenAI, Gemini, Ollama)"]
        ExtFood["USDA FoodData Central / Open Food Facts"]
    end

    Browser -- "HTTPS (optional sync/AI/lookup)" --> Server
    SyncAPI <--> DB
    BridgeAPI <--> DB
    Auth -. "if configured" .-> Redis
    AiAPI --> LLM
    FoodAPI --> ExtFood
```

## Core Architectural Decisions

1. **Static Prerendered Shell + Runtime Config Hydration:**
   - `src/app/layout.tsx` omits `force-dynamic`, enabling Next.js static prerendering for every UI route (`/`, `/log`, `/recipes`, `/trends`, `/settings`, `/privacy`, `/terms`, `/offline`).
   - Runtime environment flags (`LOCAL_ONLY`, `NEXT_PUBLIC_ENABLE_VERCEL_ANALYTICS`, etc.) are hydrated client-side via `GET /api/config` (`RuntimeConfigProvider`).
2. **Offline-First Storage & Concurrency:**
   - All user writes hit IndexedDB (`OpenCaloryDB`, schema v4 with indexed `updatedAt` timestamps and creation/update hooks) immediately.
   - Multi-tab sync calls serialize through `navigator.locks` (`opencalory-cloud-sync`) and propagate updates via Dexie `liveQuery` and `BroadcastChannel('opencalory_sync_events')`.
   - The 130,362-food catalog streams into OPFS once; bundled `/api/foods/catalog` requests issue a `307` redirect to `/data/food-catalog.db.gz` so static CDN/edge serving handles the 20 MB archive while custom `FOOD_CATALOG_DIR` paths stream directly.
3. **ACID LWW Synchronization:**
   - `POST /api/db/sync` executes interactive libSQL write transactions (`client.transaction('write')`) with row-level last-write-wins (`updatedAt`) reconciliation across all 6 synced tables plus 90-day selective tombstone pruning.
   - Large payloads automatically partition into `<= 1.2 MB` / `400`-row chunks (`partitionTablesIntoChunks`), and multi-chunk `replace` operations stage into `sync_replace_staging` before an atomic swap on the final chunk.
4. **Canonical Energy Units (`kcal` Storage, `kcal | kJ` Display):**
   - All stored food logs, recipes, and goals remain canonical `kcal` for backward compatibility and sync stability; `UserGoals.energyUnit` (`'kcal' | 'kJ'`) controls display conversion (`1 kcal = 4.184 kJ`).
5. **Strict Server-Only Boundaries:**
   - Sensitive server modules (`server-db.ts`, `server-catalog.ts`, `sync-auth.ts`, `shortcut-auth.ts`, `server-local-only.ts`, `server-diagnostics.ts`, `rate-limit.ts`, `env.ts`) assert server-only execution via `src/lib/config/assert-server-only.ts`.
