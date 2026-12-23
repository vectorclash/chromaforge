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
            href="https://www.instagram.com/chromaforge.app/"
            target="_blank"
            rel="noopener noreferrer"
          >
            Instagram
          </a>
          <a
            href="https://bsky.app/profile/vectorclash.bsky.social"
            target="_blank"
            rel="noopener noreferrer"
          >
            Bluesky
          </a>
          <a href="https://github.com/vectorclash" target="_blank" rel="noopener noreferrer">
            GitHub
          </a>
        </nav>
      </div>
    </footer>
  );
}
