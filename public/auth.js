(() => {
  window.VIVET_AUTH = window.VIVET_AUTH || { ready: false, user: null };
  const modal = document.getElementById('authModal');
  const accountBtn = document.getElementById('accountBtn');
  const accountUser = document.getElementById('accountUser');
  const accountUsername = document.getElementById('accountUsername');
  const accountAvatar = document.getElementById('accountAvatar');
  const logoutBtn = document.getElementById('logoutBtn');
  const featureSection = document.getElementById('features');
  if (!modal || !accountBtn || !accountUser || !logoutBtn) return;

  const I18N = window.VIVET_I18N;
  const t = (key, vars) => I18N.t(key, vars);
  const form = document.getElementById('authForm');
  const usernameInput = document.getElementById('authUsername');
  const passwordInput = document.getElementById('authPassword');
  const confirmGroup = document.getElementById('confirmPasswordGroup');
  const confirmInput = document.getElementById('authConfirmPassword');
  const message = document.getElementById('authMessage');
  const submitBtn = document.getElementById('authSubmit');
  const loginTab = document.getElementById('loginTab');
  const registerTab = document.getElementById('registerTab');
  const title = document.getElementById('authTitle');
  const subtitle = document.getElementById('authSubtitle');
  const closeBtn = document.getElementById('closeAuth');

  const USERNAME_RE = /^[\p{L}\p{N}][\p{L}\p{N}._ -]{2,23}$/u;
  let mode = 'login';
  let busy = false;
  let messageState = null;

  function renderMessageState() {
    if (!messageState) {
      message.textContent = '';
      message.style.color = '';
      return;
    }
    let text = '';
    if (messageState.apiMessage !== undefined || messageState.apiCode) {
      text = I18N.apiError({ error: messageState.apiCode, message: messageState.apiMessage }, messageState.fallback || 'auth.errorGeneric');
    } else if (messageState.key) {
      text = t(messageState.key, messageState.vars);
    } else {
      text = messageState.text || '';
    }
    message.textContent = text;
    message.style.color = messageState.success ? '#63dba7' : '';
  }

  function showMessage(text, success = false) {
    messageState = text ? { text, success } : null;
    renderMessageState();
  }

  function showMessageKey(key, success = false, vars) {
    messageState = { key, success, vars };
    renderMessageState();
  }

  function showApiError(error) {
    messageState = {
      apiCode: error?.apiCode,
      apiMessage: error?.apiMessage,
      fallback: 'auth.errorGeneric'
    };
    renderMessageState();
  }

  function syncCopy() {
    const isLogin = mode === 'login';
    loginTab.classList.toggle('active', isLogin);
    registerTab.classList.toggle('active', !isLogin);
    loginTab.textContent = t('auth.loginTab');
    registerTab.textContent = t('auth.registerTab');
    title.textContent = t(isLogin ? 'auth.loginTitle' : 'auth.registerTitle');
    subtitle.textContent = t(isLogin ? 'auth.loginSubtitle' : 'auth.registerSubtitle');
    submitBtn.textContent = busy ? t('auth.loading') : t(isLogin ? 'auth.loginSubmit' : 'auth.registerSubmit');
    renderMessageState();
  }

  function setMode(next) {
    mode = next;
    const isLogin = mode === 'login';
    syncCopy();
    passwordInput.autocomplete = isLogin ? 'current-password' : 'new-password';
    confirmInput.autocomplete = 'new-password';
    confirmGroup.classList.toggle('hidden', isLogin);
    confirmInput.required = !isLogin;
    passwordInput.value = '';
    confirmInput.value = '';
    showMessage('');
  }

  function setUser(user) {
    window.VIVET_AUTH = { ready: true, user: user || null };
    if (user) {
      accountBtn.classList.add('hidden');
      accountUser.classList.remove('hidden');
      accountUsername.textContent = user.username;
      accountUsername.title = user.username;
      if (accountAvatar) accountAvatar.textContent = user.username.trim().charAt(0).toUpperCase() || 'V';
    } else {
      accountBtn.classList.remove('hidden');
      accountUser.classList.add('hidden');
      accountUsername.textContent = '';
      accountUsername.title = '';
    }
    // El contenido de la página es para visitantes; los miembros ya usan la app.
    featureSection?.classList.toggle('hidden', Boolean(user));
    document.dispatchEvent(new CustomEvent('vivet:auth', { detail: { user: user || null } }));
  }

  function openModal(initialMode = 'login') {
    form.reset();
    setMode(initialMode);
    modal.classList.remove('hidden');
    document.body.style.overflow = 'hidden';
    setTimeout(() => usernameInput.focus(), 50);
  }

  function closeModal() {
    modal.classList.add('hidden');
    document.body.style.overflow = '';
    showMessage('');
  }

  async function request(path, options = {}) {
    let response;
    try {
      response = await fetch(path, {
        credentials: 'same-origin',
        ...options,
        headers: options.body ? { 'Content-Type': 'application/json' } : undefined
      });
    } catch {
      throw Object.assign(new Error('connection failed'), { userKey: 'auth.errorConnection' });
    }
    let data = null;
    try {
      data = await response.json();
    } catch {
      // Respuesta sin JSON.
    }
    if (!response.ok) {
      throw Object.assign(new Error(data?.message || 'request failed'), {
        apiCode: data?.error,
        apiMessage: data?.message
      });
    }
    return data || {};
  }

  accountBtn.addEventListener('click', () => openModal('login'));
  loginTab.addEventListener('click', () => setMode('login'));
  registerTab.addEventListener('click', () => setMode('register'));
  closeBtn.addEventListener('click', closeModal);
  modal.addEventListener('click', event => {
    if (event.target === modal) closeModal();
  });
  document.addEventListener('keydown', event => {
    if (event.key === 'Escape' && !modal.classList.contains('hidden')) closeModal();
  });

  form.addEventListener('submit', async event => {
    event.preventDefault();
    if (busy) return;

    const username = usernameInput.value.normalize('NFC').trim().replace(/\s+/g, ' ');
    const password = passwordInput.value;
    if (!USERNAME_RE.test(username)) {
      return showMessageKey('auth.errorUsername');
    }
    if (password.length < 8) return showMessageKey('auth.errorPassword');
    if (mode === 'register' && password !== confirmInput.value) {
      return showMessageKey('auth.errorMismatch');
    }

    busy = true;
    submitBtn.disabled = true;
    syncCopy();
    showMessage('');
    try {
      const data = await request(`/api/auth/${mode === 'login' ? 'login' : 'register'}`, {
        method: 'POST',
        body: JSON.stringify({ username, password })
      });
      setUser(data.user);
      form.reset();
      closeModal();
    } catch (error) {
      if (error?.userKey) showMessageKey(error.userKey);
      else showApiError(error);
    } finally {
      busy = false;
      submitBtn.disabled = false;
      syncCopy();
    }
  });

  logoutBtn.addEventListener('click', async () => {
    logoutBtn.disabled = true;
    try {
      await request('/api/auth/logout', { method: 'POST' });
      setUser(null);
    } catch {
      // Si el servidor no responde, se mantiene la sesión visible.
    } finally {
      logoutBtn.disabled = false;
    }
  });

  document.addEventListener('vivet:language', syncCopy);

  // Recupera la sesión al recargar la página.
  request('/api/auth/me')
    .then(data => setUser(data.user || null))
    .catch(() => {});
})();
