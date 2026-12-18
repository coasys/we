export type Host = 'electron' | 'tauri' | 'web';

export interface ContentSources {
  images: string[];
  media: string[];
  frames: string[];
}

/** The part of a seed this reads — `contentSecurity`, each app's `paths.webUrl`, and `hostingIndex`. */
export interface SeedLike {
  contentSecurity?: Partial<ContentSources>;
  apps?: Array<{ paths?: { webUrl?: string } }>;
  hostingIndex?: Partial<Record<'development' | 'staging' | 'production', string>>;
}

export const SKYBOX_TEXTURES: string;
export const DEFAULT_SOURCES: Readonly<{
  images: readonly string[];
  media: readonly string[];
  frames: readonly string[];
}>;

export function seedSources(seed?: SeedLike): ContentSources;

export function buildContentSecurityPolicy(options?: {
  host?: Host;
  dev?: boolean;
  seed?: SeedLike;
  meta?: boolean;
}): string;

/** The `_headers` file of the web host: the policy and the host's other headers. */
export function webHeadersFile(policy: string): string;
