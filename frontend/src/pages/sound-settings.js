import { SOUND_PREFERENCE, playUiSound, setSoundsEnabled, soundsEnabled, supportsUiSounds } from '../ui-sounds.js';

export const soundSettingsMarkup = `<div class="account-panel-divider">
  <div class="lb-setting"><div><strong>Interface sounds</strong><small id="sound-help">Hear controls and confirmations in this browser. Off by default. This doesn’t change haptics or voice audio.</small></div>
    <button type="button" class="n-switch n-in" role="switch" aria-checked="false" aria-label="Interface sounds" aria-describedby="sound-help" data-sound-switch data-ui-sound="off"><span class="n-knob"></span></button>
  </div>
  <label>Sound to try <select class="n-input" data-sound-example data-ui-sound="off"><option value="tradeSaved">Trade saved</option><option value="importDone">Import complete</option><option value="paymentDone">Payment confirmed</option><option value="success">Standard confirmation</option></select></label>
  <button class="btn btn-secondary" type="button" data-sound-test data-ui-sound="off" disabled>Test sound</button>
  <p class="account-inline-status" role="status" data-sound-status></p>
</div>`;

export function bindSoundSettings(page, signal) {
  const toggle = page.querySelector('[data-sound-switch]');
  const test = page.querySelector('[data-sound-test]');
  const status = page.querySelector('[data-sound-status]');
  const example = page.querySelector('[data-sound-example]');
  const supported = supportsUiSounds();
  function paint() {
    const enabled = soundsEnabled();
    toggle.classList.toggle('on', enabled);
    toggle.setAttribute('aria-checked', String(enabled));
    toggle.disabled = !supported;
    test.disabled = !enabled || !supported;
    example.disabled = test.disabled;
  }
  toggle.addEventListener('click', () => {
    try {
      const on = !soundsEnabled();
      setSoundsEnabled(on);
      status.textContent = on ? 'Interface sounds are on.' : 'Interface sounds are off.';
      if (on) void playUiSound('toggleOn');
    } catch { status.textContent = 'This browser could not save the preference.'; }
    paint();
  }, { signal });
  test.addEventListener('click', async () => {
    const played = await playUiSound(example.value);
    if (signal?.aborted || !soundsEnabled()) return;
    status.textContent = played ? 'Played: ' + example.selectedOptions[0].textContent + '.' : 'Sound didn’t play. Wait a moment and try again.';
  }, { signal });
  window.addEventListener('storage', (event) => {
    if (event.key === SOUND_PREFERENCE || event.key == null) { paint(); status.textContent = ''; }
  }, { signal });
  paint();
  if (!supported) status.textContent = 'Interface sounds are unavailable in this browser.';
}
