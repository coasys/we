/**
 * The executor that serves this page.
 *
 * An executor can serve the web build on its own API port (its `ui_dir` setting). The page then has
 * nothing to ask about where the executor is: it is the page's own origin.
 */
import { checkConnection, isEmbedded } from '@coasys/ad4m-connect/utils';

/** How long the origin has to say it is an executor, before the page goes on as though it is not. */
const PROBE_MS = 5_000;

/**
 * This page's origin where it is an executor, or null. AD4M Connect still goes first to an executor
 * whose token it holds: the origin is where it signs a person in when it holds none.
 */
export async function ownExecutor(): Promise<string | null> {
  const origin = globalThis.window?.location.origin;
  if (!origin?.startsWith('http') || isEmbedded()) return null;
  // `GET /api/v1/health` answering `{"status":"ok"}`. A static host answers its index page or a 404.
  return checkConnection(origin, PROBE_MS).then(
    () => origin,
    () => null,
  );
}
