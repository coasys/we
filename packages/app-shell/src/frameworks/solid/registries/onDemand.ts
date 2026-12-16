/**
 * A component whose code is fetched the first time something draws it: what `lazy` is for, without
 * the copy that asked first owning the load.
 *
 * Solid's `lazy` keeps its load inside the first copy drawn. A template replaces what it has drawn as
 * its data arrives, and when that happens inside a transition (a page opened at its own address, its
 * data landing while the navigation settles) the copy drawn in its place waits on a load that went
 * with the first, and never draws. Here the load belongs to no copy: every copy waits on the same one.
 * A load that failed is tried again by the next copy drawn.
 */
import { type Component, createMemo, createResource, createRoot, type JSX, untrack } from 'solid-js';

// `any`: a component fetched by name is drawn with whatever props a template gives it, as `lazy`'s is.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function onDemand<T extends Component<any>>(load: () => Promise<{ default: T }>): T {
  let loading: (() => T | undefined) | undefined;
  const begin = () =>
    createRoot(() => {
      const [component] = createResource(async () => {
        try {
          return (await load()).default;
        } catch (error) {
          loading = undefined;
          throw error;
        }
      });
      return component;
    });
  const drawn = (props: Parameters<T>[0]) => {
    const component = (loading ??= begin());
    return createMemo(() => {
      const Loaded = component();
      return Loaded ? untrack(() => Loaded(props)) : undefined;
    }) as unknown as JSX.Element;
  };
  return drawn as T;
}
