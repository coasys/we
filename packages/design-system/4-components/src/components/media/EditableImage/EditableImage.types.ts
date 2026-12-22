import type { DesignSystemProps } from '@we/design-types';
import type { FileToken } from '@we/design-utils';
import type { JSX } from 'solid-js';

import type { ImageCropPreview } from '../ImageCrop/ImageCrop.types';

export interface EditableImageProps extends Partial<DesignSystemProps> {
  /** Current image source URL or data URI */
  src?: string;
  /** Alt text for the image */
  alt?: string;
  /** Object-fit mode */
  fit?: 'cover' | 'contain' | 'fill' | 'none' | 'scale-down';
  /**
   * Children are what it shows while there is no image, in place of the placeholder glyph: a space's
   * letters on its colour, say, so the picture well looks like the thing it will be.
   */
  children?: JSX.Element;
  /** Placeholder icon name when no image is set */
  placeholderIcon?: string;
  /** The placeholder glyph's size while there is no image. Default: 32px. */
  placeholderIconSize?: string;
  /**
   * Words under the placeholder glyph while there is no image — "Add a cover image" — for a drop zone
   * that says what it is for before anybody points at it. Absent, the glyph stands alone.
   */
  placeholderLabel?: string;
  /** Callback when a new image is selected and cropped */
  onImageChange?: (file: File) => void;
  /**
   * The cropped image, held by the host: its token (`{ fileToken, name, type, size, preview }`), as
   * a file control reports one. For a template keeping the picture in its own state, which holds
   * plain data. Where no host answers, `onImageChange` gets the file instead.
   */
  onImageHeld?: (token: FileToken) => void;
  /**
   * Clear the current image. Omit it and no remove control appears — the component cannot clear
   * the image itself, since `src` is owned by whoever passes it.
   */
  onImageRemove?: () => void;
  /**
   * Hover label while there is no image. Default: "Upload image".
   *
   * Two labels rather than one subject slotted into "Upload {x}" / "Change {x}": that builds
   * English word order into the component, and plenty of languages inflect the noun after a verb
   * or put the verb elsewhere. Overriding only one is also common — a call site may want "Upload a
   * cover photo" and be content with plain "Edit image" afterwards.
   *
   * Distinct from `alt`, which describes the image to a screen reader rather than naming the
   * action. The two diverge as soon as a label wants to say something like "Choose a banner".
   */
  uploadLabel?: string;
  /**
   * Hover label once an image is set. Default: "Edit image".
   *
   * Neither label takes a size prop: the overlay's text leaves `fontSize` unset, so it inherits
   * from this component's own `fontSize` DS prop. A small tile shrinks its label without the
   * component growing an API for it.
   */
  editLabel?: string;
  /**
   * How it says it can be changed. `overlay` (the default): a veil with a glyph and the label, under
   * the pointer. `chip`: a small chip with the label in the top corner, there all the time, for a
   * picture that is mostly looked at (a cover) where a veil on every pass of the pointer is noise. The
   * whole picture is pressable either way, and an empty one shows its background rather than a
   * placeholder glyph, since the chip already says what goes there.
   *
   * `camera`: under the pointer the picture dims to a camera, and what it shows (a space's letters)
   * fades out; nothing at rest. For a picture whose whole box is the way to change it, at any size: no
   * words to fit. With a picture, pressing opens a menu: upload another, adjust this one (the crop step
   * on the picture there), and remove it when `onImageRemove` is given. Without one, pressing goes
   * straight to the picker.
   *
   * `badge`: the camera's earlier name, drawn the same. Write `camera`; the catalog keeps a value it
   * has published until it can deprecate one.
   */
  affordance?: 'overlay' | 'chip' | 'camera' | 'badge';
  /** The menu's words, with `affordance: 'camera'`. Defaults: "Upload a picture", "Adjust this one", "Remove picture". */
  menuLabels?: { upload?: string; adjust?: string; remove?: string };
  /** Additional CSS class */
  class?: string;
  /**
   * Crop aspect ratio (width / height). Default: 1 (square).
   * Pass e.g. 16/9 for widescreen. Pass 0 for free-form.
   */
  aspect?: number;
  /** Maximum px on the longest output side. Default: unlimited. */
  maxSize?: number;
  /** The crop step's title: what is being framed ("Space picture"). Default: "Adjust picture". */
  cropTitle?: string;
  /** The crop step's save button ("Save cover"). Default: "Save picture". */
  saveLabel?: string;
  /** The crop frame's corners, as `ImageCrop`'s `frameRadius`: the shape the picture is drawn in. */
  cropFrameRadius?: number;
  /** The crop step's live previews, as `ImageCrop`'s `previews`. */
  cropPreviews?: ImageCropPreview[];
}
