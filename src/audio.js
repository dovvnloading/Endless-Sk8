/**
 * A small, entirely procedural soundtrack. Nothing is loaded, requested, or
 * sounded until unlock() is called from a real pointer/keyboard gesture.
 */
export class GameAudio {
  constructor() {
    this.context = null;
    this.muted = false;
    this.playing = false;
    this.disposed = false;
    this.timer = null;
    this.step = 0;
    this.nextStep = 0;
    this.sources = new Set();
    this.loops = [];
    this.lastEffects = new Map();
    this.hidden = typeof document !== 'undefined' && document.hidden;
    this.visibilityHandler = () => {
      this.hidden = document.hidden;
      this.syncState();
    };
    if (typeof document !== 'undefined') document.addEventListener('visibilitychange', this.visibilityHandler);
  }

  async unlock() {
    if (this.disposed) return false;
    const AudioContextClass = globalThis.AudioContext || globalThis.webkitAudioContext;
    if (!AudioContextClass) return false;
    try {
      if (!this.context) this.initialize(new AudioContextClass());
      if (this.context.state === 'suspended') await this.context.resume();
      this.syncState();
      return this.context.state === 'running';
    } catch {
      // Audio is an enhancement. Browser policy/device failures never stop a run.
      return false;
    }
  }

  initialize(context) {
    this.context = context;
    this.master = context.createGain();
    this.master.gain.value = 0;
    this.compressor = context.createDynamicsCompressor();
    this.compressor.threshold.value = -17;
    this.compressor.knee.value = 18;
    this.compressor.ratio.value = 3;
    this.compressor.attack.value = 0.006;
    this.compressor.release.value = 0.2;
    this.master.connect(this.compressor);
    this.compressor.connect(context.destination);

    this.music = context.createGain();
    this.music.gain.value = 0;
    this.musicFilter = context.createBiquadFilter();
    this.musicFilter.type = 'lowpass';
    this.musicFilter.frequency.value = 3100;
    this.musicFilter.Q.value = 0.35;
    this.music.connect(this.musicFilter);
    this.musicFilter.connect(this.master);
    this.effects = context.createGain();
    this.effects.gain.value = 0.34;
    this.effects.connect(this.master);

    // An inexpensive warm room gives the tiny electric-piano chords space.
    this.reverb = context.createConvolver();
    const length = Math.floor(context.sampleRate * 1.15);
    const impulse = context.createBuffer(2, length, context.sampleRate);
    for (let channel = 0; channel < 2; channel++) {
      const data = impulse.getChannelData(channel);
      let softNoise = 0;
      for (let i = 0; i < length; i++) {
        softNoise = (softNoise + (Math.random() * 2 - 1) * 0.3) / 1.3;
        data[i] = softNoise * Math.pow(1 - i / length, 2.4);
      }
    }
    this.reverb.buffer = impulse;
    this.roomGain = context.createGain();
    this.roomGain.gain.value = 0.16;
    this.musicFilter.connect(this.reverb);
    this.reverb.connect(this.roomGain);
    this.roomGain.connect(this.master);

    this.whiteNoise = this.makeNoise(1.6, false);
    this.brownNoise = this.makeNoise(2.7, true);
    this.wheels = this.noiseLoop(this.brownNoise, 'bandpass', 630, 0.8);
    this.wind = this.noiseLoop(this.brownNoise, 'lowpass', 700, 0.25);
    this.rain = this.noiseLoop(this.whiteNoise, 'lowpass', 2100, 0.35);
    this.rain.gain.connect(this.master);
    this.wind.gain.connect(this.master);
    this.wheels.gain.connect(this.master);
  }

  makeNoise(seconds, brown) {
    const context = this.context;
    const buffer = context.createBuffer(1, Math.floor(seconds * context.sampleRate), context.sampleRate);
    const data = buffer.getChannelData(0);
    let previous = 0;
    for (let i = 0; i < data.length; i++) {
      const white = Math.random() * 2 - 1;
      if (brown) {
        previous = (previous + 0.018 * white) / 1.018;
        data[i] = previous * 3.6;
      } else data[i] = white;
    }
    // A short crossfade makes continuously rolling pavement completely seamless.
    const fade = Math.min(2048, Math.floor(data.length / 8));
    for (let i = 0; i < fade; i++) {
      const blend = i / fade;
      data[i] = data[data.length - fade + i] * (1 - blend) + data[i] * blend;
    }
    return buffer;
  }

  noiseLoop(buffer, type, frequency, q) {
    const source = this.context.createBufferSource();
    source.buffer = buffer;
    source.loop = true;
    const filter = this.context.createBiquadFilter();
    filter.type = type;
    filter.frequency.value = frequency;
    filter.Q.value = q;
    const gain = this.context.createGain();
    gain.gain.value = 0;
    source.connect(filter);
    filter.connect(gain);
    source.start();
    this.loops.push(source);
    return { source, filter, gain };
  }

  setMuted(value) {
    this.muted = Boolean(value);
    this.syncState();
  }

  setPlaying(value) {
    this.playing = Boolean(value);
    this.syncState();
  }

  syncState() {
    if (!this.context || this.disposed) return;
    const time = this.context.currentTime;
    const audible = !this.muted && !this.hidden;
    this.master.gain.setTargetAtTime(audible ? 0.66 : 0, time, 0.035);
    this.music.gain.setTargetAtTime(audible && this.playing ? 0.23 : 0, time, 0.1);
    if (audible && this.playing && this.context.state === 'running') this.startScheduler();
    else {
      this.stopScheduler();
      this.wheels.gain.gain.setTargetAtTime(0, time, 0.045);
      this.wind.gain.gain.setTargetAtTime(0, time, 0.1);
      this.rain.gain.gain.setTargetAtTime(0, time, 0.1);
    }
  }

  startScheduler() {
    if (this.timer !== null) return;
    this.nextStep = this.context.currentTime + 0.06;
    const tick = () => {
      if (this.disposed || !this.playing || this.muted || this.hidden) {
        this.timer = null;
        return;
      }
      const time = this.context.currentTime;
      // Recover after a suspended audio device without scheduling a backlog.
      if (this.nextStep < time - 0.15) this.nextStep = time + 0.025;
      while (this.nextStep < time + 0.17) {
        this.scheduleStep(this.step, this.nextStep);
        this.step = (this.step + 1) % 64;
        // Gently swung eighth notes, 82 BPM, with a relaxed pocket.
        this.nextStep += (60 / 82 / 4) * (this.step % 2 ? 1.065 : 0.935);
      }
      this.timer = setTimeout(tick, 65);
    };
    // Mark the scheduler as live before its first synchronous tick.
    this.timer = -1;
    tick();
  }

  stopScheduler() {
    if (this.timer !== null) clearTimeout(this.timer);
    this.timer = null;
  }

  track(source, cleanup = []) {
    this.sources.add(source);
    source.onended = () => {
      this.sources.delete(source);
      source.disconnect();
      cleanup.forEach((node) => node.disconnect());
    };
    return source;
  }

  tone(frequency, time, duration, volume, type = 'sine', bus = this.effects, endFrequency = null) {
    const oscillator = this.context.createOscillator();
    const envelope = this.context.createGain();
    oscillator.type = type;
    oscillator.frequency.setValueAtTime(frequency, time);
    if (endFrequency !== null) oscillator.frequency.exponentialRampToValueAtTime(Math.max(15, endFrequency), time + duration);
    envelope.gain.setValueAtTime(0.0001, time);
    envelope.gain.exponentialRampToValueAtTime(Math.max(0.0002, volume), time + Math.min(0.012, duration / 5));
    envelope.gain.exponentialRampToValueAtTime(0.0001, time + duration);
    oscillator.connect(envelope);
    envelope.connect(bus);
    oscillator.start(time);
    oscillator.stop(time + duration + 0.025);
    this.track(oscillator, [envelope]);
  }

  noise(time, duration, volume, frequency = 1800, type = 'bandpass', bus = this.effects) {
    const source = this.context.createBufferSource();
    source.buffer = this.whiteNoise;
    const filter = this.context.createBiquadFilter();
    filter.type = type;
    filter.frequency.value = frequency;
    filter.Q.value = 0.6;
    const envelope = this.context.createGain();
    envelope.gain.setValueAtTime(0.0001, time);
    envelope.gain.exponentialRampToValueAtTime(Math.max(0.0002, volume), time + 0.006);
    envelope.gain.exponentialRampToValueAtTime(0.0001, time + duration);
    source.connect(filter);
    filter.connect(envelope);
    envelope.connect(bus);
    source.start(time, Math.random() * 0.4);
    source.stop(time + duration + 0.015);
    this.track(source, [filter, envelope]);
  }

  piano(midi, time, duration, volume) {
    const frequency = 440 * Math.pow(2, (midi - 69) / 12);
    this.tone(frequency, time, duration, volume, 'sine', this.music);
    this.tone(frequency * 2.002, time + 0.003, duration * 0.5, volume * 0.19, 'sine', this.music);
    this.tone(frequency * 0.999, time, duration * 0.72, volume * 0.13, 'triangle', this.music);
  }

  scheduleStep(step, time) {
    const bar = Math.floor(step / 16);
    const beat = step % 16;
    const chords = [[53, 57, 60, 64], [57, 60, 64, 67], [48, 52, 55, 59], [55, 59, 62, 64]];
    if (beat === 0 || beat === 10) {
      chords[bar].forEach((note, i) => this.piano(note, time + i * 0.012, beat === 0 ? 1.5 : 0.9, beat === 0 ? 0.115 : 0.065));
    }
    if (beat === 0 || beat === 7 || beat === 10) {
      this.tone(96, time, 0.2, beat === 7 ? 0.16 : 0.27, 'sine', this.music, 44);
    }
    if (beat === 4 || beat === 12) {
      this.noise(time, 0.115, 0.105, 1550, 'bandpass', this.music);
      this.tone(175, time, 0.085, 0.07, 'sine', this.music, 120);
    }
    if (beat % 2 === 0) this.noise(time, 0.035, beat % 4 === 2 ? 0.038 : 0.025, 5700, 'highpass', this.music);
    if (beat === 0 || beat === 8) this.piano(chords[bar][0] - 12, time + 0.014, 0.8, 0.17);
    const melody = [[5, 72], [13, 76], [21, 74], [26, 72], [37, 71], [45, 67], [53, 69], [58, 74], [62, 72]];
    const note = melody.find(([at]) => at === step);
    if (note) this.piano(note[1], time, 0.9, 0.072);
  }

  update(dt, speed, grounded = true, environment = {}) {
    if (!this.context || this.disposed || !this.playing || this.hidden || this.muted) return;
    const time = this.context.currentTime;
    const normalized = Math.max(0, Math.min(1, (Number(speed) || 0) / 32));
    const snow=environment.snowCover||0,wet=environment.wetness||0,rain=environment.rain||0;
    this.wheels.gain.gain.setTargetAtTime(grounded ? (0.025 + normalized * 0.1)*(1-snow*.35) : 0.003, time, 0.08);
    this.wheels.filter.frequency.setTargetAtTime((360 + normalized * 1000)*(1-snow*.3)+wet*160, time, 0.15);
    this.wheels.source.playbackRate.setTargetAtTime(0.7 + normalized * 0.75, time, 0.15);
    this.wind.gain.gain.setTargetAtTime(normalized * normalized * 0.095+(environment.wind||0)*.012, time, 0.2);
    this.wind.filter.frequency.setTargetAtTime(320 + normalized * 1050, time, 0.25);
    this.rain.gain.gain.setTargetAtTime(rain*.043,time,.5);
    this.rain.filter.frequency.setTargetAtTime(1700+rain*1700,time,.6);
  }

  play(eventType) {
    if (!this.context || this.disposed || this.muted || this.hidden || this.context.state !== 'running') return;
    const time = this.context.currentTime;
    // Dense token lines stay musical instead of turning into a harsh alarm.
    const last = this.lastEffects.get(eventType) ?? -10;
    if (time - last < (eventType === 'coin' ? 0.065 : 0.08)) return;
    this.lastEffects.set(eventType, time);
    switch (eventType) {
      case 'ui-select':
        this.tone(440,time,.045,.045,'triangle',this.effects,660);
        break;
      case 'coin':
        this.tone(1046.5, time, 0.11, 0.14);
        this.tone(1568, time + 0.055, 0.23, 0.11);
        break;
      case 'jump':
        this.tone(240, time, 0.15, 0.14, 'triangle', this.effects, 520);
        this.noise(time, 0.08, 0.05, 1300);
        break;
      case 'ramp':
        this.noise(time, 0.22, 0.1, 900, 'lowpass');
        [392, 523.25, 783.99].forEach((note, i) => this.tone(note, time + i * 0.055, 0.24, 0.12, 'sine'));
        break;
      case 'land':
        this.tone(120, time, 0.12, 0.15, 'sine', this.effects, 48);
        this.noise(time, 0.13, 0.11, 850, 'lowpass');
        break;
      case 'hit':
        this.tone(100, time, 0.19, 0.18, 'triangle', this.effects, 31);
        this.noise(time, 0.17, 0.2, 1100, 'lowpass');
        break;
      case 'trick':
        [659.25, 783.99, 1046.5].forEach((note, i) => this.tone(note, time + i * 0.075, 0.3, 0.12));
        break;
      case 'near-miss':
        this.noise(time, 0.21, 0.075, 2200, 'bandpass');
        this.tone(622.25, time + 0.025, 0.13, 0.065);
        break;
      case 'line-complete':
        [523.25, 659.25, 783.99].forEach((note, i) => this.tone(note, time + .09 * i, .28, .065, 'sine'));
        break;
      case 'line-gold':
        [523.25, 659.25, 783.99, 1046.5].forEach((note, i) => this.tone(note, time + .085 * i, .32, .07, 'sine'));
        break;
      case 'gameover':
        [523.25, 440, 349.23, 261.63].forEach((note, i) => this.tone(note, time + i * 0.12, 0.4, 0.1, 'triangle'));
        break;
      default:
        break;
    }
  }

  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    this.stopScheduler();
    if (typeof document !== 'undefined') document.removeEventListener('visibilitychange', this.visibilityHandler);
    for (const source of [...this.sources, ...this.loops]) {
      try { source.stop(); } catch { /* Already-ended one shot. */ }
      source.disconnect();
    }
    this.sources.clear();
    this.loops.length = 0;
    if (this.context && this.context.state !== 'closed') this.context.close().catch(() => {});
    this.context = null;
  }
}
