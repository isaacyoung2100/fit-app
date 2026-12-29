(() => {
  const D = 864e5, t0 = new Date(); t0.setHours(19, 5, 0, 0); const base = t0.getTime();
  state.program = presetProgram('3'); const p = state.program;
  const W = { 'leg-press': [60, 5], 'goblet-squat': [10, 1], 'chest-press': [20, 1.25], 'cable-row': [25, 1.25], crunch: [0, 0], rdl: [12, 1], 'lat-pulldown': [27.5, 1.25], 'db-shoulder-press': [6, .5], 'db-curl': [5, .5], 'hip-thrust': [40, 5], 'db-incline-press': [8, .5], 'lateral-raise': [3, .25], 'cable-triceps': [12.5, 1.25] };
  const out = []; const n = 27;
  for (let k = 0; k < n; k++) {
    const d = p.days[k % 3], wk = Math.floor(k / 3), ago = Math.round((n - k) * 7 / 3);
    const at = base - ago * D;
    out.push({ id: 'd' + k, dayId: d.id, dayName: d.name, programId: p.id, unit: 'kg', startedAt: at, endedAt: at + 41 * 6e4, note: '', mood: null,
      items: d.items.map(([id, s, r]) => { const [w, st] = W[id]; const q = st < 1 ? .5 : 1.25; const v = Math.round((w + st * (wk - (wk > 4 ? 1 : 0))) / q) * q;
        return { exId: id, target: r, sets: Array.from({ length: s }, (_, i) => ({ w: v, r: i === s - 1 && k % 4 === 1 ? r - 1 : r })) }; }) });
  }
  state.sessions = out;
  state.diet = cleanDiet({ settings: setupGoals({ sex: 'f', age: 27, cm: 163, kg: 58, goal: 'cut' }).settings,
    weights: { [ymd(base - D)]: 57.6 }, meals: [
      { id: 'm1', date: ymd(base), meal: '早餐', name: '鮪魚蛋吐司、無糖豆漿', kcal: 420, p: 27, c: 43, f: 15, note: '', at: 1 },
      { id: 'm2', date: ymd(base), meal: '午餐', name: '雞胸健康餐盒', kcal: 560, p: 42, c: 62, f: 15, note: '', at: 2 },
      { id: 'm3', date: ymd(base), meal: '點心', name: '希臘優格、香蕉', kcal: 210, p: 14, c: 30, f: 4, note: '', at: 3 }] });
  state.features.diet = true; saveState(); render();
})()