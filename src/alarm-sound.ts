let audio: AudioContext | null = null;
const playing = new Set<OscillatorNode>();
export const alarmSoundEnabled = (user: string) => localStorage.getItem(`mibarrio-alarm-sound-${user}`) === 'yes';
export async function unlockAlarmSound(user: string) {
  if (!('AudioContext' in window)) throw new Error('Este navegador no admite sonido de alarma.');
  audio ??= new AudioContext();
  await audio.resume();
  if (audio.state !== 'running') throw new Error('El navegador no habilitó el sonido. Tocá nuevamente para activarlo.');
  localStorage.setItem(`mibarrio-alarm-sound-${user}`, 'yes');
}
export function disableAlarmSound(user: string) { localStorage.removeItem(`mibarrio-alarm-sound-${user}`); stopAlarmSound(); }
export function stopAlarmSound() { for (const oscillator of playing) { try { oscillator.stop(); } catch { /* Already stopped. */ } } playing.clear(); }
export function playAlarmTone(panic = true) {
  if (!audio || audio.state !== 'running') return false;
  const oscillator = audio.createOscillator(), gain = audio.createGain(), start = audio.currentTime;
  oscillator.type = 'triangle'; oscillator.frequency.setValueAtTime(panic ? 650 : 520, start);
  oscillator.frequency.linearRampToValueAtTime(panic ? 1100 : 700, start + .3);
  oscillator.frequency.linearRampToValueAtTime(panic ? 650 : 520, start + .6);
  gain.gain.setValueAtTime(0, start); gain.gain.linearRampToValueAtTime(.12, start + .04); gain.gain.setValueAtTime(.12, start + .5); gain.gain.linearRampToValueAtTime(0, start + .65);
  oscillator.connect(gain); gain.connect(audio.destination); playing.add(oscillator);
  oscillator.onended = () => { playing.delete(oscillator); oscillator.disconnect(); gain.disconnect(); };
  oscillator.start(start); oscillator.stop(start + .7); return true;
}
