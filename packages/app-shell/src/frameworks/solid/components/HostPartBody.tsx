/**
 * One of WE's own parts placed by an app (`host.sidebar`, `host.signIn.form`), drawn with WE's own
 * grants.
 *
 * The mirror of `TemplatePanelBody`. There the frame is chrome and the body a template's; here the
 * tree around is an app's — possibly one somebody installed, drawn with a bag narrower than chrome —
 * and the body is WE's. Grants follow authorship (`shared/registries/templateBag.ts`), so the body
 * renders through the lent chrome bag: an installed app placing WE's sign-in form gets the whole of
 * it, AI setup included, without being able to name one member of that step itself.
 *
 * What the placement says reaches the part only as values. Its inputs are props of this node, so the
 * renderer works them out with the placing tree's bag before they arrive; an input written as a read
 * of something the app may not see is absent there, and stays absent here.
 *
 * Only in the chrome registry: a space template never places a host part, and a node of this type in
 * one is an unknown component.
 */
import { hostPartInputs } from '@shared/registries/hostParts';
import { hostPartTree } from '@shared/registries/moduleParts';
import { chromeBag } from '@shared/registries/templateBag';
import { chromeComponentRegistry } from '@solid/registries/componentRegistry';
import { REACTIVE_ACCESSOR } from '@we/schema-shared';
import { RenderSchema } from '@we/schema-solid';
import { createMemo } from 'solid-js';

/**
 * A value as the placement meant it: a read is followed, and anything else that is a function — a
 * handler — is dropped, so the part's own default stands. A handler is built against the placing
 * tree's bag, and here it would run inside WE's chrome, with grants the app was never given.
 */
const valueOf = (value: unknown): unknown =>
  typeof value === 'function' && (value as { [REACTIVE_ACCESSOR]?: boolean })[REACTIVE_ACCESSOR]
    ? (value as () => unknown)()
    : typeof value === 'function'
      ? undefined
      : value;

/** What a part is drawn with: the words the placement changed, over WE's own for the rest. */
export function placedInputs(part: string, given: Record<string, unknown> = {}): Record<string, unknown> {
  const defaults = Object.fromEntries(
    Object.entries(hostPartInputs(part) ?? {}).map(([name, input]) => [name, input.default]),
  );
  const placed = Object.fromEntries(
    Object.entries(given).flatMap(([name, value]) => {
      const resolved = valueOf(value);
      return resolved === undefined ? [] : [[name, resolved]];
    }),
  );
  return { ...defaults, ...placed };
}

export function HostPartBody(props: { part: string; at?: string; inputs?: Record<string, unknown> }) {
  const tree = createMemo(() => hostPartTree(props.part, props.at));
  const inputs = createMemo(() => placedInputs(props.part, props.inputs));

  const body = createMemo(() => {
    const node = tree();
    const bag = chromeBag();
    if (!node || !bag) return null;
    return RenderSchema({ node, stores: bag, registry: chromeComponentRegistry, context: inputs() });
  });

  return <>{body()}</>;
}

export default HostPartBody;
