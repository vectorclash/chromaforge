import React from 'react';
import { createRoot } from 'react-dom/client';
import './tailwind.css';
import './styles/components.css';
import App from './App';
import { comeBack } from './utils/comeBack';

comeBack();

const root = createRoot(document.getElementById('root'));
root.render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
