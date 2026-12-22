
const n = v => Math.round(v * 10) / 10;

const CHAT_LINE_RE = /^\[([^\]\r\n]{1,24})\]\s+(.+?)\s+\((@[^)\s]+)\)\s+\[(\d+)\]:\s*([\s\S]*)$/;
const CHANNEL_TEAM = new Map([
  ['rojo', 1], ['red', 1], ['azul', 2], ['blue', 2]
]);
const SPANISH_ROLE_KEYS = new Map([
  ['owner', 'owner'], ['admin', 'admin'], ['mod', 'mod'], ['moderator', 'mod'],
  ['host', 'host'], ['spec', 'spec'], ['spectator', 'spec'], ['rojo', 'red'],
  ['red', 'red'], ['azul', 'blue'], ['blue', 'blue']
]);

function teamFromText(text) {
  if (/\b(azul|blue)\b/i.test(text)) return 2;
  if (/\b(rojo|red)\b/i.test(text)) return 1;
  return null;
}

function readableRole(role) {
  const normalized = String(role || '').trim();
  if (!normalized) return '';
  const key = normalized.toLowerCase();
  if (!SPANISH_ROLE_KEYS.has(key)) return normalized.slice(0, 16);
  return SPANISH_ROLE_KEYS.get(key);
}

function parseChatMessage(text, player, room) {
  const raw = String(text || '').replace(/\r/g, '');
  const playerMessage = raw.match(CHAT_LINE_RE);
  if (playerMessage) {
    const [, role, playerName, handle, number, message] = playerMessage;
    const matchedPlayer = room?.I?.find(p => p?.w === playerName) || player;
    const team = CHANNEL_TEAM.get(role.trim().toLowerCase())
      || Number(matchedPlayer?.ea?.$) || null;
    return {
      kind: 'player',
      role: readableRole(role),
      channel: role.trim(),
      name: playerName,
      playerName,
      handle,
      playerNumber: Number(number) || null,
      message,
      team: team || null,
      text: raw,
      color: hex(matchedPlayer?.color) || null
    };
  }

  const kind = /(^|\s)(auto)?gol(\s|$|\.|:)/i.test(raw) || /(^|\s)(own\s+goal|goal)(\s|$|\.|:)/i.test(raw)
    ? 'goal'
    : /^\[?\s*(pausa|pause)\b/i.test(raw) ? 'pause'
      : /^(pausado|reanudado|paused|resumed|verificado|verified|el equipo .* gan|rec finalizada|resumen del partido|match summary)/i.test(raw)
        ? 'system'
        : 'info';
  return {
    kind,
    role: '',
    channel: '',
    name: '',
    playerName: '',
    handle: '',
    playerNumber: null,
    message: raw,
    team: teamFromText(raw),
    text: raw,
    color: null
  };
}

const hex = c =>
  c >= 0
    ? '#' + (c >>> 0).toString(16).padStart(6, '0').slice(-6)
    : null;

function readStadium(s) {
  const bgWidth = Number(s.Td) > 0 ? Number(s.Td) : Number(s.$b) || 0;
  const bgHeight = Number(s.Sd) > 0 ? Number(s.Sd) : Number(s.qc) || 0;
  return {
    // Nombre del mapa: el visor lo usa para saber si es x4 o inferior y, por
    // tanto, si puede activar la cámara táctica.
    name: s.w || '',
    w: s.Td || s.$b,
    h: s.Sd || s.qc,
    width: s.$b,
    height: s.qc,
    r: s.kd || 0,
    // Metadatos del fondo real del mapa (HaxBall los dibuja con este color,
    // textura y geometría; no son decoración del visor).
    bg: {
      type: s.ld === 1 ? 'grass' : s.ld === 2 ? 'hockey' : 'none',
      width: bgWidth,
      height: bgHeight,
      color: hex(s.jd) || '#718c5a',
      kickOffRadius: Number(s.kd) || 0,
      cornerRadius: Number(s.Uc) || 0,
      goalLine: Number(s.Fe) || 0
    },
    segments: (s.U || [])
      .filter(g => g.Za)
      .map(g => [
        g.W.a.x,
        g.W.a.y,
        g.ca.a.x,
        g.ca.a.y,
        Number.isFinite(g.vb) ? g.vb : 0,
        hex(g.R) || '#000000'
      ])
  };
}

export function createRecorder(every = 2) {
  const stadiums = [];
  const seen = new Map();
  const frames = [];
  const names = {};
  const chat = [];
  const sounds = [];

  let previousBall = null;
  let previousTick = -1;
  let lastHitTick = -100;
  let previousScore = null;

  return {
    data: { every, stadiums, frames, names, chat, sounds },

    onEvent(event, tick, room) {
      if (!event || typeof event.Tc !== 'string') return;

      const player = room?.I?.find(p => p.V === event.P);
      const parsed = parseChatMessage(event.Tc, player, room);
      const eventColor = typeof event.color === 'string' ? event.color : hex(event.color);
      chat.push({
        tick,
        ...parsed,
        name: parsed.name || player?.w || 'Sistema',
        color: parsed.color || eventColor || '#ffffff'
      });
    },

    onTick(tick, room) {
      const game = room.K;
      if (!game) return;

      if (!seen.has(room.S)) {
        seen.set(room.S, stadiums.length);
        stadiums.push(readStadium(room.S));
      }

      const ball = game.ta.F[0];

      // El marcador de la sala es la fuente fiable: un gol incrementa Red o
      // Blue exactamente una vez, aunque la pelota rebote dentro de la red.
      const redScore = Number(game.Pb);
      const blueScore = Number(game.Kb);
      if (Number.isFinite(redScore) && Number.isFinite(blueScore)) {
        if (previousScore) {
          if (redScore > previousScore.red) {
            for (let goals = previousScore.red; goals < redScore; goals++) {
              sounds.push({ tick, type: 'goal', team: 'Red' });
            }
          }
          if (blueScore > previousScore.blue) {
            for (let goals = previousScore.blue; goals < blueScore; goals++) {
              sounds.push({ tick, type: 'goal', team: 'Blue' });
            }
          }
        }
        previousScore = { red: redScore, blue: blueScore };
      }

      if (ball?.a) {
        const currentBall = {
          x: ball.a.x,
          y: ball.a.y
        };

        if (previousBall && previousTick === tick - 1) {
          const vx = currentBall.x - previousBall.x;
          const vy = currentBall.y - previousBall.y;

          const oldVx = previousBall.vx || 0;
          const oldVy = previousBall.vy || 0;

          const impulse = Math.hypot(vx - oldVx, vy - oldVy);

          // Detecta cambios bruscos de velocidad de la pelota, pero solo si
          // hay un jugador cerca: así no suenan los rebotes contra la pared.
          const nearPlayer = (point) => room.I.some(p => p.H?.a &&
            Math.hypot(p.H.a.x - point.x, p.H.a.y - point.y) <= p.H.Z + (ball.Z || 0) + 22);
          if (impulse > 2.8 && nearPlayer(currentBall) && nearPlayer(previousBall) && tick - lastHitTick > 6) {
            sounds.push({ tick, type: 'hit' });
            lastHitTick = tick;
          }
        }

        currentBall.vx = previousBall
          ? currentBall.x - previousBall.x
          : 0;

        currentBall.vy = previousBall
          ? currentBall.y - previousBall.y
          : 0;

        previousBall = currentBall;
        previousTick = tick;
      }

      if (tick % every !== 0) return;

      const players = room.I.filter(p => p.H);
      const own = new Set(players.map(p => p.H));

      frames.push({
        tick,
        s: seen.get(room.S),

        d: game.ta.F
          .filter(d => !own.has(d) && hex(d.R))
          .map(d => [
            n(d.a.x),
            n(d.a.y),
            d.Z,
            hex(d.R)
          ]),

        p: players.map(p => {
          names[p.V] = p.w;

          return [
            p.V,
            n(p.H.a.x),
            n(p.H.a.y),
            p.ea?.$ || 0,
            p.H.Z
          ];
        })
      });
    }
  };
}
