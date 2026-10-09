let audio: AudioContext | null = null;
let active: { panic: boolean; stop: () => void } | null = null;

export async function unlockAlarmSound() {
  if (!('AudioContext' in window)) throw new Error('Este navegador no admite sonido de alarma.');
  if (!audio || audio.state === 'closed') {
    audio = new AudioContext();
    audio.onstatechange = () => window.dispatchEvent(new Event('mibarrio-audio-state'));
  }
  if (audio.state !== 'running') await audio.resume();
  if (audio.state !== 'running') throw new Error('Tocá Activar sonido para habilitar la sirena.');
  window.dispatchEvent(new Event('mibarrio-audio-state'));
}

export function stopAlarmSound() { active?.stop(); active = null; }

// Pitch modulation runs continuously, without timer gaps or a one-minute cutoff.
export function playAlarmTone(panic = true) {
  if (!audio || audio.state !== 'running') return false;
  if (active?.panic === panic) return true;
  stopAlarmSound();
  const tone = audio.createOscillator(), sweep = audio.createOscillator();
  const depth = audio.createGain(), volume = audio.createGain();
  tone.type = 'triangle'; tone.frequency.value = panic ? 875 : 610;
  sweep.type = 'sine'; sweep.frequency.value = panic ? .8 : .5;
  depth.gain.value = panic ? 225 : 90;
  volume.gain.setValueAtTime(0, audio.currentTime);
  volume.gain.linearRampToValueAtTime(panic ? .22 : .12, audio.currentTime + .08);
  sweep.connect(depth); depth.connect(tone.frequency);
  tone.connect(volume); volume.connect(audio.destination);
  tone.start(); sweep.start();
  active = { panic, stop: () => {
    tone.stop(); sweep.stop();
    tone.disconnect(); sweep.disconnect(); depth.disconnect(); volume.disconnect();
  } };
  return true;
}
