'use strict';
// Installable app shell only. MQTT, authentication and the 15-minute session
// remain entirely in the page; no background data collection is performed.
if ('serviceWorker' in navigator && window.isSecureContext) {
 window.addEventListener('load', () => {
  navigator.serviceWorker.register('./sw.js', {scope:'./'}).catch(err => {
   console.warn('Ev Isıtma PWA kurulumu:', err.message);
  });
 });
}
