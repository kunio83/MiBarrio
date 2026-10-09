import test from 'node:test';
import assert from 'node:assert/strict';
import { playAlarmTone, stopAlarmSound, unlockAlarmSound } from '../src/alarm-sound.js';

test('sirena automática: permiso, continuidad, sin duplicados, silencio y siguiente aviso', async () => {
  const events = new EventTarget();
  const nodes: FakeNode[] = [];
  const parameter = () => ({ value: 0, setValueAtTime() {}, linearRampToValueAtTime() {} });
  class FakeNode {
    type = ''; frequency = parameter(); gain = parameter();
    starts = 0; stops: unknown[][] = []; disconnected = false;
    constructor() { nodes.push(this); }
    connect() {}
    disconnect() { this.disconnected = true; }
    start() { this.starts++; }
    stop(...args: unknown[]) { this.stops.push(args); }
  }
  let allowed = false;
  class FakeContext {
    static instance: FakeContext;
    state = 'suspended'; currentTime = 0; destination = {}; onstatechange?: () => void;
    constructor() { FakeContext.instance = this; }
    async resume() { if (allowed) { this.state = 'running'; this.onstatechange?.(); } }
    createOscillator() { return new FakeNode(); }
    createGain() { return new FakeNode(); }
  }
  const previousWindow = Object.getOwnPropertyDescriptor(globalThis, 'window');
  const previousAudio = Object.getOwnPropertyDescriptor(globalThis, 'AudioContext');
  Object.defineProperty(globalThis, 'window', { configurable: true, value: Object.assign(events, { AudioContext: FakeContext }) });
  Object.defineProperty(globalThis, 'AudioContext', { configurable: true, value: FakeContext });
  try {
    assert.equal(playAlarmTone(), false);
    await assert.rejects(unlockAlarmSound(), /Activar sonido/);
    assert.equal(nodes.length, 0);
    allowed = true;
    await unlockAlarmSound();
    assert.equal(playAlarmTone(), true); // No preference or localStorage required.
    assert.equal(nodes.filter(n => n.starts).length, 2);
    FakeContext.instance.currentTime = 3600;
    assert(nodes.every(n => n.stops.length === 0)); // No scheduled cutoff.
    assert.equal(playAlarmTone(), true);
    assert.equal(nodes.length, 4); // Rechecking cannot layer sirens.
    stopAlarmSound(); stopAlarmSound();
    assert(nodes.every(n => n.disconnected));
    assert(nodes.filter(n => n.starts).every(n => n.stops.length === 1));
    assert.equal(playAlarmTone(), true); // Local silence does not disable later alarms.
    assert.equal(nodes.length, 8);
    assert.equal(playAlarmTone(false), true);
    assert(nodes.slice(4, 8).every(n => n.disconnected));
    assert.equal(nodes.length, 12);
    stopAlarmSound();
  } finally {
    stopAlarmSound(); FakeContext.instance.state = 'closed';
    if (previousWindow) Object.defineProperty(globalThis, 'window', previousWindow); else Reflect.deleteProperty(globalThis, 'window');
    if (previousAudio) Object.defineProperty(globalThis, 'AudioContext', previousAudio); else Reflect.deleteProperty(globalThis, 'AudioContext');
  }
});
