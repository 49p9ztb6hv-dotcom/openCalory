#!/usr/bin/env node
/**
 * Audits all production runtime dependencies in package-lock.json against an
 * allowlist of permissive open-source licenses compatible with MIT distribution.
 */
import fs from 'node:fs';
import path from 'node:path';

const ALLOWED_LICENSES = new Set([
  'MIT',
  'Apache-2.0',
  'BSD-2-Clause',
  'BSD-3-Clause',
  'ISC',
  '0BSD',
  'CC0-1.0',
  'CC-BY-4.0',
  'MPL-2.0',
  'BlueOak-1.0.0',
  'Unlicense',
  'Python-2.0',
]);

// Dynamically linked weak-copyleft optional Next.js image binaries documented in NOTICE.
const WEAK_COPYLEFT_EXCEPTIONS = [
  { prefix: 'node_modules/@img/sharp-', license: 'LGPL-3.0-or-later' },
];

function isAllowedLicenseExpression(raw, pkgPath = '') {
  if (!raw || typeof raw !== 'string') return false;
  const cleaned = raw.replace(/[()]/g, ' ').trim();
  if (ALLOWED_LICENSES.has(cleaned)) return true;
  if (WEAK_COPYLEFT_EXCEPTIONS.some((ex) => pkgPath.startsWith(ex.prefix) && cleaned === ex.license)) {
    return true;
  }

  // For SPDX OR expressions (case-sensitive whitespace-delimited), at least one branch must be allowed
  if (/\s+OR\s+/.test(cleaned)) {
    return cleaned.split(/\s+OR\s+/).some((part) => isAllowedLicenseExpression(part, pkgPath));
  }
  // For SPDX AND expressions (case-sensitive whitespace-delimited), every branch must be allowed
  if (/\s+AND\s+/.test(cleaned)) {
    return cleaned.split(/\s+AND\s+/).every((part) => isAllowedLicenseExpression(part, pkgPath));
  }
  return false;
}

const root = process.cwd();
const lockPath = path.join(root, 'package-lock.json');
const lock = JSON.parse(fs.readFileSync(lockPath, 'utf8'));
const packages = lock.packages ?? {};

const violations = [];
let checkedCount = 0;

for (const [pkgPath, meta] of Object.entries(packages)) {
  if (!pkgPath || pkgPath === '') continue; // root package
  if (meta.dev === true) continue; // dev-only dependency

  checkedCount++;
  let license = meta.license;
  if (!license) {
    // Fallback: inspect installed package.json if present
    const installedPkgPath = path.join(root, pkgPath, 'package.json');
    if (fs.existsSync(installedPkgPath)) {
      try {
        const installedPkg = JSON.parse(fs.readFileSync(installedPkgPath, 'utf8'));
        license = typeof installedPkg.license === 'string'
          ? installedPkg.license
          : installedPkg.license?.type;
      } catch {
        // ignore read error
      }
    }
  }

  if (!isAllowedLicenseExpression(license, pkgPath)) {
    violations.push({ pkgPath, version: meta.version ?? 'unknown', license: license ?? 'UNKNOWN' });
  }
}

if (violations.length > 0) {
  console.error(`[check-licenses] Found ${violations.length} disallowed production license(s):`);
  for (const v of violations) {
    console.error(`  - ${v.pkgPath}@${v.version}: ${v.license}`);
  }
  process.exit(1);
}

console.log(`[check-licenses] PASS: verified ${checkedCount} production dependency packages (all permissive).`);
