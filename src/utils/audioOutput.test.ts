import test from 'node:test';
import assert from 'node:assert/strict';
import {
  AUDIO_ROUTE_OPTIONS,
  getBluetoothStatusLabel,
  getVolumeForAudioMode,
  pickSinkIdForMode,
  type AudioOutputDeviceInfo,
} from './audioOutput';

const SAMPLE_DEVICES: AudioOutputDeviceInfo[] = [
  { deviceId: 'default', label: 'Default - Phone Earpiece' },
  { deviceId: 'spk-1', label: 'Built-in Speaker' },
  { deviceId: 'bt-1', label: 'AirPods Pro (Bluetooth)' },
];

test('AUDIO_ROUTE_OPTIONS exposes Normal Call, Speaker, and Bluetooth modes', () => {
  assert.deepEqual(
    AUDIO_ROUTE_OPTIONS.map((o) => o.mode),
    ['normal', 'speaker', 'bluetooth'],
  );
});

test('pickSinkIdForMode selects matching audiooutput sink IDs cleanly', () => {
  assert.equal(pickSinkIdForMode('normal', SAMPLE_DEVICES), 'default');
  assert.equal(pickSinkIdForMode('speaker', SAMPLE_DEVICES), 'spk-1');
  assert.equal(pickSinkIdForMode('bluetooth', SAMPLE_DEVICES), 'bt-1');
  assert.equal(pickSinkIdForMode('bluetooth', [{ deviceId: 'default', label: 'Built-in Audio' }]), null);
});

test('getVolumeForAudioMode and getBluetoothStatusLabel return expected levels and labels', () => {
  assert.equal(getVolumeForAudioMode('normal'), 0.72);
  assert.equal(getVolumeForAudioMode('speaker'), 1.0);
  assert.equal(getVolumeForAudioMode('bluetooth'), 0.9);
  assert.equal(getBluetoothStatusLabel(SAMPLE_DEVICES), 'AirPods Pro (Bluetooth)');
  assert.equal(
    getBluetoothStatusLabel([{ deviceId: 'default', label: 'Built-in Audio' }]),
    'Ready when Bluetooth headset is paired',
  );
});
