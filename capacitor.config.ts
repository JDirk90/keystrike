import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.jdirk90.keystrike',
  appName: 'KeyStrike',
  webDir: 'dist',
  android: {
    allowMixedContent: false,
    backgroundColor: '#09090d',
  },
};

export default config;
