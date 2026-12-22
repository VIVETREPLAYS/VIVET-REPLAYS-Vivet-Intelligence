
(() => {
  const $ = id => document.getElementById(id);
  const canvas = $('pitchCanvas');
  const ctx = canvas.getContext('2d');

  let data = null;
  let pos = 0;
  let playing = false;
  let last = 0;
  let audio = null;
  let lastSoundFrame = -1;

  // AUDIO
  async function unlockAudio() {
    try {
      if (!audio) {
        const AudioContext = window.AudioContext || window.webkitAudioContext;
        if (!AudioContext) return false;
        audio = new AudioContext();
      }

      if (audio.state === 'suspended') {
        await audio.resume();
      }

      return audio.state === 'running';
    } catch (error) {
      console.error('Error de audio:', error);
      return false;
    }
  }

  // Efecto corto de impacto.
  function playSound(type) {
    if (!audio || audio.state !== 'running') return;

    const oscillator = audio.createOscillator();
    const gain = audio.createGain();

    const now = audio.currentTime;

    if (type === 'hit') {
      oscillator.type = 'triangle';
      oscillator.frequency.setValueAtTime(120, now);
      oscillator.frequency.exponentialRampToValueAtTime(65, now + 0.07);

      gain.gain.setValueAtTime(0.11, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.08);
    }

    if (type === 'goal') {
      oscillator.type = 'triangle';
      oscillator.frequency.setValueAtTime(85, now);
      oscillator.frequency.exponentialRampToValueAtTime(40, now + 0.22);

      gain.gain.setValueAtTime(0.16, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.25);
    }

    oscillator.connect(gain);
    gain.connect(audio.destination);

    oscillator.start(now);
    oscillator.stop(now + (type === 'goal' ? 0.25 : 0.08));
  }

  // REPRODUCIR EVENTOS REGISTRADOS
  function detectSounds(index) {
    if (!audio || audio.state !== 'running') return;
    if (!data?.sounds || index <= lastSoundFrame || index < 1) return;

    lastSoundFrame = index;

    const previous = data.frames[index - 1];
    const current = data.frames[index];

    if (!previous || !current) return;

    const previousTick = previous.tick ?? (index - 1) * data.every;
    const currentTick = current.tick ?? index * data.every;

    for (const event of data.sounds) {
      if (
        event.tick > previousTick &&
        event.tick <= currentTick
      ) {
        if (event.type === 'hit') {
          playSound('hit');
        }

        if (event.type === 'goal') {
          playSound('goal');
        }
      }
    }
  }

  // CHAT
  function updateChat(tick) {
    const chatBox = $('viewerChat');
    if (!chatBox || !data) return;

    const messages = (data.chat || [])
      .filter(message => message.tick <= tick)
      .slice(-8);

    chatBox.replaceChildren();

    for (const message of messages) {
      const line = document.createElement('div');
      line.className = 'viewer-chat-message';

      const name = document.createElement('strong');
      name.textContent = (message.name || 'Jugador') + ': ';
      name.style.color = message.color || '#ffffff';

      const content = document.createElement('span');
      content.textContent = message.text || '';

      line.append(name, content);
      chatBox.appendChild(line);
    }

    chatBox.scrollTop = chatBox.scrollHeight;
  }

  // DIBUJAR PELOTA, CANCHA Y JUGADORES
  function circle(x, y, r, fill) {
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fillStyle = fill;
    ctx.fill();
    ctx.stroke();
  }

  function draw() {
    if (!data?.frames?.length) return;

    const i = Math.min(Math.floor(pos), data.frames.length - 1);
    const f = data.frames[i];
    const next = data.frames[i + 1] || f;
    const t = pos - i;
    const st = data.stadiums[f.s];

    const W = st.width * 2 || 840;
    const H = st.height * 2 || 400;

    if (canvas.width !== W * 2) {
      canvas.width = W * 2;
      canvas.height = H * 2;
    }

    ctx.setTransform(2, 0, 0, 2, W, H);
    ctx.fillStyle = '#718c5a';
    ctx.fillRect(-W / 2, -H / 2, W, H);

    ctx.lineWidth = 3;
    ctx.strokeStyle = '#c7e6bd';
    ctx.strokeRect(-st.w, -st.h, st.w * 2, st.h * 2);

    ctx.beginPath();
    ctx.moveTo(0, -st.h);
    ctx.lineTo(0, st.h);
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(0, 0, st.r, 0, Math.PI * 2);
    ctx.stroke();

    for (const [x0, y0, x1, y1, c, color] of st.segments) {
      ctx.strokeStyle = color;
      ctx.beginPath();

      if (!c) {
        ctx.moveTo(x0, y0);
        ctx.lineTo(x1, y1);
      } else {
        const bx = (x1 - x0) / 2;
        const by = (y1 - y0) / 2;
        const cx = x0 + bx - by * c;
        const cy = y0 + by + bx * c;

        ctx.arc(
          cx,
          cy,
          Math.hypot(x0 - cx, y0 - cy),
          Math.atan2(y0 - cy, x0 - cx),
          Math.atan2(y1 - cy, x1 - cx)
        );
      }

      ctx.stroke();
    }

    const mix = (a, b) =>
      next.s === f.s && Math.abs(b - a) < 60
        ? a + (b - a) * t
        : a;

    ctx.strokeStyle = '#000';
    ctx.lineWidth = 2;

    f.d.forEach(([x, y, r, color], k) => {
      const q = next.d[k] || [x, y];
      circle(mix(x, q[0]), mix(y, q[1]), r, color);
    });

    const after = new Map(next.p.map(p => [p[0], p]));

    ctx.textAlign = 'center';
    ctx.font = '12px sans-serif';

    for (const [id, x, y, team, r] of f.p) {
      const q = after.get(id) || [id, x, y];
      const px = mix(x, q[1]);
      const py = mix(y, q[2]);

      circle(
        px,
        py,
        r,
        team === 1 ? '#e56e56' : '#5689e5'
      );

      ctx.fillStyle = '#fff';
      ctx.fillText(data.names[id] || '', px, py + r + 14);
    }

    const seconds = Math.floor(pos * data.every / 60);

    $('viewerTime').textContent =
      `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;

    $('viewerSeek').value = i;

    updateChat(f.tick ?? i * data.every);
  }

  // CONTROLES
  function setPlaying(value) {
    playing = value;
    $('viewerPlay').textContent = value ? 'Pausar' : 'Reproducir';
  }

  function loop(now) {
    if (playing && data) {
      const previousFrame = Math.floor(pos);

      pos +=
        Math.min(now - last, 100) /
        1000 * 60 / data.every *
        Number($('viewerSpeed').value);

      if (pos >= data.frames.length - 1) {
        pos = data.frames.length - 1;
        setPlaying(false);
      }

      const currentFrame = Math.floor(pos);

      for (
        let frame = Math.max(previousFrame + 1, lastSoundFrame + 1);
        frame <= currentFrame;
        frame++
      ) {
        detectSounds(frame);
      }

      draw();
    }

    last = now;
    requestAnimationFrame(loop);
  }

  $('viewerPlay').onclick = async () => {
    if (!data) return;

    await unlockAudio();

    if (pos >= data.frames.length - 1) {
      pos = 0;
      lastSoundFrame = -1;
    }

    setPlaying(!playing);
  };

  $('viewerSeek').oninput = e => {
    if (!data) return;

    pos = Number(e.target.value);
    lastSoundFrame = Math.floor(pos);
    draw();
  };

  // CARGAR REPETICIÓN
  window.loadViewer = viewer => {
    data = viewer?.frames?.length ? viewer : null;

    $('viewer').classList.toggle('hidden', !data);

    if (!data) return;

    pos = 0;
    lastSoundFrame = -1;

    $('viewerSeek').max = data.frames.length - 1;

    draw();
    setPlaying(true);
  };

  requestAnimationFrame(loop);
})();
