export type AudioRouteMode = 'normal' | 'speaker' | 'bluetooth';

export interface AudioOutputDeviceInfo {
  deviceId: string;
  label: string;
}

export interface AudioRouteOption {
  mode: AudioRouteMode;
  title: string;
  subtitle: string;
}

export const AUDIO_ROUTE_OPTIONS: AudioRouteOption[] = [
  {
    mode: 'normal',
    title: 'Normal Call',
    subtitle: 'Phone earpiece / default',
  },
  {
    mode: 'speaker',
    title: 'Speaker',
    subtitle: 'Loudspeaker output',
  },
  {
    mode: 'bluetooth',
    title: 'Bluetooth',
    subtitle: 'Wireless headset or earbuds',
  },
];

const BLUETOOTH_KEYWORDS = ['bluetooth', 'airpods', 'buds', 'headset', 'wireless', 'earbuds', 'hands-free', 'bose', 'sony', 'jbl'];
const SPEAKER_KEYWORDS = ['speaker', 'loudspeaker', 'external', 'built-in', 'hdmi', 'display'];

export function pickSinkIdForMode(
  mode: AudioRouteMode,
  devices: AudioOutputDeviceInfo[],
): string | null {
  if (devices.length === 0) return null;

  if (mode === 'bluetooth') {
    const bt = devices.find((d) =>
      BLUETOOTH_KEYWORDS.some((kw) => d.label.toLowerCase().includes(kw)),
    );
    return bt ? bt.deviceId : null;
  }

  if (mode === 'speaker') {
    const spk = devices.find((d) =>
      SPEAKER_KEYWORDS.some((kw) => d.label.toLowerCase().includes(kw)),
    );
    return spk ? spk.deviceId : devices[0].deviceId;
  }

  // Normal call: prefer default or earpiece
  const def = devices.find(
    (d) =>
      d.deviceId === 'default' ||
      d.label.toLowerCase().includes('earpiece') ||
      d.label.toLowerCase().includes('default'),
  );
  return def ? def.deviceId : devices[0].deviceId;
}

export function getVolumeForAudioMode(mode: AudioRouteMode): number {
  switch (mode) {
    case 'normal':
      return 0.72;
    case 'speaker':
      return 1.0;
    case 'bluetooth':
      return 0.9;
  }
}

export function getBluetoothStatusLabel(devices: AudioOutputDeviceInfo[]): string {
  const bt = devices.find((d) =>
    BLUETOOTH_KEYWORDS.some((kw) => d.label.toLowerCase().includes(kw)),
  );
  return bt ? bt.label : 'Ready when Bluetooth headset is paired';
}
