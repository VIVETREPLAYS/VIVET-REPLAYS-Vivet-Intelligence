(() => {
  const content = document.getElementById('matchesContent');
  const subtitle = document.getElementById('matchesSubtitle');
  if (!content || !subtitle) return;

  const I18N = window.VIVET_I18N;
  const t = (key, vars) => I18N.t(key, vars);
  let requestId = 0;
  let view = { type: 'loading' };
  let openedMatch = null;
  const savedShareBtn = document.getElementById('savedShareBtn');
  const savedShareStatus = document.getElementById('savedShareStatus');

  savedShareBtn?.addEventListener('click', () => {
    if (openedMatch) shareMatch(openedMatch, savedShareBtn, savedShareStatus);
  });

  function el(tag, className = '', text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }

  function formatDuration(seconds) {
    const total = Math.max(0, Math.round(Number(seconds) || 0));
    return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
  }

  function formatDate(iso) {
    const date = new Date(iso);
    if (Number.isNaN(date.getTime())) return '';
    try {
      return new Intl.DateTimeFormat(I18N.locale(), {
        day: '2-digit', month: 'short', year: 'numeric',
        hour: '2-digit', minute: '2-digit'
      }).format(date);
    } catch {
      return date.toLocaleString();
    }
  }

  function localizeError(error, fallbackKey = 'matches.error.load') {
    if (error?.userKey) return t(error.userKey);
    if (error?.apiCode || error?.apiMessage) {
      return I18N.apiError({ error: error.apiCode, message: error.apiMessage }, fallbackKey);
    }
    if (error instanceof TypeError || /failed to fetch|networkerror/i.test(String(error?.message || ''))) {
      return t('error.connection');
    }
    return t(fallbackKey);
  }

  function renderLocked() {
    view = { type: 'locked' };
    subtitle.textContent = t('matches.subtitle.locked');
    content.replaceChildren();
    const box = el('div', 'matches-state matches-locked');
    const icon = el('div', 'state-icon', '✦');
    const title = el('h3', '', t('matches.locked.title'));
    const text = el('p', '', t('matches.locked.text'));
    const button = el('button', 'primary-button', t('matches.locked.button'));
    button.type = 'button';
    button.addEventListener('click', () => document.getElementById('accountBtn')?.click());
    box.append(icon, title, text, button);
    content.append(box);
  }

  function renderEmpty() {
    view = { type: 'empty' };
    subtitle.textContent = t('matches.empty.subtitle');
    content.replaceChildren();
    const box = el('div', 'matches-state matches-empty');
    const icon = el('div', 'state-icon', '◈');
    const title = el('h3', '', t('matches.empty.title'));
    const text = el('p', '', t('matches.empty.text'));
    const link = el('a', 'primary-link', t('matches.empty.link'));
    link.href = '#analyzer';
    link.append(el('span', '', '↗'));
    box.append(icon, title, text, link);
    content.append(box);
  }

  function renderError() {
    view = { type: 'error' };
    subtitle.textContent = t('matches.error.subtitle');
    content.replaceChildren();
    const box = el('div', 'matches-state matches-error');
    const icon = el('div', 'state-icon', '!');
    const title = el('h3', '', t('matches.error.title'));
    const text = el('p', '', t('matches.error.text'));
    const button = el('button', 'secondary-button', t('matches.retry'));
    button.type = 'button';
    button.addEventListener('click', loadMatches);
    box.append(icon, title, text, button);
    content.append(box);
  }

  async function copyShareText(text) {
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
  }

  async function shareMatch(match, button, statusNode) {
    if (!match?.hasReplay || button?.dataset.busy === '1') return;
    if (button) {
      button.dataset.busy = '1';
      button.disabled = true;
      button.classList.add('loading');
    }
    if (statusNode) {
      statusNode.classList.remove('error');
      statusNode.textContent = t('matches.share.working');
    }
    try {
      const response = await fetch(`/api/matches/${encodeURIComponent(match.id)}/share`, {
        method: 'POST',
        credentials: 'same-origin',
        headers: { Accept: 'application/json' }
      });
      let payload = null;
      try { payload = await response.json(); } catch { /* respuesta sin JSON */ }
      if (!response.ok || !payload?.ok || !payload.url) {
        throw Object.assign(new Error(payload?.message || 'share failed'), { userKey: 'matches.share.error' });
      }
      const copied = await copyShareText(payload.url);
      if (statusNode) {
        statusNode.textContent = copied ? t('matches.share.copied') : payload.url;
        statusNode.title = payload.url;
      }
      if (payload.shareId) {
        match.shareId = payload.shareId;
        document.dispatchEvent(new CustomEvent('vivet:share-changed', {
          detail: { matchId: match.id, shareId: payload.shareId, url: payload.url }
        }));
      }
    } catch (error) {
      if (statusNode) {
        statusNode.textContent = localizeError(error, 'matches.share.error');
        statusNode.classList.add('error');
      }
    } finally {
      if (button) {
        delete button.dataset.busy;
        button.disabled = false;
        button.classList.remove('loading');
      }
    }
  }

  function buildShareButton(match, note) {
    const share = el('button', 'match-share');
    share.type = 'button';
    share.title = t('matches.share.tooltip');
    share.append(
      el('span', 'match-share-icon', '⧉'),
      el('span', 'match-share-label', t('matches.share'))
    );
    share.addEventListener('click', event => {
      event.stopPropagation();
      shareMatch(match, share, note);
    });
    return share;
  }

  function buildCard(match, index) {
    const card = el('article', 'match-card');
    card.dataset.matchId = match.id;
    card.style.setProperty('--i', String(index));

    const head = el('div', 'match-head');
    const fileWrap = el('div', 'match-file-wrap');
    fileWrap.append(el('span', 'match-kicker', t('matches.kicker', { number: String(index + 1).padStart(2, '0') })));
    const file = el('h3', 'match-file', match.filename || 'Replay');
    file.title = match.filename || 'Replay';
    fileWrap.append(file);
    head.append(fileWrap, el('span', 'match-date', formatDate(match.analyzedAt)));

    const score = el('div', 'match-score');
    const red = el('div', 'match-team red');
    const redBrand = el('span', 'match-team-brand');
    const redLogo = I18N.teamLogo('red', match);
    if (redLogo) {
      const image = el('img', 'match-team-logo');
      image.src = redLogo;
      image.alt = '';
    redBrand.append(image);
    }
    redBrand.append(el('small', '', I18N.teamName('red', match)));
    const vs = el('span', 'match-vs', 'VS');
    const blue = el('div', 'match-team blue');
    const blueBrand = el('span', 'match-team-brand');
    const blueLogo = I18N.teamLogo('blue', match);
    if (blueLogo) {
      const image = el('img', 'match-team-logo');
      image.src = blueLogo;
      image.alt = '';
      blueBrand.append(image);
    }
    blueBrand.append(el('small', '', I18N.teamName('blue', match)));
    red.append(redBrand, el('b', '', String(match.redScore ?? 0)));
    blue.append(blueBrand, el('b', '', String(match.blueScore ?? 0)));
    score.append(red, vs, blue);

    const meta = el('div', 'match-meta');
    const mvp = el('div', 'match-meta-item');
    mvp.append(el('small', '', t('matches.mvp')), el('b', '', match.mvpName || '—'));
    const rating = el('div', 'match-meta-item gold');
    rating.append(el('small', '', t('matches.rating')), el('b', '', match.mvpRating != null ? Number(match.mvpRating).toFixed(1) : '—'));
    const duration = el('div', 'match-meta-item');
    duration.append(el('small', '', t('matches.duration')), el('b', '', formatDuration(match.duration)));
    const goals = el('div', 'match-meta-item');
    goals.append(el('small', '', t('matches.goals')), el('b', '', String(match.goals ?? 0)));
    const reviewMode = el('div', 'match-meta-item is-mode');
    reviewMode.append(
      el('small', '', t('matches.reviewMode')),
      el('b', '', t(match.mode === 'pub' ? 'mode.pub' : 'mode.match'))
    );
    meta.append(mvp, rating, duration, goals, reviewMode);

    const note = el('p', 'match-action-note');
    note.setAttribute('role', 'status');
    let action;
    if (match.hasReplay) {
      action = el('button', 'match-open');
      action.type = 'button';
      action.append(
        el('span', 'match-play', '▶'),
        el('span', 'match-open-label', t('matches.rewatch'))
      );
      action.addEventListener('click', () => openSavedReplay(match, action, note));
    } else {
      action = el('span', 'match-unavailable', t('matches.summaryOnly'));
    }

    const deleteButton = el('button', 'match-delete', '×');
    deleteButton.type = 'button';
    deleteButton.title = t('matches.delete.title');
    deleteButton.setAttribute('aria-label', t('matches.delete.aria', { name: match.filename || t('matches.delete.this') }));

    const confirm = el('div', 'match-confirm');
    confirm.setAttribute('role', 'dialog');
    confirm.setAttribute('aria-modal', 'true');
    confirm.setAttribute('aria-label', t('matches.confirm.aria'));
    const confirmBox = el('div', 'match-confirm-box');
    const confirmKicker = el('span', 'match-confirm-kicker', t('matches.confirm.kicker'));
    const confirmTitle = el('strong', '', t('matches.confirm.title'));
    const confirmText = el('p', '', match.hasReplay
      ? t('matches.confirm.withReplay')
      : t('matches.confirm.summaryOnly'));
    const confirmError = el('span', 'match-confirm-error');
    confirmError.setAttribute('role', 'alert');
    const confirmActions = el('div', 'match-confirm-actions');
    const cancelButton = el('button', 'match-confirm-cancel', t('matches.confirm.cancel'));
    cancelButton.type = 'button';
    const confirmButton = el('button', 'match-confirm-delete', t('matches.confirm.delete'));
    confirmButton.type = 'button';
    confirmActions.append(cancelButton, confirmButton);
    confirmBox.append(confirmKicker, confirmTitle, confirmText, confirmError, confirmActions);
    confirm.append(confirmBox);

    function closeConfirm() {
      card.classList.remove('is-confirming');
      confirmError.textContent = '';
    }

    deleteButton.addEventListener('click', event => {
      event.stopPropagation();
      document.querySelectorAll('.match-card.is-confirming').forEach(other => other.classList.remove('is-confirming'));
      card.classList.add('is-confirming');
      card.scrollIntoView({ behavior: 'smooth', block: 'center' });
      confirmError.textContent = '';
      cancelButton.focus();
    });

    cancelButton.addEventListener('click', closeConfirm);
    card.addEventListener('keydown', event => {
      if (event.key === 'Escape' && card.classList.contains('is-confirming')) closeConfirm();
    });

    confirmButton.addEventListener('click', async () => {
      if (confirmButton.dataset.busy === '1') return;
      confirmButton.dataset.busy = '1';
      confirmButton.disabled = true;
      cancelButton.disabled = true;
      confirmButton.textContent = t('matches.confirm.deleting');
      confirmError.textContent = '';
      try {
        const response = await fetch(`/api/matches/${encodeURIComponent(match.id)}`, {
          method: 'DELETE',
          credentials: 'same-origin',
          headers: { Accept: 'application/json' }
        });
        if (response.status === 401) {
          loadMatches();
          return;
        }
        let payload = null;
        try { payload = await response.json(); } catch { /* respuesta sin JSON */ }
        if (!response.ok && response.status !== 404) {
          throw Object.assign(new Error(payload?.message || 'delete failed'), {
            apiCode: payload?.error,
            apiMessage: payload?.message
          });
        }
        card.classList.add('is-removing');
        window.setTimeout(loadMatches, 220);
      } catch (error) {
        confirmError.textContent = localizeError(error, 'matches.error.delete');
        confirmButton.disabled = false;
        cancelButton.disabled = false;
        confirmButton.textContent = t('matches.confirm.delete');
      } finally {
        delete confirmButton.dataset.busy;
      }
    });

    const actions = el('div', 'match-actions');
    actions.append(action);
    if (match.hasReplay) actions.append(buildShareButton(match, note));

    card.append(head, score, meta, actions, note, deleteButton, confirm);
    return card;
  }

  async function openSavedReplay(match, button, note) {
    if (button.dataset.loading === '1') return;
    window.unlockViewerAudio?.();
    const label = button.querySelector('.match-open-label');
    button.dataset.loading = '1';
    button.disabled = true;
    button.classList.add('loading');
    if (label) label.textContent = t('matches.opening');
    note.textContent = '';
    try {
      const response = await fetch(`/api/matches/${encodeURIComponent(match.id)}`, {
        credentials: 'same-origin',
        headers: { Accept: 'application/json' }
      });
      let data = null;
      try { data = await response.json(); } catch { /* respuesta sin JSON */ }
      if (!response.ok || !data?.ok) {
        throw Object.assign(new Error(data?.message || 'open failed'), {
          apiCode: data?.error,
          apiMessage: data?.message
        });
      }
      if (typeof window.openSavedMatch !== 'function') {
        throw Object.assign(new Error('viewer unavailable'), { userKey: 'matches.viewerUnavailable' });
      }
      if (!window.openSavedMatch(data)) {
        throw Object.assign(new Error('viewer failed'), { userKey: 'matches.error.show' });
      }
      openedMatch = match;
      if (savedShareStatus) savedShareStatus.textContent = '';
    } catch (error) {
      note.textContent = localizeError(error, 'matches.error.open');
    } finally {
      delete button.dataset.loading;
      button.disabled = false;
      button.classList.remove('loading');
      if (label) label.textContent = t('matches.rewatch');
    }
  }

  function renderMatches(matches) {
    view = { type: 'matches', matches };
    subtitle.textContent = t('matches.loaded.subtitle');
    content.replaceChildren();

    const toolbar = el('div', 'matches-toolbar');
    const count = el('div', 'matches-count');
    count.append(
      el('b', '', String(matches.length).padStart(2, '0')),
      el('span', '', matches.length === 1 ? t('matches.count.one') : t('matches.count.many'))
    );
    toolbar.append(count, el('span', 'matches-private', t('matches.private')));
    content.append(toolbar);

    const grid = el('div', 'matches-grid');
    matches.forEach((match, index) => grid.append(buildCard(match, index)));
    content.append(grid);
  }

  function refreshView() {
    if (view.type === 'locked') return renderLocked();
    if (view.type === 'empty') return renderEmpty();
    if (view.type === 'error') return renderError();
    if (view.type === 'matches') return renderMatches(view.matches);
    return undefined;
  }

  async function loadMatches() {
    const id = ++requestId;
    try {
      const response = await fetch('/api/matches', {
        credentials: 'same-origin',
        headers: { Accept: 'application/json' }
      });
      if (id !== requestId) return;
      if (response.status === 401) return renderLocked();
      if (!response.ok) throw new Error('load failed');
      const data = await response.json();
      if (id !== requestId) return;
      const matches = Array.isArray(data.matches) ? data.matches : [];
      if (matches.length) renderMatches(matches);
      else renderEmpty();
    } catch {
      if (id === requestId) renderError();
    }
  }

  document.addEventListener('vivet:auth', event => {
    if (event.detail?.user) loadMatches();
    else renderLocked();
  });
  document.addEventListener('vivet:matches-changed', loadMatches);
  document.addEventListener('vivet:language', refreshView);

  // En un enlace compartido no hay sesión que consultar: evita un 401
  // innecesario en la consola y deja que share-boot.js cargue la repetición.
  if (!document.querySelector('meta[name="vivet-share"]')) loadMatches();
})();
