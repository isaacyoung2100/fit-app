
(() => {
  const days = prog().days; const now = Date.now(); let k = 0;
  state.sessions = [];
  for (let d = 34; d >= 1; d -= 2) {
    const day = days[k++ % days.length]; const t = now - d * 864e5;
    const grow = 1 + (34 - d) / 120;
    state.sessions.push({ id: 'x' + d, dayId: day.id, dayName: day.name, unit: 'kg', startedAt: t, endedAt: t + 42 * 60000,
      items: day.items.map(([id, n, r]) => ({ exId: id, unit: 'kg', target: r, sets: Array.from({ length: n }, () => ({ w: Math.round(20 * grow * 2) / 2, r })) })) });
  }
  saveState(); return state.sessions.length;
})()
