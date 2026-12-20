/**
 * DESIGN TOKENS SYSTEM
 * This file exports all design tokens and their types from a single entry point.
 */

// Import all token modules
import { animation } from './animation.js';
import { border } from './border.js';
import { breakpoint, TIERS } from './breakpoint.js';
import { color, FILL_LIGHTNESS } from './color.js';
import { component, scrollbarRules } from './component.js';
import { font } from './font.js';
import { layout } from './layout.js';
import { opacity } from './opacity.js';
import { role, ROLE_ALIASES, ROLE_RELATIVE_FALLBACK, surfaceRoleVariables } from './role.js';
import { shadow } from './shadow.js';
import { avatarSize, componentHeight, radius, size } from './size.js';
import { space } from './space.js';
import { semanticValues, themeFamily } from './themeFamily.js';
import { zIndex } from './z-index.js';

// Re-export all token objects
export {
  animation,
  avatarSize,
  border,
  breakpoint,
  color,
  component,
  scrollbarRules,
  componentHeight,
  FILL_LIGHTNESS,
  font,
  layout,
  opacity,
  radius,
  role,
  ROLE_ALIASES,
  ROLE_RELATIVE_FALLBACK,
  surfaceRoleVariables,
  shadow,
  size,
  semanticValues,
  space,
  themeFamily,
  TIERS,
  zIndex,
};

// Export token types
export type { AnimationTransitionToken } from './animation.js';
export type { BreakpointToken, Tier } from './breakpoint.js';
export type {
  ColorBaseToken,
  ColorConfigToken,
  ColorHueToken,
  ColorLightnessToken,
  HexColor,
  Percentage,
  ColorToken,
  ColorValue,
} from './color.js';
export type { ScrollbarToken } from './component.js';
export type {
  FamilyAxis,
  SemanticGap,
  SemanticPadding,
  SemanticSpace,
  ThemeFamily,
  ThemeFamilyAxis,
} from './themeFamily.js';
export type {
  FontFamilyToken,
  FontFamilyValue,
  FontSizeToken,
  FontSizeValue,
  FontWeightToken,
  LineHeightToken,
  LineHeightValue,
  LetterSpacingToken,
  LetterSpacingValue,
} from './font.js';
export type { ShadowToken, ShadowValue } from './shadow.js';
export { GLOW_SHADOW } from './shadow.js';
export {
  SURFACE_BACKDROP,
  SURFACE_BACKDROP_DECLARATION,
  SURFACE_BACKDROP_VALUE,
  SURFACE_BACKDROP_VAR,
} from './surfaceBackdrop.js';
export { SURFACE_IMAGE_ROLES, surfaceImageRoleOf, surfaceImageVar } from './surfaceImages.js';
export type { SurfaceImageRole } from './surfaceImages.js';
export { TEXTURE_ATTRIBUTE, TEXTURE_VARS } from './texture.js';
export type { SizeName, SizeStep, SizeToken, SizeValue, RadiusToken, RadiusValue, ComponentSize } from './size.js';
export { AVATAR_SIZE_ALIASES, isSizeStep, SIZE_ALIASES } from './size.js';
export { FONT_OWN_LEADING, WEIGHT_ALIASES } from './font.js';
export type { ThemeFace } from './font.js';
export type { GapValue, PaddingValue, SpaceToken, SpaceValue } from './space.js';
export type { ZIndexLayer, ZIndexValue } from './z-index.js';
export type { LayoutToken } from './layout.js';
export type { OpacityStep } from './opacity.js';
export { borderWidths, isBorderWidthStep } from './border.js';
export type { BorderWidthStep } from './border.js';
export { CHROMA_CEILING, CHROMA_PER_SATURATION, chromaTaper, RAMP, RAMP_FAMILIES, STATE_STEPS } from './color.js';
export {
  SCOPED_FONT_SCALE_VAR,
  textLength,
  THEME_DERIVED_VARIABLES,
  THEME_SCALES,
  type ThemeScaleName,
  themeScaleSteps,
  themeScaleVar,
} from './themeInputs.js';
export {
  capitalise,
  CHROMATIC_FAMILIES,
  COLOR_FAMILIES,
  familyFillLightness,
  familySaturationDefault,
  familySaturationVar,
  PALETTE_HUES,
  SEMANTIC_FAMILIES,
  TONES,
} from './families.js';
export type { ChromaticFamily, ColorFamily, PaletteHue, SemanticFamily, ToneName } from './families.js';
export { FAMILY_ROLES, HELD_ACCENT_VARS, ROLE_SCOPE_ATTR, toneVariables } from './familyRoles.js';
export {
  DISABLED_OPACITY,
  FOCUS_OUTLINE,
  FOCUS_OUTLINE_OFFSET,
  FOCUS_OUTLINE_WIDTH,
  FOCUS_RING,
  FOCUS_RING_BEYOND_BORDER,
  FOCUS_RING_INSET,
  MOTION_ATTRIBUTE,
  motionIsReduced,
  REDUCED_MOTION_ROOT,
} from './states.js';
export {
  BORDER_SIDE_WORDS,
  COMPONENT_SIZES,
  COMPONENT_THEME_KEYS,
  COMPONENT_THEME_STATE_KEYS,
  COMPONENT_THEME_STATES,
  componentChain,
  COMPONENT_PART_KEYS,
  COMPONENT_PARTS,
  componentPartVar,
  partChain,
  variantPartVar,
  VARIANT_PART_COMPONENTS,
  VARIANT_SIZE_COMPONENTS,
  type ComponentPartKey,
  type ThemedPart,
  themedPart,
  themedParts,
  type ThemedPartComponent,
  componentSizeAliases,
  componentSizedVar,
  componentSizeVar,
  componentThemeVar,
  HEADING_LEVEL_KEYS,
  HEADING_LEVELS,
  type HeadingLevel,
  type HeadingLevelKey,
  headingLevelVar,
  roleTakes,
  TYPE_ROLE_KEYS,
  TYPE_ROLE_PARENTS,
  TYPE_ROLES,
  typeRoleDeclarations,
  typeRoleNameProblem,
  typeRoleRead,
  typeRoleSizeVar,
  typeRoleVar,
} from './componentTheme.js';
export type {
  ComponentSizeName,
  ComponentThemeKey,
  ComponentChosenState,
  ComponentThemeState,
  ComponentThemeStateKey,
  TypeRole,
  TypeRoleKey,
  TypeRoleName,
} from './componentTheme.js';
export type { FamilyRole } from './familyRoles.js';
export type { Polarity } from './color.js';
export { AVATAR_TONE_ROLES, AVATAR_TONES, avatarToneColor, avatarToneLabel } from './color.js';
export type { AvatarTone } from './color.js';
export type { RoleToken } from './role.js';

/**
 * Complete design token system.
 * This object combines all token categories into a single, organized structure
 * for applications that need access to the full design system.
 */
export const tokens = {
  animation,
  border,
  breakpoint,
  color,
  component,
  font,
  layout,
  role,
  shadow,
  size,
  radius,
  avatarSize,
  componentHeight,
  space,
  zIndex,
};
