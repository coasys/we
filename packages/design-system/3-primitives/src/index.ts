import './icons/register-bundled-icons';
import './primitives/alert';
import './primitives/animated-icon';
import './primitives/audio';
import './primitives/avatar';
import './primitives/badge';
import './primitives/icon-tile';
import './primitives/blockquote';
import './primitives/button';
import './primitives/checkbox';
import './primitives/code';
import './primitives/color-picker';
import './primitives/date-picker';
import './primitives/divider';
import './primitives/draggable';
import './primitives/drop-zone';
import './primitives/drawer';
import './primitives/docked-drawer';
import './primitives/field';
import './primitives/file-upload';
import './primitives/form-field';
import './primitives/icon';
import './primitives/html';
import './primitives/icon-picker';
import './primitives/iframe';
import './primitives/image';
import './primitives/input';
import './primitives/link';
import './primitives/live-cursor';
import './primitives/location-picker';
import './primitives/markdown';
import './primitives/number';
import './primitives/menu';
import './primitives/menu-group';
import './primitives/menu-item';
import './primitives/modal';
import './primitives/network-field';
import './primitives/number-input';
import './primitives/pagination';
import './primitives/popover';
import './primitives/progress-bar';
import './primitives/radio';
import './primitives/scroll-area';
import './primitives/select';
import './primitives/move-handle';
import './primitives/resize-handle';
import './primitives/shape';
import './primitives/skeleton';
import './primitives/slider';
import './primitives/sortable';
import './primitives/switch';
import './primitives/table';
import './primitives/tag';
import './primitives/text';
import './primitives/textarea';
import './primitives/tooltip';
import './primitives/tab';
import './primitives/tabs';
import './primitives/timestamp';
import './primitives/typewriter';
import './primitives/tree';
import './primitives/video';

export { buildCdnUrl, setIconResolver } from './primitives/icon';

/**
 * The theme cascade, open to components the design system has never heard of.
 *
 * A feature module owning its own components can say which theme group they follow, so a theme that
 * squares off its surfaces reaches them too. See registerComponentCascade for when to call it.
 */
export { type ComponentCascade, componentCascadeFor, registerComponentCascade } from './shared/helpers';

/**
 * The top layer, held for the host while it asks somebody something — so nothing a template opens
 * can be drawn over the question. See `shared/top-layer.ts`.
 */
export { holdTopLayer, installTopLayerGuard, mayEnterTopLayer } from './shared/top-layer';

/** One icon per status variant — the redundancy that carries status without colour. */
export { ALERT_TONE_ICONS } from './primitives/alert';
export { INTERNAL_PARTS, PUBLIC_PARTS } from './parts';
