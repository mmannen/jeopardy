// Alla ljud skapas direkt i webbläsaren, så det finns inga ljudfiler att ladda.
let audio;

export function unlockSound() {
  audio ??= new (window.AudioContext ?? window.webkitAudioContext)();
  return audio.resume();
}

function tone(frequency, start, length, { type = 'triangle', volume = .25, to = frequency } = {}) {
  const at = audio.currentTime + start;
  const oscillator = audio.createOscillator();
  const gain = audio.createGain();
  oscillator.type = type;
  oscillator.frequency.setValueAtTime(frequency, at);
  oscillator.frequency.exponentialRampToValueAtTime(to, at + length);
  gain.gain.setValueAtTime(0.0001, at);
  gain.gain.exponentialRampToValueAtTime(volume, at + .012);
  gain.gain.exponentialRampToValueAtTime(0.0001, at + length);
  oscillator.connect(gain).connect(audio.destination);
  oscillator.start(at);
  oscillator.stop(at + length + .02);
}

const sounds = {
  open: () => tone(330, 0, .16, { to: 495, volume: .12 }),
  // Varje lag har sin egen ton.
  buzz: team => {
    const base = team ? 392 : 262;
    tone(base, 0, .2, { type: 'square', volume: .12 });
    tone(base * 1.5, .1, .45, { type: 'square', volume: .12 });
  },
  right: () => [523, 659, 784, 1047].forEach((f, i) => tone(f, i * .09, i === 3 ? .8 : .22)),
  wrong: () => {
    tone(196, 0, .28, { type: 'sawtooth', volume: .13, to: 185 });
    tone(147, .24, .6, { type: 'sawtooth', volume: .13, to: 110 });
  },
  winner: () => {
    [392, 523, 659, 784].forEach((f, i) => tone(f, i * .14, .3));
    [523, 659, 784, 1047].forEach(f => tone(f, .62, 1.6, { volume: .14 }));
  }
};

export function play(name, ...details) {
  if (audio?.state === 'running') sounds[name](...details);
}
