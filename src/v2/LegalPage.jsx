// The small print. The words are the site's one copy of them (src/pages); this sets them, and lists their sections
// beside them.
import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import PrivacyPage from '../pages/PrivacyPage';
import TermsPage from '../pages/TermsPage';
import Shell from './Shell';
import { useWorn } from './piece';
import './legal.css';

function Contents({ words }) {
  const [parts, setParts] = useState([]);
  const [at, setAt] = useState(0);
  useLayoutEffect(() => {
    const sections = [...words.current.querySelectorAll('section')];
    setParts(
      sections.map(el => {
        const name = el.querySelector('h2').textContent;
        el.id = name.toLowerCase().replace(/[^a-z]+/g, '-');
        return { el, id: el.id, name };
      })
    );
    // Opened on a section: it had no id until now
    const asked = sections.find(el => `#${el.id}` === location.hash);
    if (!asked) return undefined;
    asked.scrollIntoView();
    // And again once the type is in, which moves everything
    let on = true;
    // (it is only asked for once the page has been laid out, so not before the next frame)
    requestAnimationFrame(() =>
      requestAnimationFrame(() => document.fonts.ready.then(() => on && asked.scrollIntoView()))
    );
    return () => {
      on = false;
    };
  }, [words]);
  useEffect(() => {
    if (!parts.length) return undefined;
    const look = () => {
      const foot = innerHeight + scrollY >= document.documentElement.scrollHeight - 4;
      // At the foot several are in view and none can reach the top: the one asked for, or the last
      const asked = parts.findIndex(p => `#${p.id}` === location.hash);
      if (foot)
        return setAt(
          asked >= 0 && parts[asked].el.getBoundingClientRect().top >= 0 ? asked : parts.length - 1
        );
      return setAt(
        Math.max(
          0,
          parts.findLastIndex(p => p.el.getBoundingClientRect().top < 140)
        )
      );
    };
    look();
    addEventListener('scroll', look, { passive: true });
    addEventListener('hashchange', look);
    return () => {
      removeEventListener('scroll', look);
      removeEventListener('hashchange', look);
    };
  }, [parts]);
  return (
    <nav className="legal-parts" aria-label="On this page">
      {parts.map((p, i) => (
        <a key={p.id} href={`#${p.id}`} aria-current={i === at ? 'location' : undefined}>
          {p.name}
        </a>
      ))}
    </nav>
  );
}

/** @param {{ which: 'terms' | 'privacy' }} props */
export default function LegalPage({ which }) {
  const worn = useWorn('legal');
  const words = useRef(null);
  return (
    <Shell page="legal" worn={worn}>
      <div ref={words}>{which === 'terms' ? <TermsPage /> : <PrivacyPage />}</div>
      <Contents key={which} words={words} />
    </Shell>
  );
}
