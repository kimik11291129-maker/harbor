const storageKey = 'catpet-sound';
const volume = 0.18;

// 'on'·'off'는 사용자가 고른 값이고, null은 아직 고른 적이 없다는 뜻이다.
function readPreference() {
  try {
    return localStorage.getItem(storageKey);
  } catch {
    return null;
  }
}

function savePreference(enabled) {
  try {
    localStorage.setItem(storageKey, enabled ? 'on' : 'off');
  } catch {
    // Sound remains available for this page.
  }
}

function createAudio(context) {
  const noise = context.createBufferSource();
  const buffer = context.createBuffer(1, context.sampleRate * 2, context.sampleRate);
  const samples = buffer.getChannelData(0);
  for (let i = 0; i < samples.length; i++) samples[i] = 2 * Math.random() - 1;
  noise.buffer = buffer;
  noise.loop = true;

  const filter = context.createBiquadFilter();
  filter.type = 'lowpass';
  filter.frequency.value = 220;
  const tremolo = context.createGain();
  tremolo.gain.value = 1;
  const oscillator = context.createOscillator();
  oscillator.frequency.value = 24;
  const depth = context.createGain();
  depth.gain.value = 0.8;
  const output = context.createGain();
  output.gain.value = 0;

  oscillator.connect(depth).connect(tremolo.gain);
  noise.connect(filter).connect(tremolo).connect(output).connect(context.destination);
  noise.start();
  oscillator.start();
  return output.gain;
}

export function createPurr() {
  const preference = readPreference();
  let enabled = preference === 'on';
  let chosen = preference !== null;
  let context;
  let gain;
  let start = 0;
  let target = 0;
  let startedAt = 0;
  let duration = 0;

  function intensityAt(now) {
    if (now >= startedAt + duration) return target;
    return start + (target - start) * (now - startedAt) / duration;
  }

  function rampTo(value, seconds) {
    const now = context.currentTime;
    start = intensityAt(now);
    target = value;
    startedAt = now;
    duration = seconds;
    gain.cancelScheduledValues(now);
    gain.setValueAtTime(volume * (seconds === 0 ? target : start), now);
    if (seconds > 0) gain.linearRampToValueAtTime(volume * target, now + seconds);
  }

  return {
    async enable() {
      if (!context) {
        context = new AudioContext();
        gain = createAudio(context);
      }
      await context.resume();
      enabled = chosen = true;
      savePreference(true);
    },
    disable() {
      enabled = false;
      chosen = true;
      if (gain) rampTo(0, 0);
      savePreference(false);
    },
    setIntensity(value) {
      if (!enabled || context?.state !== 'running') return;
      const next = Math.max(0, Math.min(1, value));
      if (next !== target) rampTo(next, next > intensityAt(context.currentTime) ? 0.3 : 1.2);
    },
    state() {
      const active = enabled && context?.state === 'running';
      return {
        enabled,
        chosen,
        needsActivation: enabled && !active,
        intensity: active ? intensityAt(context.currentTime) : 0,
      };
    },
  };
}
