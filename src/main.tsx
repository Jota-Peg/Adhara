import React from 'react';
import ReactDOM from 'react-dom/client';

import './i18n';
import App from './App';
import './style.css';
import './dark.css';
import './brand.css';
import './map-workspace.css';
import './changes.css';
import './diagnosis.css';
import './projects.css';
import './frame.css';
import './tour.css';
// Measurements made with the fallback font can hide controls that fit once Inter loads.
const font = Promise.race([
  document.fonts?.load("400 12px 'Inter Variable'"),
  new Promise((done) => setTimeout(done, 2000)),
]).catch(() => undefined);
void font.then(() =>
  ReactDOM.createRoot(document.getElementById('root')!).render(
    <React.StrictMode>
      <App />
    </React.StrictMode>,
  ),
);
