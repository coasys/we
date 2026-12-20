import { type HeadingLevel, headingLevelVar, typeRoleDeclarations, typeRoleVar } from '@we/tokens';

/**
 * The heading role's declarations for headings a component draws in its own CSS — markdown and
 * sanitised HTML — so a theme's `typeStyles.heading` reaches them as it reaches `we-text`'s heading
 * variants. The face falls back to `headingFontFamily`, the broad setting, and then to inheriting.
 */
export const headingType = (weight: string): string =>
  typeRoleDeclarations('heading', { weight, family: 'var(--we-theme-heading-font-family)' });

/**
 * One heading level's declarations, for a heading a component draws at a step of the theme's scale:
 * each key the level states (`typeStyles.heading.levels`), else `size` and the heading role's own, and
 * for the colour `color` where given (else the heading's colour is the component's to set). Markdown's
 * document headings read them, so an article drawn from markdown takes the same heading scale as one
 * built from `we-text` headings.
 */
export const headingLevelType = (level: HeadingLevel, size: string, color?: string): string =>
  [
    `font-family: var(${headingLevelVar(level, 'family')}, var(${typeRoleVar('heading', 'family')}, var(--we-theme-heading-font-family, inherit)));`,
    `font-size: var(${headingLevelVar(level, 'size')}, ${size});`,
    `font-weight: var(${headingLevelVar(level, 'weight')}, var(${typeRoleVar('heading', 'weight')}, 600));`,
    `letter-spacing: var(${headingLevelVar(level, 'letterSpacing')}, var(${typeRoleVar('heading', 'letterSpacing')}));`,
    `line-height: var(${headingLevelVar(level, 'lineHeight')}, var(${typeRoleVar('heading', 'lineHeight')}));`,
    `text-transform: var(${headingLevelVar(level, 'textTransform')}, var(${typeRoleVar('heading', 'textTransform')}));`,
    `font-stretch: var(${headingLevelVar(level, 'stretch')}, var(${typeRoleVar('heading', 'stretch')}));`,
    `font-style: var(${headingLevelVar(level, 'fontStyle')}, var(${typeRoleVar('heading', 'fontStyle')}));`,
    ...(color ? [`color: var(${headingLevelVar(level, 'color')}, ${color});`] : []),
  ].join(' ');
