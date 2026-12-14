import { HAPTIC_PREFERENCE, hapticsEnabled, playHaptic, setHapticsEnabled, stopHaptics } from '../haptics.js';

const examples = {
  hold:'Hold to log', tradeSaved:'Trade saved', importDone:'Import complete', streak:'Streak milestone', sharedStreak:'Shared streak day',
  badge:'Badge unlocked', reward:'Reward unlocked', challengeSent:'Challenge sent',
  challengeIncoming:'Challenge received', challengeAccepted:'Challenge accepted', challengeDone:'Challenge complete',
  cardReceived:'Shared card opened', paymentDone:'Payment confirmed', eventCreated:'Event created', eventEdited:'Event updated',
  eventJoined:'Event registered', eventRequested:'Event request sent', eventWaitlist:'Event waitlist',
  eventAccepted:'Event place confirmed', scan:'QR check-in', scanWarning:'QR check-in warning',
  tear:'Ticket tear', planPrompt:'Plan prompt',
};

export const hapticSettingsMarkup = `<div class="account-panel-divider">
  <div class="lb-setting"><div><strong>Haptic feedback</strong><small id="haptic-help">Feel streaks, unlocks and key actions on supported devices. On by default. You can turn it off for this browser.</small></div>
    <button type="button" class="n-switch n-in" role="switch" aria-checked="false" aria-label="Haptic feedback" aria-describedby="haptic-help" data-haptic-switch><span class="n-knob"></span></button>
  </div>
  <label>Vibration to try <select class="n-input" data-haptic-example>${Object.entries(examples).map(([value, label])=>`<option value="${value}">${label}</option>`).join('')}</select></label>
  <button class="btn btn-secondary" type="button" data-haptic-test data-ui-sound="off" disabled>Test vibration</button>
  <p class="account-inline-status" role="status" data-haptic-status></p>
</div>`;

export function bindHapticSettings(page, signal) {
  const toggle = page.querySelector('[data-haptic-switch]');
  const test = page.querySelector('[data-haptic-test]');
  const status = page.querySelector('[data-haptic-status]');
  const example = page.querySelector('[data-haptic-example]');
  const supported = typeof navigator.vibrate === 'function';
  function paint() {
    const enabled = hapticsEnabled();
    toggle.classList.toggle('on', enabled);
    toggle.setAttribute('aria-checked', String(enabled));
    test.disabled = !enabled || !supported;
    example.disabled = test.disabled;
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
    status.textContent = playHaptic(example.value) ? 'Test sent: ' + examples[example.value] + '. No account activity changed.' : 'Vibration isn’t available here. Try a supported Android browser.';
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
