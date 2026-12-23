
const n = v => Math.round(v * 10) / 10;
const p3 = v => Number.isFinite(Number(v)) ? Math.round(Number(v) * 1000) / 1000 : 0;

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

function readStadium(s, room) {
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
    // Los segmentos visibles conservan su formato de dibujo y añaden los
    // grupos de colisión al final. Las colisiones usan también los invisibles.
    segments: (s.U || [])
      .filter(g => g.Za)
      .map(g => [
        g.W.a.x,
        g.W.a.y,
        g.ca.a.x,
        g.ca.a.y,
        Number.isFinite(g.vb) ? g.vb : 0,
        hex(g.R) || '#000000',
        Number(g.h) || 0,
        Number(g.v) || 0,
        p3(g.m)
      ]),
    collisionSegments: (s.U || []).map(g => [
      g.W.a.x,
      g.W.a.y,
      g.ca.a.x,
      g.ca.a.y,
      Number.isFinite(g.vb) ? g.vb : 0,
      Number(g.h) || 0,
      Number(g.v) || 0,
      p3(g.m)
    ]),
    vertices: (s.J || []).map(v => [
      Number(v.a?.x) || 0,
      Number(v.a?.y) || 0,
      p3(v.m),
      Number(v.h) || 0,
      Number(v.v) || 0
    ]),
    planes: (s.qa || []).map(plane => [
      plane.wa?.x,
      plane.wa?.y,
      plane.Ua,
      p3(plane.m),
      Number(plane.h) || 0,
      Number(plane.v) || 0
    ]),
    // Física de jugador del estadio. La patada y la aceleración son datos del
    // mapa, no del jugador; sin ellos la extrapolación no puede seguir el
    // movimiento real cuando se mantiene pulsada la tecla de chutar.
    playerPhysics: {
      bCoef: p3(s.ge?.m ?? 0.5),
      invMass: p3(s.ge?.aa ?? 0.5),
      damping: p3(s.ge?.Ca ?? 0.96),
      acceleration: p3(s.ge?.Ce ?? 0.1),
      kickingAcceleration: p3(s.ge?.Te ?? 0.07),
      kickingDamping: p3(s.ge?.Ue ?? 0.96),
      kickStrength: p3(s.ge?.Re ?? 5),
      kickback: p3(s.ge?.Se ?? 0),
      radius: p3(s.ge?.Z ?? 15),
      kickRate: p3(room?.ce ?? 0),
      kickCooldown: p3(room?.yd ?? 0),
      kickDelayStep: p3(room?.Zc ?? 0)
    }
  };
}

export function createRecorder(every = 2) {
  const stadiums = [];
  const seen = new Map();
  const frames = [];
  const names = {};
  const chat = [];
  const sounds = [];
  const roomEvents = [];
  const knownPlayers = new Map();

  function rememberPlayers(room) {
    for (const player of Array.isArray(room?.I) ? room.I : []) {
      if (Number.isFinite(Number(player?.V))) {
        knownPlayers.set(Number(player.V), {
          id: Number(player.V),
          name: typeof player.w === 'string' ? player.w : (knownPlayers.get(Number(player.V))?.name || ''),
          team: Number(player.ea?.$) || 0
        });
      }
    }
  }

  function playerName(room, id) {
    const current = Array.isArray(room?.I) ? room.I.find(p => Number(p?.V) === Number(id)) : null;
    if (typeof current?.w === 'string' && current.w) return current.w;
    return knownPlayers.get(Number(id))?.name || '';
  }

  let previousBall = null;
  let previousTick = -1;
  let lastHitTick = -100;
  let previousScore = null;

  return {
    data: { every, stadiums, frames, names, chat, sounds, roomEvents },

    onEvent(event, tick, room) {
      if (!event) return;
      const type = Number.isFinite(Number(tick)) ? Number(tick) : 0;

      if (typeof event.Tc === 'string') {
        const player = room?.I?.find(p => p.V === event.P);
        const parsed = parseChatMessage(event.Tc, player, room);
        const eventColor = typeof event.color === 'string' ? event.color : hex(event.color);
        chat.push({
          tick: type,
          ...parsed,
          name: parsed.name || player?.w || 'Sistema',
          color: parsed.color || eventColor || '#ffffff'
        });
        return;
      }

      rememberPlayers(room);

      // Entrada de jugador (oa). Los eventos de HaxBall se aplican antes de
      // llegar al recolector, así que el jugador ya está en room.I.
      if (typeof event.name === 'string' && Number.isFinite(Number(event.V))
          && event.fd === undefined && event.Md === undefined) {
        const id = Number(event.V);
        knownPlayers.set(id, {
          id,
          name: event.name,
          team: Number(room?.I?.find(p => Number(p?.V) === id)?.ea?.$) || 0
        });
        roomEvents.push({ tick: type, kind: 'join', playerId: id, name: event.name });
        return;
      }

      // Salida, expulsión o baneo (Y): V es el jugador afectado, P quien lo
      // ejecuta, fd el motivo y Qg indica si además queda baneado.
      if (Number.isFinite(Number(event.V)) && (event.fd !== undefined || event.Qg !== undefined)) {
        const id = Number(event.V);
        const banned = Boolean(event.Qg);
        const reason = typeof event.fd === 'string' ? event.fd : '';
        const actorId = Number.isFinite(Number(event.P)) ? Number(event.P) : null;
        roomEvents.push({
          tick: type,
          kind: banned ? 'ban' : (reason ? 'kick' : 'quit'),
          playerId: id,
          name: playerName(room, id),
          actorId,
          actorName: actorId !== null ? playerName(room, actorId) : '',
          reason
        });
        rememberPlayers(room);
        return;
      }

      // Cambio de administrador del jugador (ta) o propietario (sa).
      if (event.Yg !== undefined && event.P !== undefined) {
        const id = Number(event.P);
        roomEvents.push({
          tick: type,
          kind: 'admin',
          action: event.Yg ? 'grant' : 'remove',
          playerId: id,
          name: playerName(room, id),
          actorId: null,
          actorName: ''
        });
        return;
      }
      if (event.Xg !== undefined && event.Md !== undefined) {
        const id = Number(event.Md);
        roomEvents.push({
          tick: type,
          kind: 'admin',
          action: 'owner',
          value: Boolean(event.Xg),
          playerId: id,
          name: playerName(room, id),
          actorId: Number.isFinite(Number(event.P)) ? Number(event.P) : null,
          actorName: playerName(room, event.P)
        });
        return;
      }

      // Cambio de equipo manual (S).
      if (event.jj !== undefined && event.Md !== undefined) {
        const id = Number(event.Md);
        const team = Number(event.jj?.$) || 0;
        roomEvents.push({
          tick: type,
          kind: 'team',
          playerId: id,
          name: playerName(room, id),
          team: team === 1 ? 'Red' : (team === 2 ? 'Blue' : 'Spectators'),
          actorId: Number.isFinite(Number(event.P)) ? Number(event.P) : null,
          actorName: playerName(room, event.P)
        });
        return;
      }

      // Pausa/reanudación de la sala (Oa).
      if (event.Bf !== undefined) {
        roomEvents.push({
          tick: type,
          kind: 'pause',
          paused: Boolean(event.Bf),
          actorId: Number.isFinite(Number(event.P)) ? Number(event.P) : null,
          actorName: playerName(room, event.P)
        });
      }
    },

    onTick(tick, room) {
      const game = room.K;
      if (!game) return;
      rememberPlayers(room);

      if (!seen.has(room.S)) {
        seen.set(room.S, stadiums.length);
        stadiums.push(readStadium(room.S, room));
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

        // Los índices 0-3 siguen siendo posición, radio y color. A partir de
        // 4 se añade la física real de HaxBall para extrapolar sin inventar
        // velocidades ni suponer masas. 9-12 son gravedad y grupos de choque.
        d: game.ta.F
          .filter(d => !own.has(d) && hex(d.R))
          .map(d => [
            n(d.a.x),
            n(d.a.y),
            d.Z,
            hex(d.R),
            p3(d.D?.x),
            p3(d.D?.y),
            p3(d.Ca),
            p3(d.m),
            p3(d.aa),
            Number(d.h) || 0,
            Number(d.v) || 0,
            p3(d.oa?.x),
            p3(d.oa?.y)
          ]),

        p: players.map(p => {
          names[p.V] = p.w;
          // El avatar se actualiza mientras el jugador siga en la sala y
          // `/avatar` cambie su imagen. El dorsal queda como respaldo visual.
          return [
            p.V,
            n(p.H.a.x),
            n(p.H.a.y),
            p.ea?.$ || 0,
            p.H.Z,
            p3(p.H.D?.x),
            p3(p.H.D?.y),
            p3(p.H.Ca),
            p3(p.H.m),
            p3(p.H.aa),
            typeof p.Xb === 'string' ? p.Xb : '',
            typeof p.Jd === 'string' ? p.Jd : '',
            Number(p.Jb) || 0,
            Number(p.H.h) || 0,
            Number(p.H.v) || 0,
            p3(p.H.oa?.x),
            p3(p.H.oa?.y),
            // 18-21: máscara de entrada, intención de chutar y estado de
            // recarga. Con esto la extrapolación reproduce la patada real
            // en lugar de empujar la pelota solo con la colisión del disco.
            Number(p.ob) || 0,
            p.Wb ? 1 : 0,
            Number(p.Sc) || 0,
            Number(p.yc) || 0
          ];
        })
      });
    }
  };
}
