// Página pública de una repetición compartida (/r/<token>).
// Carga el replay desde la API pública y muestra el informe + visor
// reutilizando la misma página principal de VIVET.
(() => {
  'use strict';
  const meta = document.querySelector('meta[name="vivet-share"]');
  const shareId = (meta?.content || '').trim();
  if (!/^[0-9a-f]{32}$/.test(shareId)) return;

  const I18N = window.VIVET_I18N;
  const t = (key, vars) => (I18N?.t ? I18N.t(key, vars) : key);
  document.body.classList.add('is-share-page');

  const copyShareText = async text => {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      const area = document.createElement('textarea');
      area.value = text;
      area.setAttribute('readonly', '');
      area.style.position = 'fixed';
      area.style.opacity = '0';
      document.body.append(area);
      area.select();
      let ok = false;
      try { ok = document.execCommand('copy'); } catch { /* navegador sin soporte */ }
      area.remove();
      return ok;
    }
  };

  // En /r/<id> el propio enlace ya identifica la repetición: el botón debe
  // copiar esta URL aunque el visitante no haya iniciado sesión.
  const setupShareButton = () => {
    const button = document.getElementById('savedShareBtn');
    const status = document.getElementById('savedShareStatus');
    if (!button) return;
    const shareUrl = `${window.location.origin}/r/${shareId}`;
    button.addEventListener('click', async event => {
      event.preventDefault();
      if (button.dataset.busy === '1') return;
      button.dataset.busy = '1';
      button.disabled = true;
      button.classList.add('loading');
      if (status) {
        status.classList.remove('error');
        status.textContent = t('matches.share.working');
      }
      try {
        const copied = await copyShareText(shareUrl);
        if (status) {
          status.textContent = copied ? t('matches.share.copied') : shareUrl;
          status.title = shareUrl;
          status.classList.toggle('error', !copied);
        }
      } finally {
        delete button.dataset.busy;
        button.disabled = false;
        button.classList.remove('loading');
      }
    });
  };

  const showShareError = () => {
    if (document.querySelector('.share-error')) return;
    const box = document.createElement('div');
    box.className = 'share-error';
    box.setAttribute('role', 'alert');
    box.textContent = t('share.notFound');
    (document.querySelector('main') || document.body).prepend(box);
  };

  fetch(`/api/share/${encodeURIComponent(shareId)}`, {
    headers: { Accept: 'application/json' }
  })
    .then(async response => {
      let payload = null;
      try { payload = await response.json(); } catch { /* respuesta sin JSON */ }
      if (!response.ok || !payload?.ok || !payload.report) {
        throw new Error(payload?.message || 'share failed');
      }
      const filename = payload.match?.filename || payload.report?.match?.filename;
      if (filename) document.title = `${filename} · VIVET REPLAYS`;
      const savedTag = document.querySelector('#savedReplayBar .saved-tag');
      if (savedTag) {
        savedTag.setAttribute('data-i18n', 'share.viewing');
        savedTag.textContent = t('share.viewing');
      }
      if (typeof window.openSavedMatch !== 'function') {
        throw new Error('viewer unavailable');
      }
      if (!window.openSavedMatch({ report: payload.report, viewer: payload.viewer, match: payload.match })) {
        throw new Error('viewer failed');
      }
      setupShareButton();
    })
    .catch(showShareError);
})();
