import { ENEMIES } from './simulation.js';

const samples = ['pistol', 'shotgun', 'smg', 'pump', 'reload-short', 'reload-smg-short',
  'growl2', 'z1', 'z5', 'z10', 'z14', 'z20', 'zombienoise3', 'fastzombie1'];
const voices = {
  shambler: ['growl2', 'z1', 'z5', 'zombienoise3'],
  shrieker: ['fastzombie1', 'z14'],
  brute: ['z20', 'rasp'],
};
const voiceSamples = new Set(Object.values(voices).flat().concat('z10'));
const voiceLevel = { voice: .90, windup: 1.04, shriek: 1.18 };
const voiceWeight = { voice: 1, windup: 1.65, shriek: 1.48 };
const voiceLimit = 4;

export function threatMix(metres, occluded) {
  const distanceGain = 1 / (1 + (Math.max(0, metres - 1.2) / 5.2) ** 1.65);
  const fade = Math.min(1, Math.max(0, (28 - metres) / 6));
  return { gain: distanceGain * fade * (occluded ? .55 : 1), cutoff: occluded ? 1250 : 19000 };
}

export function voicePriority(type, metres) {
  return threatMix(metres, false).gain * voiceWeight[type];
}

function distance3(a, b) { return Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z); }

function mouth(zombie) {
  return { x: zombie.x, y: zombie.y + ENEMIES[zombie.kind].height * .84, z: zombie.z };
}

function setPosition(node, position) {
  if (node.positionX) {
    node.positionX.value = position.x;
    node.positionY.value = position.y;
    node.positionZ.value = position.z;
  } else node.setPosition(position.x, position.y, position.z);
}

export function createAudio() {
  const buffers = new Map(), active = new Map();
  let context, master, ambience, threats, weapons, effects, listenerPosition;
  let lastCreak = 0, volume = .76, paused = true, ambienceLevel = .12;

  async function unlock() {
    if (!context) {
      const Audio = window.AudioContext || window.webkitAudioContext;
      if (!Audio) return;
      context = new Audio();
      master = context.createGain();
      const limiter = context.createDynamicsCompressor();
      limiter.threshold.value = -12;
      limiter.knee.value = 18;
      limiter.ratio.value = 6;
      limiter.attack.value = .003;
      limiter.release.value = .11;
      master.gain.value = volume;
      master.connect(limiter).connect(context.destination);
      [ambience, threats, weapons, effects] = Array.from({ length: 4 }, () => {
        const bus = context.createGain(); bus.connect(master); return bus;
      });
      ambience.gain.value = paused ? .12 : .46;
      threats.gain.value = paused ? .01 : .94;
      weapons.gain.value = .78;
      effects.gain.value = .47;
      ambienceLoop();
      for (const key of samples) {
        fetch(new URL('./assets/audio/' + key + '.ogg', import.meta.url))
          .then(response => { if (!response.ok) throw Error(key); return response.arrayBuffer(); })
          .then(data => context.decodeAudioData(data))
          .then(data => buffers.set(key, voiceSamples.has(key) ? levelVoice(data) : data))
          .catch(() => {});
      }
      makeSounds();
    }
    if (context.state !== 'running') await context.resume().catch(() => {});
  }

  function levelVoice(input) {
    const samples = input.getChannelData(0);
    let peak = 0;
    for (const sample of samples) peak = Math.max(peak, Math.abs(sample));
    if (peak === 0) return input;
    let energy = 0, count = 0;
    for (const sample of samples) {
      if (Math.abs(sample) >= peak * .06) { energy += sample * sample; count++; }
    }
    const gain = Math.min(40, .24 / Math.sqrt(energy / count));
    const result = context.createBuffer(1, input.length, input.sampleRate);
    const output = result.getChannelData(0);
    for (let i = 0; i < output.length; i++) {
      const value = samples[i] * gain, magnitude = Math.abs(value);
      output[i] = magnitude <= .66 ? value : Math.sign(value) * (.66 + .24 * Math.tanh((magnitude - .66) / .24));
    }
    return result;
  }

  function procedural(name, duration, calculate, channels = 1) {
    const count = Math.ceil(context.sampleRate * duration), b = context.createBuffer(channels, count, context.sampleRate);
    for (let ch = 0; ch < channels; ch++) {
      const data = b.getChannelData(ch);
      let noise = 0;
      for (let i = 0; i < count; i++) {
        const white = Math.random() * 2 - 1;
        noise = .935 * noise + white * .065;
        data[i] = calculate(i / context.sampleRate, white, noise, ch);
      }
    }
    buffers.set(name, b);
    return b;
  }

  function ambienceLoop() {
    const source = context.createBufferSource();
    source.buffer = procedural('wind', 10, (t, n, smooth, c) =>
      smooth * (.14 + .047 * Math.sin(t * Math.PI * .4 + c)) * Math.min(1, t * 5, (10 - t) * 5) +
      Math.sin(t * Math.PI * 37) * .0065 * (Math.sin(t * Math.PI * .2) ** 2), 2);
    source.loop = true;
    const filter = context.createBiquadFilter();
    filter.type = 'lowpass'; filter.frequency.value = 485;
    source.connect(filter).connect(ambience);
    source.start();
  }

  function makeSounds() {
    // Two knocks from below, a loose granular scrape, then a shower of grit.
    procedural('dig', .77, (t, n, low) => {
      const knocks = Math.exp(-t*19) + .72*Math.exp(-Math.abs(t-.185)*29);
      const stone = Math.sin(2*Math.PI*(105-38*t)*t) + .36*Math.sin(2*Math.PI*256*t);
      const scrape = Math.sin(Math.PI * Math.min(1, t/.69))**2;
      const teeth = (.27 + .73*Math.sin(64*t + 39*t*t)**6);
      return (.38*stone + .3*low)*knocks + (.22*n + 1.05*low)*teeth*scrape;
    });
    procedural('breaker', .36, (t, n, low) => {
      const strike = Math.exp(-t*39) + .65*Math.exp(-Math.abs(t-.096)*48);
      return (low + n*.49 + .32*Math.sin(2*Math.PI*344*t))*strike;
    });
    procedural('ballast', .86, (t, n, low) => {
      const hum = Math.sin(2*Math.PI*120*t) + .45*Math.sin(2*Math.PI*360*t);
      return (.22*hum + .23*low + .035*n) * (.72+.24*Math.sin(37*t)) * Math.min(1,t*50,(.86-t)*50);
    });
    procedural('gravel', .26, (t, n, low) => (.55*n + .45*low) * Math.exp(-t * 14)
      * Math.min(1, t * 120) * (.64 + .36*Math.sin(2*Math.PI*38*t)**2));
    procedural('creak', .81, (t, n, low) => (Math.sin(2*Math.PI*(76 + 19*t)*t)*.23 + low*.77)
      * Math.sin(Math.PI*t/.81)**3 * (Math.sin(t*36)**2));
    procedural('gate', .70, (t,n,low) => (low*.76 + n*.08 + Math.sin(2*Math.PI*131*t)*.24
      + Math.sin(2*Math.PI*338*t)*.12)*Math.exp(-6*t));
    procedural('warning', .75, t => Math.sin(2*Math.PI*172*t)*.33*Math.sin(t*Math.PI/.75)**2);
    procedural('salvage', .52, t => .22*Math.sin(2*Math.PI*(t<.17?620:930)*t)*Math.exp(-4*t));
    procedural('drag', .38, (t,n,low) => (low*.73+n*.13)*Math.sin(t*8.26)**2);
    procedural('tread', .26, (t,n,low) => (low*.72 + Math.sin(2*Math.PI*(96-122*t)*t)*.32)*Math.exp(-20*t));
    // A short heel strike and a rougher second contact give the early
    // steps some high frequencies that can be located on headset speakers.
    procedural('scuff', .32, (t, n, low) => {
      const heel = (low * .71 + .32 * Math.sin(2*Math.PI*(109-115*t)*t)) * Math.exp(-22*t);
      const grit = Math.exp(-44*t) + .51*Math.exp(-33*Math.abs(t-.108));
      return heel + (.27*n + .31*low) * grit * Math.min(1, t*370);
    });
    procedural('switch', .10, (t, n, low) => (n*.68 + low*.32) * Math.exp(-t*54) * Math.min(1,t*160));
    procedural('flare', .68, (t, n, low) => (n*.74 + low*.26) * .50 * Math.exp(-t*5)
      * Math.min(1,t*74) * (.52 + .48*Math.sin(170*t)**2));
    procedural('flaregun', .42, (t, n, low) => (low * .53 + n * .13) * Math.exp(-t * 28) * Math.min(1, t * 900)
      + (.14 * Math.sin(2 * Math.PI * (290 * t + 565 * t * t)) + .12 * n)
        * Math.sin(Math.PI * t / .42) ** 2);
    procedural('swing', .23, (t, n, low) => (n*.4 + low*.6) * .56 * Math.sin(Math.PI*t/.23)**3);
    procedural('rasp', .88, (t, n, low) => {
      const voice = Math.sin(2 * Math.PI * (77*t + 1.2*Math.sin(8*t))) + .45 * Math.sin(2 * Math.PI * 221*t);
      return (.17 * voice + .80*low + .065*n) * Math.sin(Math.PI*t/.88) ** 1.4 * (.68 + .32*Math.sin(t*43)**2);
    });
    procedural('armor', .33, (t, n) => (.43 * Math.sin(2*Math.PI*91*t) + n*.57)
      * Math.exp(-t*22) * Math.min(1,t*90));
    procedural('fallback', .42, (t, n, low) => (n*.56 + low*.44)
      * Math.exp(-t*23) * .93 * Math.min(1,t*900));
    procedural('carbine', .33, (t, n, low) => {
      const crack = (.76 * n + .24 * Math.sin(2 * Math.PI * 880 * t)) * Math.exp(-t * 86);
      const report = (.50 * n + .34 * low + .28 * Math.sin(2 * Math.PI * (155 - 140 * t) * t)) * Math.exp(-t * 29);
      const echo = t > .067 ? low * .75 * Math.exp(-(t - .067) * 20) : 0;
      return Math.tanh((crack + report + echo) * 1.4) * Math.min(1, t * 1800);
    });
    procedural('puddles', .36, (t, n, low) => (low * .65 + n * .35) * Math.exp(-t * 9.5) * Math.min(1, t * 90)
      * (.65 + .35 * Math.cos(2 * Math.PI * 24 * t)));
    procedural('wallBump', .16, (t, n, low) => (Math.sin(2 * Math.PI * 95 * t) * .55 + low * .45) * Math.exp(-t * 26) * Math.min(1, t * 180));
    procedural('dotPop', .14, (t, n, low) => (Math.sin(2 * Math.PI * (420 - 240 * t) * t) * .5 + n * .3) * Math.exp(-t * 24));
    procedural('earthShift', 1.55, (t, n, low) => {
      const env = Math.sin(Math.PI * Math.min(1, t / 1.55)) ** 0.7;
      const rumble = Math.sin(2 * Math.PI * (38 + 9 * Math.sin(t * 7)) * t) * .55 + Math.sin(2 * Math.PI * 59 * t) * .28;
      return (rumble * .62 + low * .48 + n * .12) * env * .75;
    });
    procedural('waveClear', .42, (t) => (Math.sin(2 * Math.PI * 330 * t) + .6 * Math.sin(2 * Math.PI * 495 * t)) * Math.exp(-t * 6.5) * .35);
  }

  function play(name, { bus = effects, gain = .4, speed = 1, loc, reach = 34 } = {}) {
    const data = buffers.get(name);
    if (!data || !context || !bus) return;
    const player = context.createBufferSource(), adjust = context.createGain();
    player.buffer = data; player.playbackRate.value = speed;
    adjust.gain.value = gain;
    player.connect(adjust);
    if (loc) {
      const panner = context.createPanner();
      panner.panningModel = 'HRTF'; panner.distanceModel = 'linear';
      panner.refDistance = 1.35; panner.maxDistance = reach; panner.rolloffFactor = 1;
      setPosition(panner, loc);
      adjust.connect(panner);
      panner.connect(bus);
    } else adjust.connect(bus);
    player.start();
  }

  function stopVoice(voice) {
    active.delete(voice.id);
    const now = context.currentTime;
    voice.gain.gain.setTargetAtTime(0, now, .014);
    voice.source.stop(now + .055);
  }

  function applyThreatMix(voice, distance, now) {
    const { gain, cutoff } = threatMix(voice.opening ? Math.min(distance, 23) : distance, voice.occluded);
    // Lift distant, occluded growls without making close attacks louder.
    const presence = voice.opening ? 1 + .65 * Math.min(1, Math.max(0, (distance - 4) / 10)) : 1;
    voice.gain.gain.setTargetAtTime(gain * voiceLevel[voice.type] * presence, now, .035);
    voice.filter.frequency.setTargetAtTime(cutoff, now, .07);
  }

  function playVoice(event, run) {
    const { id, kind, type } = event;
    const head = listenerPosition || { x: run.player.x, y: run.player.y + run.player.eyeHeight, z: run.player.z };
    const metres = distance3(head, event);
    const priority = voicePriority(type, event.opening ? Math.min(metres, 23) : metres);
    if (priority <= 0 || paused) return;
    const own = active.get(id);
    if (own && (type === 'voice' || voiceWeight[own.type] > voiceWeight[type])) return;
    if (own) stopVoice(own);
    if (active.size >= voiceLimit) {
      let lowest, score = Infinity;
      for (const voice of active.values()) {
        const next = voicePriority(voice.type, distance3(head, voice.position));
        if (next < score) { lowest = voice; score = next; }
      }
      if (score >= priority) return;
      stopVoice(lowest);
    }
    const list = voices[kind];
    const key = type === 'shriek' ? 'z10' : list[Math.floor(Math.random() * list.length)];
    const source = context.createBufferSource(), gain = context.createGain(), filter = context.createBiquadFilter();
    const panner = context.createPanner();
    source.buffer = buffers.get(key) || buffers.get('rasp');
    source.playbackRate.value = (kind === 'brute' ? .67 : kind === 'shrieker' ? 1 : .84) + Math.random() * .18;
    gain.gain.value = 0;
    filter.type = 'lowpass';
    panner.panningModel = 'HRTF';
    panner.rolloffFactor = 0;
    setPosition(panner, event);
    source.connect(filter).connect(gain).connect(panner).connect(threats);
    const now = context.currentTime;
    const voice = { id, type, opening: event.opening, position: event, source, panner, filter, gain,
      occluded: !run.world.clear(head, event, false), nextCover: now + .14 };
    applyThreatMix(voice, metres, now);
    active.set(id, voice);
    source.onended = () => { if (active.get(id) === voice) active.delete(id); };
    source.start();
  }

  function setPaused(value) {
    paused = value;
    if (!context) return;
    const t = context.currentTime;
    ambienceLevel = value ? .12 : .46;
    ambience.gain.setTargetAtTime(ambienceLevel, t, .11);
    threats.gain.setTargetAtTime(value ? .01 : .94, t, .06);
    if (value) for (const voice of active.values()) stopVoice(voice);
  }

  function setVolume(value) {
    volume = value;
    if (master) master.gain.setTargetAtTime(value, context.currentTime, .06);
  }

  function listener(position, facing, up, run) {
    if (!context) return;
    listenerPosition = position;
    const l = context.listener;
    setPosition(l, position);
    if (l.forwardX) {
      l.forwardX.value = facing.x; l.forwardY.value = facing.y; l.forwardZ.value = facing.z;
      l.upX.value = up.x; l.upY.value = up.y; l.upZ.value = up.z;
    } else l.setOrientation(facing.x, facing.y, facing.z, up.x, up.y, up.z);
    const now = context.currentTime;
    let close = false;
    for (const voice of active.values()) {
      const zombie = run.enemies.find(e => e.id === voice.id && !e.dead);
      if (!zombie || (active.size >= voiceLimit && run.audibleIds && !run.audibleIds.has(voice.id) && voice.type === 'voice')) {
        stopVoice(voice);
        continue;
      }
      voice.position = mouth(zombie);
      const metres = distance3(position, voice.position);
      close ||= metres <= 7;
      setPosition(voice.panner, voice.position);
      if (now >= voice.nextCover) {
        voice.occluded = !run.world.clear(position, voice.position, false);
        voice.nextCover = now + .14;
      }
      applyThreatMix(voice, metres, now);
    }
    const quiet = run.pacing.quiet;
    const level = quiet ? .012 : close ? .28 : .46;
    if (!paused && level !== ambienceLevel) {
      ambienceLevel = level;
      ambience.gain.setTargetAtTime(level, now, close ? .10 : .37);
    }
    // Don't let a delayed ambient sound mask the first returning footstep.
    if (quiet) lastCreak = run.time + 6;
    if (!paused && run.time > lastCreak) {
      const a = Math.random() * Math.PI * 2, d = 7 + Math.random() * 10;
      lastCreak = run.time + 9 + Math.random() * 12;
      play('creak', { bus: ambience, loc: { x:position.x+Math.cos(a)*d,y:position.y+.8,z:position.z+Math.sin(a)*d },
        gain: .21, speed: .72+Math.random()*.53 });
    }
  }

  function events(batch, run) {
    if (!context) return;
    for (const e of batch) {
      if (e.type === 'dig') {
        play('dig', { bus: threats, loc: e, gain: .62 + .31*e.progress,
          speed: (e.beat % 2 ? .88 : .77) + .33*e.progress });
        if (e.beat % 5 === 3) play('rasp', { loc: e, gain: .43 + .38*e.progress, speed: .7 });
      } else if (e.type === 'digEscape') {
        play('gravel', { loc: e, gain: .54, speed: .48 });
      } else if (e.type === 'powerOn' || e.type === 'powerOff') {
        play('breaker', { loc: e, gain: .93, speed: e.type === 'powerOn' ? 1 : .56 });
      } else if (e.type === 'powerBuzz') {
        play('ballast', { loc: e, gain: .30, speed: .92 + e.charge*.08 });
      } else if(e.type==='doorBurst') {
        for (const id of e.doors) {
          const f=run.world.arena.faces[id];
          play('gate',{loc:{x:f.cx,y:1.9,z:f.cz},reach:run.arenaSize === 'vast' ? 52 : 34,gain:e.opening ? 1.18 : .85,speed:.76+id*.055});
        }
      } else if(e.type==='footfall') {
        const gain = e.opening ? .74 * Math.min(1, Math.max(0, (14 - distance3(run.player, e)) / 5)) :
          e.kind === 'brute' ? .76 : .42;
        play(e.drag ? 'drag' : e.opening ? 'scuff' : 'tread', {loc:e,gain,
          speed:(e.kind==='brute' ? .64 :e.kind==='shrieker'?1.35:.95)*(.65+.35*e.pace)});
      } else if(e.type==='shiftWarning') {
        play('warning',{gain:run.arenaShift.version === 0 ? .48 : .76});
      } else if(e.type==='supply') {
        play('salvage',{loc:e,gain:.72});
      } else if (e.type === 'shot') {
        const gain = e.weapon === 'shotgun' ? .81 : e.weapon === 'carbine' ? .72 : .59;
        play(buffers.has(e.weapon) ? e.weapon : 'fallback', { bus: weapons, gain,
          speed: .94 + Math.random() * .13 });
        if (e.weapon === 'flaregun') play('flare', { bus: effects, gain: .28 });
      } else if (e.type === 'reload') {
        play(e.weapon === 'smg' || e.weapon === 'carbine' ? 'reload-smg-short' : e.weapon === 'shotgun' ? 'pump' : 'reload-short',
          { bus: weapons, gain: .35 });
      } else if (e.type === 'loaded' || e.type === 'reloaded' || e.type === 'dry' || e.type === 'light' || e.type === 'pickup' || e.type === 'weaponSwitch') {
        play('switch', { gain: e.type === 'dry' ? .42 : .23, speed: e.type === 'dry' ? 1.55 : e.type === 'pickup' ? 1.57 : 1 });
      } else if (e.type === 'wallBump') {
        play('wallBump', { gain: .28, speed: .92 + Math.random() * .18 });
      } else if (e.type === 'earthShift') {
        play('earthShift', { gain: .78, speed: .74 + run.arenaShift.circuit*.1 });
      } else if (!e.quiet && (e.type === 'waveClear' || e.type === 'waveStart')) {
        play('waveClear', { gain: .35, speed: e.type === 'waveStart' ? .84 : 1.05 });
      } else if (e.type === 'dotHit') {
        play('dotPop', { gain: .48, loc: e });
      } else if (e.type === 'deflect') {
        play('switch', { gain: .34, loc: e, speed: 1.9 });
      } else if (e.type === 'footstep' || e.type === 'step') {
        play(run.arenaShift.room.name === 'The Sump' ? 'puddles' : 'gravel', { gain: e.running ? .052 : .021, speed: .86 + Math.random() * .26 });
      } else if (e.type === 'death' || e.type === 'armorHit') {
        play('armor', { gain: .61, speed: e.type === 'death' ? .62 : .91 });
      } else if (e.type === 'swing') {
        play('swing', { gain:.40, loc:e, speed:e.kind==='brute' ? .72 :e.kind==='shrieker'?1.19:1 });
      } else if (e.type in voiceLevel) playVoice(e, run);
    }
  }

  return { unlock, setPaused, setVolume, listener, events, reset() {
    // Keep non-directional ambience, but don't plant a false bearing
    // while the player is learning the first gate and approach.
    lastCreak = 38;

    listenerPosition = undefined;
    for (const voice of active.values()) stopVoice(voice);
  } };
}
