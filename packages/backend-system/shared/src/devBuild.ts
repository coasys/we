/**
 * Whether this is a development or test build: where a check that costs something at runtime — a
 * view's rows frozen as they are handed out, options asserted to be in a backend's own names — runs,
 * and a production build leaves it out.
 *
 * Written as a bundler replaces it (`process.env.NODE_ENV`), so a production build reads a constant.
 * A page where nothing replaced it, and that has no `process`, is taken as production.
 */
export const DEVELOPMENT_BUILD: boolean = (() => {
  try {
    return process.env.NODE_ENV !== 'production';
  } catch {
    return false;
  }
})();
