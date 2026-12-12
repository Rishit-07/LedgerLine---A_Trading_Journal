import { installTwoStep } from './mfa.js';
import { installDeviceSession } from './device-session.js';

export function installAccountRuntime() {
  installTwoStep();
  installDeviceSession();
}
