import fs from 'node:fs';
import path from 'node:path';
import React from 'react';
import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import PrivacyPage from '@/app/privacy/page';
import TermsPage from '@/app/terms/page';

describe('Task 11: legal surfaces, non-medical disclaimer, and NOTICE', () => {
  it('renders /privacy with local-first, sync, AI sub-processor, and DSR details', () => {
    render(<PrivacyPage />);
    expect(screen.getByRole('heading', { name: /privacy policy/i })).toBeInTheDocument();
    expect(screen.getByText(/openCaloryDB/i)).toBeInTheDocument();
    expect(screen.getByText(/EXIF GPS metadata/i)).toBeInTheDocument();
    expect(screen.getByText(/Wipe All Data/i)).toBeInTheDocument();
  });

  it('renders /terms with prominent non-medical and allergen disclaimers', () => {
    render(<TermsPage />);
    expect(screen.getByRole('heading', { name: /non-medical disclaimer/i })).toBeInTheDocument();
    expect(screen.getByText(/not a medical device/i)).toBeInTheDocument();
    expect(screen.getByText(/severe food allergies/i)).toBeInTheDocument();
  });

  it('ships root NOTICE file with ODbL-1.0 Open Food Facts attribution', () => {
    const notice = fs.readFileSync(path.resolve(process.cwd(), 'NOTICE'), 'utf8');
    expect(notice).toContain('Open Food Facts');
    expect(notice).toContain('ODbL-1.0');
    expect(notice).toContain('https://opendatacommons.org/licenses/odbl/1-0/');
  });
});
