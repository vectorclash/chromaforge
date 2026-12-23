// The small print. The words are the site's one copy of them (src/pages); this only sets them.
import React from 'react';
import PrivacyPage from '../pages/PrivacyPage';
import TermsPage from '../pages/TermsPage';
import Shell from './Shell';
import { useWorn } from './piece';
import './legal.css';

/** @param {{ which: 'terms' | 'privacy' }} props */
export default function LegalPage({ which }) {
  const worn = useWorn('legal');
  return (
    <Shell page="legal" worn={worn}>
      {which === 'terms' ? <TermsPage /> : <PrivacyPage />}
    </Shell>
  );
}
