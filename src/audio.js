// Synthesized engine (Web Audio, no samples): lumpy 4-cylinder pulse, filtered saws, intake hiss.
// rpm is 0..1.1 (idle ~0.12, redline ~1). Must be started from a user gesture.

export function createAudio() {
  const ctx = new AudioContext();
  const master = ctx.createGain();
  master.gain.value = 0.32;
  master.connect(ctx.destination);

  // Engine voice: two detuned saws + a sub, through a soft-clip and a throttle-driven lowpass.
  const engineGain = ctx.createGain();
  engineGain.gain.value = 0;
  const lowpass = ctx.createBiquadFilter();
  lowpass.type = 'lowpass';
  lowpass.Q.value = 3;
  const shaper = ctx.createWaveShaper();
  const curve = new Float32Array(1024);
  for (let i = 0; i < curve.length; i++) {
    const x = (i / (curve.length - 1)) * 2 - 1;
    curve[i] = Math.tanh(x * 2.5);
  }
  shaper.curve = curve;
  // "Putt-putt": amplitude modulation at the firing rate makes it sound like cylinders, not a synth.
  const pulse = ctx.createGain();
  pulse.gain.value = 0.6;
  const pulseLfo = ctx.createOscillator();
  pulseLfo.type = 'square';
  const pulseDepth = ctx.createGain();
  pulseDepth.gain.value = 0.4;
  pulseLfo.connect(pulseDepth).connect(pulse.gain);

  const oscs = [
    { type: 'sawtooth', mul: 1, gain: 0.5, detune: -6 },
    { type: 'sawtooth', mul: 1, gain: 0.5, detune: 7 },
    { type: 'square', mul: 0.5, gain: 0.35, detune: 0 },
    { type: 'triangle', mul: 2, gain: 0.15, detune: 0 },
  ].map((o) => {
    const osc = ctx.createOscillator();
    osc.type = o.type;
    osc.detune.value = o.detune;
    const g = ctx.createGain();
    g.gain.value = o.gain;
    osc.connect(g).connect(shaper);
    return { osc, mul: o.mul };
  });
  shaper.connect(pulse).connect(lowpass).connect(engineGain).connect(master);

  // Intake / exhaust hiss: looped noise through a bandpass that follows rpm.
  const noiseBuf = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
  const nd = noiseBuf.getChannelData(0);
  for (let i = 0; i < nd.length; i++) nd[i] = Math.random() * 2 - 1;
  const noise = ctx.createBufferSource();
  noise.buffer = noiseBuf;
  noise.loop = true;
  const band = ctx.createBiquadFilter();
  band.type = 'bandpass';
  band.Q.value = 1.2;
  const hiss = ctx.createGain();
  hiss.gain.value = 0;
  noise.connect(band).connect(hiss).connect(master);

  const now = () => ctx.currentTime;
  [...oscs.map((o) => o.osc), pulseLfo, noise].forEach((n) => n.start());

  let rpm = 0.12, lastGear = 1, dip = 0, running = false, muted = false;

  function thud(strength = 1) {
    // Short low "bonk" for cargo hits, snapped straps and gear clunks.
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = 'sine';
    o.frequency.setValueAtTime(140 * (0.7 + Math.random() * 0.6), now());
    o.frequency.exponentialRampToValueAtTime(45, now() + 0.18);
    g.gain.setValueAtTime(0.5 * strength, now());
    g.gain.exponentialRampToValueAtTime(0.001, now() + 0.25);
    o.connect(g).connect(master);
    o.start();
    o.stop(now() + 0.3);
  }

  const tires = createTires(ctx, master);

  return {
    tires,
    // Called every frame. state = sim.state, throttle = raw input (0..1), dt in seconds.
    update(state, throttle, dt, active) {
      if (ctx.state === 'suspended') ctx.resume();
      running = active;
      if (state.gear !== lastGear) {
        if (state.gear > lastGear) dip = 0.18; // clutch in: revs fall, then pick up again
        lastGear = state.gear;
        thud(0.25);
      }
      dip = Math.max(0, dip - dt);
      const free = Math.abs(state.speed) < 1 ? 0.12 + throttle * 0.35 : 0; // revving while stopped
      const target = dip > 0 ? Math.min(state.rpm, 0.3) : Math.max(state.rpm, free, 0.12);
      const rate = target > rpm ? 3.5 : 7; // revs climb slower than they fall
      rpm += (target - rpm) * Math.min(1, dt * rate);
      const firing = 22 + rpm * 120; // Hz: ~800 rpm idle to ~5500 rpm, 4-cylinder firing rate
      const t = now();
      oscs.forEach(({ osc, mul }) => osc.frequency.setTargetAtTime(firing * mul, t, 0.03));
      pulseLfo.frequency.setTargetAtTime(firing / 2, t, 0.03);
      const load = dip > 0 ? 0.2 : throttle;
      lowpass.frequency.setTargetAtTime(250 + rpm * 900 + load * 1400, t, 0.05);
      engineGain.gain.setTargetAtTime(running && !muted ? 0.32 + load * 0.35 : 0, t, 0.08);
      band.frequency.setTargetAtTime(500 + rpm * 2200, t, 0.05);
      hiss.gain.setTargetAtTime(running && !muted ? 0.02 + load * 0.06 * rpm : 0, t, 0.08);
    },
    thud: (s) => !muted && thud(s),
    toggleMute() {
      muted = !muted;
      master.gain.setTargetAtTime(muted ? 0 : 0.32, now(), 0.05);
      return muted;
    },
  };
}

// ---------- Tire / road sounds ----------
// Each surface is a procedurally generated 2 s loop whose playbackRate follows speed, so grain density
// and pitch rise together like the real thing. Asphalt adds the tonal lug "hum": block-passing frequency
// = speed / lug pitch (14 lugs on a 2.26 m circumference = one block every ~0.16 m).

function makeBuffer(ctx, seconds, fill) {
  const buf = ctx.createBuffer(1, Math.floor(ctx.sampleRate * seconds), ctx.sampleRate);
  fill(buf.getChannelData(0), ctx.sampleRate);
  let peak = 0;
  const d = buf.getChannelData(0);
  for (let i = 0; i < d.length; i++) peak = Math.max(peak, Math.abs(d[i]));
  if (peak > 0) for (let i = 0; i < d.length; i++) d[i] /= peak;
  return buf;
}

// Sprinkle short grains into a buffer. grain(t, rnd) returns the sample at time t (s) inside the grain.
function grains(d, sr, perSecond, minLen, maxLen, grain) {
  const n = Math.floor((d.length / sr) * perSecond);
  for (let k = 0; k < n; k++) {
    const len = Math.floor((minLen + Math.random() * (maxLen - minLen)) * sr);
    const start = Math.floor(Math.random() * (d.length - len));
    const amp = Math.pow(Math.random(), 1.8);
    const rnd = Math.random();
    for (let i = 0; i < len; i++) d[start + i] += amp * grain(i / sr, rnd, i / len);
  }
}

function createTires(ctx, master) {
  const LUG_PITCH = 0.16;
  const out = ctx.createGain();
  out.connect(master);

  const roarBuf = makeBuffer(ctx, 2, (d) => {
    let b = 0; // brown-ish noise
    for (let i = 0; i < d.length; i++) d[i] = b = b * 0.97 + (Math.random() * 2 - 1) * 0.3;
  });
  const crunchBuf = makeBuffer(ctx, 2, (d, sr) =>
    grains(d, sr, 260, 0.002, 0.018, (t, r, x) => (Math.random() * 2 - 1) * Math.exp(-x * (4 + r * 6))),
  );
  const squelchBuf = makeBuffer(ctx, 2, (d, sr) => {
    let lp = 0;
    grains(d, sr, 9, 0.08, 0.25, (t, r, x) => {
      lp = lp * 0.93 + (Math.random() * 2 - 1) * 0.07; // muddy low noise
      return lp * 6 * Math.sin(Math.PI * x);
    });
    grains(d, sr, 5, 0.03, 0.06, (t, r, x) => Math.sin(2 * Math.PI * (160 - 100 * x) * t) * (1 - x) * 0.6); // bubble pops
  });
  const knockBuf = makeBuffer(ctx, 2, (d, sr) =>
    grains(d, sr, 22, 0.015, 0.05, (t, r, x) => (Math.sin(2 * Math.PI * (180 + r * 420) * t) * 0.8 + (Math.random() - 0.5) * 0.4 * (1 - x)) * Math.exp(-x * 5)),
  );

  const loop = (buffer, filterType, freq, q) => {
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    src.loop = true;
    src.loopStart = Math.random();
    const filter = ctx.createBiquadFilter();
    filter.type = filterType;
    filter.frequency.value = freq;
    filter.Q.value = q;
    const gain = ctx.createGain();
    gain.gain.value = 0;
    src.connect(filter).connect(gain).connect(out);
    src.start(0, Math.random() * 1.5);
    return { src, filter, gain };
  };
  const roar = loop(roarBuf, 'bandpass', 400, 0.8);
  const crunch = loop(crunchBuf, 'highpass', 1400, 0.6);
  const squelch = loop(squelchBuf, 'lowpass', 900, 1);
  const knock = loop(knockBuf, 'lowpass', 2200, 0.7);

  // Lug hum: two slightly detuned tones + 2nd harmonic (real treads vary block pitch, so it is not a pure tone).
  const humGain = ctx.createGain();
  humGain.gain.value = 0;
  const humFilter = ctx.createBiquadFilter();
  humFilter.type = 'lowpass';
  humFilter.frequency.value = 600;
  humFilter.connect(humGain).connect(out);
  const hum = [1, 1.035, 2].map((mul, i) => {
    const o = ctx.createOscillator();
    o.type = i === 2 ? 'sine' : 'triangle';
    const g = ctx.createGain();
    g.gain.value = i === 2 ? 0.25 : 0.5;
    o.connect(g).connect(humFilter);
    o.start();
    return { o, mul };
  });

  // Surface mix weights, smoothed so section changes crossfade.
  const MIX = {
    asphalt: { hum: 1, roar: 1, crunch: 0, squelch: 0, knock: 0 },
    trail: { hum: 0.25, roar: 0.35, crunch: 1, squelch: 0, knock: 0.15 },
    mud: { hum: 0.1, roar: 0.2, crunch: 0.1, squelch: 1, knock: 0 },
    rocks: { hum: 0.15, roar: 0.3, crunch: 0.6, squelch: 0, knock: 0.8 },
    garden: { hum: 0.1, roar: 0.3, crunch: 0.35, squelch: 0, knock: 1 },
  };
  const w = { ...MIX.asphalt };
  let lastBump = 0;

  return {
    // surface: section id, speed m/s, contact: 0..1 share of wheels touching the ground.
    update(surface, speed, contact, dt, active) {
      const t = ctx.currentTime;
      const target = MIX[surface] ?? MIX.trail;
      for (const k in w) w[k] += (target[k] - w[k]) * Math.min(1, dt * 2.5);
      const v = Math.abs(speed);
      const sp = Math.min(1, v / 15);
      const on = active ? contact : 0;
      const rate = 0.35 + v / 7;
      [crunch, squelch, knock].forEach((l) => l.src.playbackRate.setTargetAtTime(Math.min(3, rate), t, 0.05));
      roar.src.playbackRate.setTargetAtTime(0.6 + sp, t, 0.05);
      roar.filter.frequency.setTargetAtTime(250 + v * 55, t, 0.05);
      const lug = Math.max(20, v / LUG_PITCH);
      hum.forEach(({ o, mul }) => o.frequency.setTargetAtTime(lug * mul, t, 0.03));
      humFilter.frequency.setTargetAtTime(300 + v * 40, t, 0.05);
      const moving = Math.min(1, v / 1.5);
      humGain.gain.setTargetAtTime(0.07 * sp * w.hum * on, t, 0.05);
      roar.gain.gain.setTargetAtTime(0.22 * sp * w.roar * on, t, 0.05);
      crunch.gain.gain.setTargetAtTime(0.32 * moving * (0.4 + 0.6 * sp) * w.crunch * on, t, 0.05);
      squelch.gain.gain.setTargetAtTime(0.5 * moving * w.squelch * on, t, 0.05);
      knock.gain.gain.setTargetAtTime(0.4 * moving * w.knock * on, t, 0.05);
    },
    // Suspension slam (pothole, rut edge, rock). strength 0..1.
    bump(strength) {
      const t = ctx.currentTime;
      if (t - lastBump < 0.08) return;
      lastBump = t;
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      o.type = 'sine';
      o.frequency.setValueAtTime(90 + Math.random() * 40, t);
      o.frequency.exponentialRampToValueAtTime(38, t + 0.15);
      g.gain.setValueAtTime(Math.min(0.6, 0.15 + strength * 0.5), t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.22);
      o.connect(g).connect(out);
      o.start(t);
      o.stop(t + 0.25);
    },
  };
}
