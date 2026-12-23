(() => {
  const content = document.getElementById('communityMatchesContent');
  const subtitle = document.getElementById('communitySubtitle');
  if (!content || !subtitle) return;

  const I18N = window.VIVET_I18N;
  const t = (key, vars) => I18N.t(key, vars);
  let requestId = 0;
  let view = { type: 'loading' };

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

  function localizeError(error, fallbackKey) {
    if (error?.apiCode || error?.apiMessage) {
      return I18N.apiError({ error: error.apiCode, message: error.apiMessage }, fallbackKey);
    }
    if (error instanceof TypeError || /failed to fetch|networkerror/i.test(String(error?.message || ''))) {
      return t('error.connection');
    }
    return t(fallbackKey);
  }

  function renderLoading() {
    view = { type: 'loading' };
    content.replaceChildren();
    const box = el('div', 'matches-state matches-loading');
    box.append(el('div', 'state-icon', '◌'), el('p', '', t('community.loading')));
    content.append(box);
  }

  function renderEmpty() {
    view = { type: 'empty' };
    subtitle.textContent = t('community.subtitle');
    content.replaceChildren();
    const box = el('div', 'matches-state matches-empty');
    const icon = el('div', 'state-icon', '◈');
    const title = el('h3', '', t('community.empty.title'));
    const text = el('p', '', t('community.empty.text'));
    const link = el('a', 'primary-link', t('nav.analyze'));
    link.href = '#analyzer';
    link.append(el('span', '', '↗'));
    box.append(icon, title, text, link);
    content.append(box);
  }

  function renderError() {
    view = { type: 'error' };
    subtitle.textContent = t('community.error.text');
    content.replaceChildren();
    const box = el('div', 'matches-state matches-error');
    const icon = el('div', 'state-icon', '!');
    const title = el('h3', '', t('community.error.title'));
    const text = el('p', '', t('community.error.text'));
    const button = el('button', 'secondary-button', t('community.retry'));
    button.type = 'button';
    button.addEventListener('click', loadMatches);
    box.append(icon, title, text, button);
    content.append(box);
  }

  async function openCommunityMatch(match, button, note) {
    if (button.dataset.loading === '1') return;
    window.unlockViewerAudio?.();
    const label = button.querySelector('.match-open-label');
    button.dataset.loading = '1';
    button.disabled = true;
    button.classList.add('loading');
    if (label) label.textContent = t('community.opening');
    note.textContent = '';
    try {
      const response = await fetch(`/api/community/matches/${encodeURIComponent(match.id)}`, {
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
    } catch (error) {
      if (error?.userKey) note.textContent = t(error.userKey);
      else note.textContent = localizeError(error, 'community.error.open');
    } finally {
      delete button.dataset.loading;
      button.disabled = false;
      button.classList.remove('loading');
      if (label) label.textContent = t('community.open');
    }
  }

  function buildCard(match, index) {
    const card = el('article', 'match-card community-card');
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
    red.append(el('small', '', I18N.teamName('red', match)), el('b', '', String(match.redScore ?? 0)));
    const vs = el('span', 'match-vs', 'VS');
    const blue = el('div', 'match-team blue');
    blue.append(el('small', '', I18N.teamName('blue', match)), el('b', '', String(match.blueScore ?? 0)));
    score.append(red, vs, blue);

    const meta = el('div', 'match-meta');
    const author = el('div', 'match-meta-item');
    author.append(el('small', '', t('community.author')), el('b', '', match.author || t('community.guest')));
    const rating = el('div', 'match-meta-item gold');
    rating.append(el('small', '', t('matches.rating')), el('b', '', match.mvpRating != null ? Number(match.mvpRating).toFixed(1) : '—'));
    const duration = el('div', 'match-meta-item');
    duration.append(el('small', '', t('matches.duration')), el('b', '', formatDuration(match.duration)));
    const goals = el('div', 'match-meta-item');
    goals.append(el('small', '', t('matches.goals')), el('b', '', String(match.goals ?? 0)));
    meta.append(author, rating, duration, goals);

    const note = el('p', 'match-action-note');
    note.setAttribute('role', 'status');
    const action = el('button', 'match-open');
    action.type = 'button';
    action.append(
      el('span', 'match-play', '▶'),
      el('span', 'match-open-label', t('community.open'))
    );
    action.addEventListener('click', () => openCommunityMatch(match, action, note));

    card.append(head, score, meta, action, note);
    return card;
  }

  function renderMatches(matches) {
    view = { type: 'matches', matches };
    subtitle.textContent = t('community.loaded.subtitle');
    content.replaceChildren();
    const toolbar = el('div', 'matches-toolbar');
    const count = el('div', 'matches-count');
    count.append(
      el('b', '', String(matches.length).padStart(2, '0')),
      el('span', '', matches.length === 1 ? t('community.count.one') : t('community.count.many'))
    );
    toolbar.append(count);
    content.append(toolbar);

    const grid = el('div', 'matches-grid');
    matches.forEach((match, index) => grid.append(buildCard(match, index)));
    content.append(grid);
  }

  function refreshView() {
    if (view.type === 'empty') return renderEmpty();
    if (view.type === 'error') return renderError();
    if (view.type === 'matches') return renderMatches(view.matches);
    return renderLoading();
  }

  async function loadMatches() {
    const id = ++requestId;
    renderLoading();
    try {
      const response = await fetch('/api/community/matches', {
        credentials: 'same-origin',
        headers: { Accept: 'application/json' }
      });
      if (id !== requestId) return;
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

  document.addEventListener('vivet:community-changed', loadMatches);
  document.addEventListener('vivet:language', refreshView);

  renderLoading();
  if (!document.querySelector('meta[name="vivet-share"]')) loadMatches();
})();
