# Operations & Incident Runbooks

Practical recovery procedures for self-hosted and cloud deployments of **openCalory**.

---

## Runbook 1: Emergency Service Worker Rollback / Kill-Switch

**When to use:** Clients are stuck on an outdated cached bundle, experiencing `ChunkLoadError` loops, or seeing broken UI after a deployment.

### Single-Device Immediate Recovery (User-Initiated)
1. Append **`?reset-sw=1`** to any app URL (e.g., `https://calory.example.com/?reset-sw=1`).
   - `PwaRegister` immediately unregisters all active Service Workers, deletes every `opencalory-*` Cache Storage bucket, strips the query param, and reloads fresh from network.
2. Alternatively, open **Settings → Offline App Vault → Reset Offline Cache**, or click **Reset Offline Cache & Reload** on the global error fallback page (`global-error.tsx`).
   - *Note:* Resetting the Service Worker cache **never** deletes IndexedDB (`openCaloryDB`) food logs, recipes, or goals.

### Fleet-Wide Rollback (Operator)
1. Revert to the previous known-good Docker tag (`ghcr.io/nathanp278/opencalory:sha-<prev>`) or Vercel deployment.
2. Because `public/sw.js` and `/manifest.webmanifest` are served with `Cache-Control: no-cache, no-store, must-revalidate`, browsers automatically fetch the reverted `sw.js` on next navigation and show the **"Update available — Reload"** toast.
3. If an immediate cache purge is needed on the next deploy, bump `SW_VERSION` in `public/sw.js` so `activate` automatically prunes older `opencalory-*` caches.

---

## Runbook 2: Secret & API Key Rotation

**When to use:** Suspected key exposure, periodic hygiene rotation, or revoking a lost device's sync access.

| Secret | Rotation Steps | Active Session Impact |
| :--- | :--- | :--- |
| `SYNC_ACCESS_KEY` | 1. Generate a new key: `openssl rand -hex 32`.<br>2. Update `.env` / Vercel / Railway / Render env var and restart/redeploy.<br>3. Verify `GET /api/auth/sync-session` returns `authenticated: false` on existing browsers. | **Immediate revocation:** Session cookies are HMAC-signed with `SYNC_ACCESS_KEY`, so all existing browser sessions are invalidated immediately upon restart. |
| `AI_API_KEY` / `AI_FALLBACK_API_KEYS` | 1. Create a new key at your AI provider (OpenRouter, OpenAI, Gemini) with a hard monthly spend limit.<br>2. Update env var and redeploy.<br>3. Revoke the old key at the provider.<br>4. Click **Test AI Connection** in Settings → AI Vision Status. | Zero downtime; active meal drafts remain preserved locally in Zustand/IndexedDB. |
| `SHORTCUT_API_KEY` / `OPENSUITE_BRIDGE_KEY` | 1. Generate new secret: `openssl rand -hex 32`.<br>2. Update env var and redeploy.<br>3. Update the `Authorization: Bearer` header in your iOS Shortcut or `openLyft` environment. | Previous bearer tokens immediately receive `401 Unauthorized`. |
| `TURSO_AUTH_TOKEN` | 1. Run `turso db tokens create <db-name>`.<br>2. Update `TURSO_AUTH_TOKEN` and redeploy.<br>3. Run `turso db tokens invalidate <db-name>` after confirming `GET /api/health` reports `db: "ok"`. | Brief reconnect on first sync after redeploy; local IndexedDB writes queue safely with dirty flag. |

---

## Runbook 3: Broken IndexedDB / Dexie Migration Recovery

**When to use:** A browser reports `VersionError`, `DatabaseClosedError`, `QuotaExceededError`, or a blocked upgrade in `StorageHealthBanner`.

1. **Close Duplicate Tabs:** If `StorageHealthBanner` indicates a blocked upgrade (`blocked` / `versionchange`), close all other open tabs/PWA windows of openCalory and reload the single remaining tab.
2. **Export First (If Readable):** Open **Settings → Backup & Export** and download `opencalory-backup-<date>.json`.
   - If Cloud Sync is enabled, verify your central SQLite/Turso database is up to date before wiping local storage.
3. **Clear Storage Pressure (`QuotaExceededError`):**
   - Check **Settings → Offline App Vault** and click **Reset Offline Cache** (frees Cache Storage without touching IndexedDB).
   - Delete unused browser tabs/site data on iOS Safari if device storage is critically low.
4. **Clean Device Reset & Restore:**
   - Open **Settings → Backup & Export → Wipe All Data**, type `DELETE`, and confirm (leave *"Also wipe synced central server database"* **unchecked** if restoring from Cloud Sync!).
   - Reload the app to recreate a clean v4 `openCaloryDB`, then either sign in to Cloud Sync (pulls all records via LWW merge) or import your `opencalory-backup.json` file.

---

## Runbook 4: SQLite / Turso Backup, Restore Drill & RPO/RTO

### Stated Recovery Objectives (Self-Hosted)
- **RPO (Recovery Point Objective):** `<= 24 hours` with automated daily snapshots (or `<= 5 minutes` using Turso Point-in-Time Recovery / Litestream continuous replication).
- **RTO (Recovery Time Objective):** `<= 15 minutes` to restore a single-owner SQLite/Turso database and re-verify `/api/health`.

### Local SQLite Online Backup (Docker / Node.js)
Never `cp` an active WAL-mode SQLite file while the server is writing. Use SQLite's online `.backup` API:

```bash
# Consistent online snapshot of ./data/opencalory.db
sqlite3 ./data/opencalory.db ".backup './backups/opencalory-$(date +%F).db'"
# Verify integrity of the backup file
sqlite3 "./backups/opencalory-$(date +%F).db" "PRAGMA integrity_check;"
```

### Turso Cloud Backup
```bash
# Export full logical SQL dump
turso db shell opencalory .dump > "backups/turso-opencalory-$(date +%F).sql"
```

### Quarterly Restore Drill Checklist
1. Spin up a staging container pointing at a **copy** of the latest backup file (`TURSO_DATABASE_URL=file:/app/data/restore-test.db`).
2. Start the server and verify `curl -fsS http://127.0.0.1:3000/api/health` returns `{"ok":true,"db":"ok",...}`.
3. Authenticate with `SYNC_ACCESS_KEY` in a clean browser profile, open `/` and `/trends`, and verify row counts in **Settings → Cloud Sync & Storage** match production.
4. Export a fresh JSON backup from the restored instance and record drill date & elapsed RTO.
