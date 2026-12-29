# Security Policy

## Supported Versions

Security fixes are applied to the latest minor release on the `main` branch.

| Version | Supported |
| :--- | :---: |
| `0.5.x` (latest on `main`) | Yes |
| `< 0.5.0` | No (please upgrade) |

## Reporting a Vulnerability

**Please do not report security vulnerabilities via public GitHub Issues.**

1. Use GitHub's private **Security Advisories** feature (`Security → Advisories → Report a vulnerability`) on `https://github.com/NathanP278/openCalory`.
2. Include:
   - Affected file path(s), route(s), or build version
   - Step-by-step reproduction instructions or proof of concept
   - Estimated impact (e.g., auth bypass, XSS, secret exposure, data corruption)
3. **Response Targets:**
   - Initial acknowledgment within **72 hours**
   - Triage & severity assessment within **7 days**
   - Coordinated disclosure after a fix is published

## Self-Hosting Security Baseline

- **Fail-closed remote APIs:** Leaving `SYNC_ACCESS_KEY` unset disables `/api/db/sync`, `/api/ai/*`, `/api/suite/status`, and `/api/weight/status` (`403 SYNC_KEY_REQUIRED`) while keeping local browser-only logging functional. Never enable `ALLOW_UNAUTHENTICATED_SELFHOST=true` on a publicly reachable host.
- **Transport:** Always run behind HTTPS (Caddy, Nginx, Traefik, Tailscale, Vercel, Render, or Railway) and set `OPENCALORY_PUBLIC_ORIGIN` when proxying HTTPS traffic.
- **Privacy:** Meal photos are EXIF-stripped on-device before AI upload, and server diagnostics redact all PII, credentials, and payloads. See [docs/THREAT_MODEL.md](docs/THREAT_MODEL.md) for the full STRIDE analysis.
