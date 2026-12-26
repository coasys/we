import {
  designSystemKeys,
  filterProps,
  mergeProps,
  requestFileHold,
  stateFlagKeys,
  stateKeys,
  tierKeys,
} from '@we/design-utils';
import { buildLayoutStyles, getBgImageAttrs, useStateProps } from '@we/design-utils/solid';
import { createMemo, createSignal, onCleanup, Show, splitProps } from 'solid-js';

export type * from './EditableImage.types';
import { Column } from '../../layout/Column/Column.solid';
import { Row } from '../../layout/Row/Row.solid';
import { DropdownMenu } from '../../menus/DropdownMenu/DropdownMenu.solid';
import { ImageCrop } from '../ImageCrop/ImageCrop.solid';
import type { ImageCropRef } from '../ImageCrop/ImageCrop.types';
import type { EditableImageProps } from './EditableImage.types';

const DEFAULTS: Partial<EditableImageProps> = {
  position: 'relative',
  width: '100%',
  height: '200px',
  overflow: 'hidden',
  cursor: 'pointer',
  bg: 'control-surface',
  /*
    The hover label's size, since the label inherits it (see the overlay below).

    Unset, it inherited the page's 16px, which is body copy — too loud for a caption whose whole job
    is to name what the icon above it already means. 14px is the label size, which is what this is.
    Still only a default: a caller with a small tile passes its own, as the avatar in the
    create-space modal does.
  */
  fontSize: '200',
};

/** The same, for a tile sizing itself by ratio — see `baseStyle`. */
const { height: _defaultHeight, ...DEFAULTS_BY_RATIO } = DEFAULTS;

const editableImageKeys = [...designSystemKeys, 'children'] as const;
const editableImageStyleKeys = editableImageKeys.filter((key) => key !== 'children');
const componentKeys = [
  'src',
  'alt',
  'fit',
  'placeholderIcon',
  'placeholderIconSize',
  'placeholderLabel',
  'onImageChange',
  'onImageHeld',
  'onImageRemove',
  'uploadLabel',
  'editLabel',
  'class',
  'aspect',
  'maxSize',
  'affordance',
  'menuLabels',
  'cropTitle',
  'saveLabel',
  'cropFrameRadius',
  'cropPreviews',
] as const;

/** @superclass DesignSystemElement */
export function EditableImage(allProps: EditableImageProps) {
  const [dsProps, props] = splitProps(
    allProps,
    editableImageKeys as unknown as (keyof EditableImageProps)[],
    componentKeys as unknown as (keyof EditableImageProps)[],
  );
  const [modalOpen, setModalOpen] = createSignal(false);
  const [rawUrl, setRawUrl] = createSignal<string | null>(null);
  const [pendingFile, setPendingFile] = createSignal<File | null>(null);
  const [dragging, setDragging] = createSignal(false);

  /** What the hover overlay says, and what its icon promises. */
  const label = () => (props.src ? (props.editLabel ?? 'Edit image') : (props.uploadLabel ?? 'Upload image'));
  const chip = () => props.affordance === 'chip';
  // `badge` is the camera's earlier name; it draws the same.
  const camera = () => props.affordance === 'camera' || props.affordance === 'badge';

  /*
    A wide crop zone needs a wide sheet, so the aspect picks the modal's size.

    This was a `minWidth` on the Column *inside* the modal, solving for a pixel figure between 520
    and 1100 — which worked only because the modal had no width of its own and grew to whatever it
    was given. Pushing a sheet wider from the inside has no answer for the viewport: at aspect 3 on
    a laptop it computed 1100px and simply overflowed. Asking for a size instead means the modal
    clamps to the screen the way every other modal does.
  */
  const modalSize = () => ((props.aspect ?? 1) > 1.5 ? 'lg' : 'md');

  // Imperative handle to ImageCrop — set once the crop component reports ready
  let cropRef: ImageCropRef | undefined;
  let fileInput: HTMLInputElement | undefined;

  /*
    An `aspect` and no height of its own means the tile sizes itself by ratio.

    `aspect` is the shape the crop step enforces, and until now it said nothing about the box the
    result is shown in — so a caller had to pick a height that happened to match, against a width it
    could not know. The create-space modal is where that came apart: a 4:1 crop displayed in a box
    that worked out to 3.4:1, so `fit: cover` re-cropped the sides of what somebody had just framed,
    and the preview quietly disagreed with the file being saved. Any fixed height is only right at
    one modal width anyway, and a modal narrows on a phone.

    Only when no height is given, so the full-bleed banners that pass both (the space header at
    300px, the profile at 200px) are untouched.
  */
  const sizedByRatio = () => props.aspect !== undefined && dsProps.height === undefined;

  const baseStyle = createMemo(() => {
    const usedProps = filterProps(dsProps, editableImageStyleKeys);
    const merged = mergeProps(usedProps, sizedByRatio() ? DEFAULTS_BY_RATIO : DEFAULTS) as EditableImageProps;
    const ratio = sizedByRatio() ? { 'aspect-ratio': String(props.aspect) } : {};
    const styles = { ...buildLayoutStyles(merged, 'column'), 'flex-shrink': '0', ...ratio };
    return styles;
  });

  // Tiers count as much as states: both route through the same var indirection, and gating on the
  // states alone would leave `mdUpProps` here typechecking and doing nothing.
  const hasVariantProps = () =>
    [...stateKeys, ...stateFlagKeys, ...tierKeys].some((key) => (dsProps as Record<string, unknown>)[key]);
  const { style, attrs, checkSurface } = useStateProps(baseStyle, dsProps, 'column');
  /** The tile, which a hold request is asked from so it reaches the host above it. */
  let tile: HTMLDivElement | undefined;

  /**
   * Straight to the OS file picker. Clicking used to open a modal whose only content was a
   * dropzone, so reaching the filesystem took two clicks — and the dropzone was unreachable by
   * dragging, since you had to click to make it exist. The click is a user gesture, so calling
   * .click() on the input inside it is permitted.
   */
  function pickFile() {
    fileInput?.click();
  }

  /** A file has arrived, from the picker or a drop. Skip the upload step; go and crop it. */
  function acceptFile(file: File | null | undefined) {
    if (!file || !file.type.startsWith('image/')) return;
    const old = rawUrl();
    if (old) URL.revokeObjectURL(old);
    cropRef = undefined;
    setPendingFile(file);
    setRawUrl(URL.createObjectURL(file));
    setModalOpen(true);
  }

  function handleInputChange(e: Event) {
    const input = e.currentTarget as HTMLInputElement;
    acceptFile(input.files?.[0]);
    // Cleared so choosing the same file twice in a row still fires a change event.
    input.value = '';
  }

  /*
    The object URL goes with the component, not only with the modal.

    Every path that *closes* the crop step revoked it, and unmounting is not one of them: navigating
    away, switching the record being edited, or a route change with the crop modal open left the
    blob alive for the life of the page. An image is megabytes, and the whole point of an object URL
    is that the browser cannot tell when you are done with it.
  */
  onCleanup(() => {
    const url = rawUrl();
    if (url) URL.revokeObjectURL(url);
  });

  function closeModal() {
    setModalOpen(false);
    const url = rawUrl();
    if (url) URL.revokeObjectURL(url);
    setRawUrl(null);
    setPendingFile(null);
    cropRef = undefined;
  }

  /** Back to the picker without leaving the crop step — the modal restages on the new file. */
  function changePhoto() {
    pickFile();
  }

  async function confirm() {
    if (!cropRef) return;
    try {
      const file = await cropRef.getCroppedFile();
      /*
        Handed to the host to hold, where somebody asked for a token: a template keeping a picture in
        its own state can hold only plain data, never a file. A page with no host answering reports
        the file itself, as `onImageChange` always has.
      */
      const held = props.onImageHeld && tile ? requestFileHold(tile, file) : undefined;
      if (held) props.onImageHeld?.(await held);
      else props.onImageChange?.(file);
    } finally {
      closeModal();
    }
  }

  /** The crop step on the picture already there: fetched back into a file, as though just chosen. */
  async function adjustImage() {
    if (!props.src) return;
    const blob = await (await fetch(props.src)).blob();
    acceptFile(new File([blob], 'picture', { type: blob.type || 'image/png' }));
  }

  function removeImage(e: MouseEvent) {
    // Without this the click reaches the tile beneath and opens the picker on the way out.
    e.stopPropagation();
    props.onImageRemove?.();
  }

  /** What the tile shows: the picture, or what stands in for one. */
  const picture = () => (
    <Show
      when={props.src}
      fallback={
        /*
              What it shows while there is no picture: what it was given (a space's letters on its
              colour), else a glyph saying what goes here — none on a chip, which says it already, nor on
              a camera over a background of its own (a space's drawn cover), which is the picture until
              one is chosen.
            */
        <Show when={!dsProps.children} fallback={dsProps.children}>
          <Show when={!chip() && !(camera() && (dsProps as { bgImage?: unknown }).bgImage)}>
            <Column class="editable-image__placeholder" width="100%" height="100%" ax="center" ay="center" gap="200">
              <we-icon
                name={props.placeholderIcon || (camera() ? 'camera' : 'image')}
                size={props.placeholderIconSize || '32px'}
                color="text-faint"
              />
              <Show when={props.placeholderLabel}>
                <we-text color="text-faint" textAlign="center">
                  {props.placeholderLabel}
                </we-text>
              </Show>
            </Column>
          </Show>
        </Show>
      }
    >
      <we-image
        src={props.src}
        alt={props.alt || ''}
        fit={props.fit || 'cover'}
        style={{ width: '100%', height: '100%' }}
      />
    </Show>
  );

  /** How it says it can be changed: a veil under the pointer, or a chip. (The camera draws its own.) */
  const overlay = () => (
    <>
      {/* Hover overlay */}
      {/*
          `gap: 100`, not 200. The glyph and the label are one thing said twice, not two items in a
          list — the wider gap read as a stack of two separate marks rather than as an icon with its
          caption.
        */}
      <Show
        when={!chip()}
        fallback={
          <Row
            class="editable-image__chip"
            position="absolute"
            top="0.625rem"
            right="0.625rem"
            ay="center"
            gap="0.375rem"
            px="0.625rem"
            py="0.3125rem"
            r="pill"
            bg="overlay"
            color="on-inverse"
            fontSize="100"
            pointerEvents="none"
          >
            <we-icon name="image-square" size="0.875rem" color="on-inverse" />
            <we-text inline color="on-inverse">
              {label()}
            </we-text>
          </Row>
        }
      >
        <Column class="editable-image__overlay" ax="center" ay="center" p="300" gap="100" position="absolute">
          {/*
            A pencil over an empty tile promises editing something that does not exist yet.

            28px, not 24px. The glyph is the thing being read here — the label only names what the
            glyph already says — and at 24px it was *smaller* than the 32px placeholder icon it
            covers, so hovering an empty tile shrank the symbol under the pointer.
          */}
          <we-icon name={props.src ? 'pencil' : 'upload-simple'} size="28px" color="on-inverse" />
          {/*
            No `fontSize` here on purpose. Unset, the custom property resolves to `inherit` for an
            inherited property, so the label takes its size from this component's own `fontSize` DS
            prop — a small tile can shrink the label without the component growing an API for it.
            The component's own default sets the resting size; see DEFAULTS.

            `textAlign` because the label wraps on a narrow tile, and a wrapped line was left-
            aligned inside a centred box, which reads as a misalignment rather than as wrapping.
          */}
          <we-text color="on-inverse" textAlign="center">
            {label()}
          </we-text>
        </Column>
      </Show>
    </>
  );

  /** The tile itself: a button-like box that takes a press, a key and a dropped file. */
  const tileBox = () => (
    <div
      class={`editable-image ${camera() ? 'editable-image--camera' : ''} ${dragging() ? 'editable-image--dragging' : ''} ${props.class || ''}`}
      style={hasVariantProps() ? style() : baseStyle()}
      ref={(el) => {
        tile = el;
        checkSurface(el);
      }}
      role="button"
      tabIndex={0}
      /*
          A tab stop, but not the one a dialog should open on. Pressing Enter here opens the OS file
          picker, and the tile is often the first thing in a form (a cover image above the name
          field), so an overlay taking the first focusable landed every keyboard user in a file
          dialog over the form they came to fill in. See `skipsInitialFocus` in overlay-element.
        */
      data-we-skip-autofocus=""
      aria-label={label()}
      onClick={() => {
        if (!(camera() && props.src)) pickFile();
      }}
      onKeyDown={(e) => {
        if (e.key !== 'Enter' && e.key !== ' ') return;
        // With a menu, Enter is the menu's to open; the picker is one of its entries.
        if (camera() && props.src) return;
        // Space would otherwise scroll the page out from under the dialog about to open.
        e.preventDefault();
        pickFile();
      }}
      onDragOver={(e) => {
        e.preventDefault();
        setDragging(true);
      }}
      onDragLeave={() => setDragging(false)}
      onDrop={(e) => {
        e.preventDefault();
        setDragging(false);
        acceptFile(e.dataTransfer?.files?.[0]);
      }}
      {...getBgImageAttrs(dsProps)}
      {...(hasVariantProps() ? attrs : {})}
    >
      <input
        ref={fileInput}
        type="file"
        accept="image/*"
        onChange={handleInputChange}
        style={{ display: 'none' }}
        aria-hidden="true"
        tabIndex={-1}
      />

      <Show when={camera()} fallback={[picture(), overlay()]}>
        {/* The picture and its veil in one clip, so the blurred veil keeps to the picture's corners. */}
        <div class="editable-image__clip">
          <div class="editable-image__shown">{picture()}</div>
          <div class="editable-image__overlay editable-image__overlay--camera">
            <we-icon name="camera" size="24px" color="on-inverse" />
          </div>
        </div>
      </Show>

      {/*
          A sibling of the tile, not a child of anything clickable — a button inside a button is
          invalid and breaks tab order. Only offered when the caller can actually honour it.
        */}
      <Show when={props.src && props.onImageRemove && !camera()}>
        <we-button
          class="editable-image__remove"
          variant="soft"
          size="sm"
          square
          position="absolute"
          top="200"
          right="200"
          prop:zIndex={1}
          title="Remove image"
          aria-label="Remove image"
          onClick={removeImage}
        >
          <we-icon name="x" />
        </we-button>
      </Show>
    </div>
  );

  /*
    With the camera and a picture, pressing opens a menu rather than the picker: there is more than one
    thing to do with a picture that is there. The tile is the menu's trigger as it is (it is a
    `role="button"`), so it opens on a press and on Enter, and the menu does the choosing.
  */
  const menuItems = () => [
    { id: 'upload', label: props.menuLabels?.upload ?? 'Upload a picture', icon: 'upload-simple', onAction: pickFile },
    {
      id: 'adjust',
      label: props.menuLabels?.adjust ?? 'Adjust this one',
      icon: 'sliders-horizontal',
      onAction: () => void adjustImage().catch(console.error),
    },
    ...(props.onImageRemove
      ? [
          {
            id: 'remove',
            label: props.menuLabels?.remove ?? 'Remove picture',
            icon: 'trash',
            tone: 'danger' as const,
            onAction: () => props.onImageRemove?.(),
          },
        ]
      : []),
  ];

  return (
    <>
      {/*
        role/tabIndex/keydown rather than wrapping this in a `we-button`. The button sizes to its
        content and its [part=base] is `all: unset`, so making it a fixed-height container for an
        inset overlay means fighting its layout model. The semantics a real button would bring are
        restored explicitly instead — before this the tile was a bare div and could not be reached
        by keyboard at all.
      */}
      <Show when={camera() && props.src} fallback={tileBox()}>
        <DropdownMenu items={menuItems()} placement="bottom-start" itemSize="sm">
          {tileBox()}
        </DropdownMenu>
      </Show>

      {/*
        The crop step. Everything to do with the picture is here: frame it, or replace or remove it,
        beside cancel and save. Four buttons of one size: two that change which picture, two that
        end the step. Remove is a red outline, as every destructive dialog button is.
      */}
      <Show when={modalOpen()}>
        <we-modal close={() => closeModal()} size={modalSize()}>
          <Column width="100%" gap="400">
            {/* The modal draws its own close button. */}
            <we-text variant="heading-sm">{props.cropTitle ?? 'Adjust picture'}</we-text>
            <ImageCrop
              src={rawUrl()!}
              fileName={pendingFile()?.name}
              aspect={props.aspect}
              maxSize={props.maxSize}
              frameRadius={props.cropFrameRadius}
              previews={
                props.cropPreviews ??
                ((props.aspect ?? 1) > 1.5
                  ? [{ width: 240, height: Math.round(240 / (props.aspect ?? 1)) }]
                  : undefined)
              }
              onReady={(ref) => {
                cropRef = ref;
              }}
            />
            <Row width="100%" ay="center" gap="200" pt="400" borderTop="1px solid border">
              <we-button variant="outline" onClick={changePhoto}>
                <we-icon slot="start" name="upload-simple" size="sm" />
                Replace
              </we-button>
              <Show when={props.src && props.onImageRemove}>
                <we-button
                  variant="outline"
                  tone="danger"
                  onClick={() => {
                    props.onImageRemove?.();
                    closeModal();
                  }}
                >
                  <we-icon slot="start" name="trash" size="sm" />
                  Remove
                </we-button>
              </Show>
              <Row flex="1" />
              <we-button variant="outline" onClick={() => closeModal()}>
                Cancel
              </we-button>
              <we-button onClick={() => void confirm().catch(console.error)}>
                {props.saveLabel ?? 'Save picture'}
              </we-button>
            </Row>
          </Column>
        </we-modal>
      </Show>
    </>
  );
}
