
// Guarda posiciones, jugadores y mensajes originales de la repetición.

const n = v => Math.round(v * 10) / 10;

const hex = c =>
  c >= 0
    ? '#' + (c >>> 0).toString(16).padStart(6, '0').slice(-6)
    : null;

function readStadium(s) {
  return {
    w: s.Td || s.$b,
    h: s.Sd || s.qc,
    width: s.$b,
    height: s.qc,
    r: s.kd || 0,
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

export function createRecorder(every = 4) {
  const stadiums = [];
  const seen = new Map();
  const frames = [];
  const names = {};
  const chat = [];

  return {
    data: { every, stadiums, frames, names, chat },

    onEvent(event, tick, room) {
      if (!event || typeof event.Tc !== 'string') return;

      const player = room?.I?.find(p => p.V === event.P);

      chat.push({
        tick,
        text: event.Tc,
        name: player?.w || 'Jugador',
        color: hex(event.color) || '#ffffff',
        style: event.style || 0
      });
    },

    onTick(tick, room) {
      const game = room.K;
      if (tick % every || !game) return;

      if (!seen.has(room.S)) {
        seen.set(room.S, stadiums.length);
        stadiums.push(readStadium(room.S));
      }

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
