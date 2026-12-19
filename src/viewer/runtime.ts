// Phase 1 stub: proves the hashed inline script runs (verify by data-cp-js="ready" on <html>).
const ready = (): void => document.documentElement.setAttribute('data-cp-js', 'ready');
if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', ready);
else ready();
