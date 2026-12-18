/**
 * The relay choice in a space's call policy.
 *
 * The real section over the call module's own store: each choice is picked from the picker as a
 * person picks it, and what the store writes is read back.
 */
export const name = "a space's call policy: the three relay choices";
export const scenario = 'call:policy-editor';
export const widths = [420];

/** The centre of the picker's trigger, or of the option reading `label` once it is open. */
const pointOf = (label) => {
  const select = document.querySelector('we-select');
  const target = label
    ? [...select.shadowRoot.querySelectorAll('[role="option"]')].find((o) => o.textContent.trim() === label)
    : select;
  if (!target) return null;
  const box = target.getBoundingClientRect();
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
};

const typeAddress = (address) => {
  const input = document.querySelector('we-input').shadowRoot.querySelector('input');
  input.value = address;
  input.dispatchEvent(new Event('input', { bubbles: true }));
  input.dispatchEvent(new Event('change', { bubbles: true }));
};

const read = () => ({
  choice: document.querySelector('we-select')?.value ?? null,
  field: Boolean(document.querySelector('we-input')),
  error: [...document.querySelectorAll('we-form-field')].map((f) => f.error).find(Boolean) ?? '',
  overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
  written: (window.__written ?? []).map((policy) => policy.service ?? null),
});

export async function check({ evaluate, pressAt, screenshot }) {
  const problems = [];
  const expect = async (step, wanted) => {
    const seen = await evaluate(read);
    for (const [key, value] of Object.entries(wanted)) {
      if (JSON.stringify(seen[key]) !== JSON.stringify(value))
        problems.push(`${step}: ${key} is ${JSON.stringify(seen[key])}, not ${JSON.stringify(value)}`);
    }
  };
  const choose = async (label) => {
    for (const target of [null, label]) {
      const point = await evaluate(pointOf, target);
      if (!point) return problems.push(`no "${label}" choice in the picker`);
      await pressAt(point.x, point.y);
    }
  };

  await expect('opened', { choice: 'first', field: false, written: [], overflow: 0 });
  await screenshot('policy-relay-first');

  await choose('My relay');
  await expect('my relay', { choice: 'mine', field: false, written: ['wss://relay.example.org'] });
  await screenshot('policy-relay-mine');

  await choose('Another host');
  await expect('another host', { choice: 'other', field: true, written: ['wss://relay.example.org'] });
  await evaluate(typeAddress, 'https://example.org');
  await expect('a web address', { error: 'Enter an address that starts with wss:// or ws://' });
  await screenshot('policy-relay-other-error');
  await evaluate(typeAddress, 'wss://calls.example.org');
  await expect('an address', {
    choice: 'other',
    error: '',
    written: ['wss://relay.example.org', 'wss://calls.example.org'],
  });
  await screenshot('policy-relay-other');

  await choose('First to join');
  await expect('first to join', {
    choice: 'first',
    field: false,
    written: ['wss://relay.example.org', 'wss://calls.example.org', null],
  });
  return problems;
}
