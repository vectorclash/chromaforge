// The foot of every v2 page but the studio's, which has none: the piece's colors, and the small print
import React from 'react';
import { Link } from 'react-router-dom';
import { Shares } from './parts';

export default function Footer({ palette }) {
  return (
    <footer className="foot">
      <Shares palette={palette} />
      <div>
        <span>
          © {new Date().getFullYear()} <a href="https://www.vectorclash.com">vectorclash</a>
        </span>
        <nav aria-label="Small print">
          <Link to="/terms">Terms</Link>
          <Link to="/privacy">Privacy</Link>
          <a
            className="insta"
            href="https://www.instagram.com/chromaforge.app/"
            target="_blank"
            rel="noopener noreferrer"
          >
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <rect x="3" y="3" width="18" height="18" rx="5" />
              <circle cx="12" cy="12" r="4.2" />
              <circle className="dot" cx="17" cy="7" r="1.2" />
            </svg>
            Instagram
          </a>
        </nav>
      </div>
    </footer>
  );
}
