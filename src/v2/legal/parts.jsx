// What the Terms and the Privacy policy are set in. legal.css does the rest.
import React from 'react';

export function Page({ title, updated, children }) {
  return (
    <>
      <header className="mb-10">
        <h1>{title}</h1>
      </header>
      <p className="text-xs">Last updated: {updated}</p>
      <div className="mt-8 space-y-8">{children}</div>
    </>
  );
}

export function Section({ title, children }) {
  return (
    <section className="border-t pt-6">
      <h2 className="text-sm">{title}</h2>
      <div className="mt-3 space-y-3 text-sm leading-relaxed">{children}</div>
    </section>
  );
}

export const Support = () => <a href="mailto:support@chromaforge.app">support@chromaforge.app</a>;
