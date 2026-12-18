/**
 * Space settings' own close button, in the frame the host draws around the docked panel.
 *
 * The rail's gear toggles the panel through the `shell` contract; the frame's close was written as
 * the raw store path `shellStore.closeSpaceSettings`, which chrome's bag no longer holds once
 * `shell` became a contract. The button drew, took the click and did nothing.
 */
export const name = "space settings closes from its own frame's close button";
export const scenario = 'security:self-firing-events';
export const widths = [1280];

export async function check({ call, evaluate, click }) {
  await call('spaceSettingsDockProbe');
  try {
    await new Promise((resolve) => setTimeout(resolve, 300));
    if (!(await call('spaceSettingsDockOpen'))) return ['space settings did not open'];
    // The frame's close: the button holding the `x` icon, marked so a click can find it.
    const found = await evaluate(() => {
      const button = [...document.querySelectorAll('[data-we-dock-frame] we-button')].find(
        (el) => el.querySelector('we-icon')?.name === 'x' || el.querySelector('we-icon')?.getAttribute('name') === 'x',
      );
      button?.setAttribute('data-probe-close', '');
      return Boolean(button);
    });
    if (!found) return ['no close button in the frame'];
    await click('[data-probe-close]');
    await new Promise((resolve) => setTimeout(resolve, 200));
    return (await call('spaceSettingsDockOpen')) ? ['pressing the frame’s close left space settings open'] : [];
  } finally {
    await call('editorProbeDispose');
  }
}
