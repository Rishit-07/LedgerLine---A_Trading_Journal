import { HAPTIC_PREFERENCE, hapticsEnabled, playHaptic, setHapticsEnabled, stopHaptics } from '../haptics.js';

export const hapticSettingsMarkup = `<div class="account-panel-divider">
  <div class="lb-setting"><div><strong>Haptic feedback</strong><small id="haptic-help">Feel streaks, unlocks and key actions on supported devices. Off by default. This setting applies to this browser.</small></div>
    <button type="button" class="n-switch n-in" role="switch" aria-checked="false" aria-label="Haptic feedback" aria-describedby="haptic-help" data-haptic-switch><span class="n-knob"></span></button>
  </div>
  <button class="btn btn-secondary" type="button" data-haptic-test disabled>Test vibration</button>
  <p class="account-inline-status" role="status" data-haptic-status></p>
</div>`;

export function bindHapticSettings(page, signal) {
  const toggle = page.querySelector('[data-haptic-switch]');
  const test = page.querySelector('[data-haptic-test]');
  const status = page.querySelector('[data-haptic-status]');
  const supported = typeof navigator.vibrate === 'function';
  function paint() {
    const enabled = hapticsEnabled();
    toggle.classList.toggle('on', enabled);
    toggle.setAttribute('aria-checked', String(enabled));
    test.disabled = !enabled || !supported;
  }
  toggle.addEventListener('click', () => {
    try {
      const enabled = !hapticsEnabled();
      setHapticsEnabled(enabled);
      status.textContent = enabled && !supported ? 'Preference saved. This browser does not support vibration.' : enabled ? 'Haptic feedback is on.' : 'Haptic feedback is off.';
    } catch { status.textContent = 'This browser could not save the preference.'; }
    paint();
  }, { signal });
  test.addEventListener('click', () => {
    status.textContent = playHaptic('reward') ? 'Test sent. This does not change any streak, badge or reward.' : 'Vibration isn’t available here. Try a supported Android browser.';
  }, { signal });
  window.addEventListener('storage', (event) => {
    if (event.key === HAPTIC_PREFERENCE || event.key == null) {
      if (!hapticsEnabled()) stopHaptics();
      paint();
    }
  }, { signal });
  paint();
  if (!supported) status.textContent = 'This browser does not support vibration.';
}
