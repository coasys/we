import type { DesignSystemProps } from '@we/design-types';
import { type FileToken, requestFileHold } from '@we/design-utils';
import { css, html, nothing } from 'lit';
import { customElement, property, state } from 'lit/decorators.js';
import { styleMap } from 'lit/directives/style-map.js';

import { DesignSystemElement } from '../shared/design-system-element';
import sharedStyles from '../shared/styles';

const DEFAULT_PROPS: Partial<DesignSystemProps> = {
  display: 'flex',
  direction: 'column',
  ay: 'center',
  ax: 'center',
  gap: '300',
  p: '700',
  // A prop rather than a rule in the sheet below, so a control drawn as a small button can say so.
  minHeight: '120px',
  r: '500',
  border: '2px dashed var(--we-role-border)',
  color: 'text-muted',
  fontSize: '300',
  cursor: 'pointer',
};

const styles = css`
  [part='base'] {
    transition:
      border-color var(--we-transition-200, 150ms) var(--we-ease-standard),
      background var(--we-transition-200, 150ms) var(--we-ease-standard);
  }

  :host([dragover]) [part='base'] {
    border-color: var(--we-role-accent);
    background: var(--we-role-accent-soft);
  }

  input[part='native'] {
    display: none;
  }

  [part='file-list'] {
    width: 100%;
    display: flex;
    flex-direction: column;
    gap: var(--we-space-100);
  }

  [part='file-item'] {
    display: flex;
    align-items: center;
    gap: var(--we-space-200);
    padding: var(--we-space-100) var(--we-space-200);
    background: var(--we-role-page);
    border-radius: var(--we-radius-400);
    font-size: 0.875em;
    color: var(--we-role-text);
  }

  [part='remove'] {
    all: unset;
    cursor: pointer;
    margin-left: auto;
    opacity: 0.5;
    transition: opacity var(--we-transition-200, 150ms) var(--we-ease-standard);
  }

  [part='remove']:hover {
    opacity: 1;
  }

  [part='error'] {
    width: 100%;
    color: var(--we-role-danger);
    font-size: 0.875em;
  }

  :host([disabled]) {
    pointer-events: none;
  }
`;

/**
 * A place to drop or browse for files.
 *
 * A picked file is handed to the host to hold (`requestFileHold`, `@we/design-utils`), and `change`
 * reports what the host answered: a `{ fileToken, name, type, size, preview? }` per file, a list when
 * `multiple`, one or null otherwise. The bytes stay with the host, and an operation invoked with the
 * token reads them. A file the host refuses (too large to store) is left out, and the refusal is said
 * here, under the control it was picked in.
 *
 * Where no host answers — a page with the design system alone — and where `raw` is set, `change`
 * reports the picked `File`s themselves: `raw` is for code on this page that reads the bytes itself,
 * such as an editor inserting an image it draws at once.
 *
 * With `forget`, `change` reports each pick alone and the control keeps nothing.
 *
 * @fires change - detail: the held file (or a list of them; `File`s under `raw`), or null when none is
 */
@customElement('we-file-upload')
export default class FileUpload extends DesignSystemElement {
  static styles = [sharedStyles, styles];

  @property({ type: String }) accept = '';
  @property({ type: Boolean }) multiple = false;
  @property({ type: Boolean, reflect: true }) disabled = false;
  @property({ type: String }) name = '';
  /** Report the picked `File`s themselves rather than handing them to the host. */
  @property({ type: Boolean }) raw = false;
  /**
   * Report each pick and keep nothing: no list of what was picked, and the next pick starts empty.
   * For a control that is only a way in — the picture button in a composer — where the page holds
   * the files it was given (and draws them, and lets them go) itself.
   */
  @property({ type: Boolean }) forget = false;
  @property({ type: Object }) styles?: Record<string, string | number | undefined>;

  @state() private _files: File[] = [];
  /** What `change` reports for each of `_files`, in the same order. */
  private _values: (FileToken | File)[] = [];
  @state() private _error = '';
  @state() private _dragover = false;
  /** Counts picks, so a slow hold that finishes after a newer pick does not overwrite it. */
  private _pick = 0;

  static getDefaultProps() {
    return DEFAULT_PROPS;
  }

  private _click() {
    const input = this.renderRoot.querySelector<HTMLInputElement>('[part="native"]');
    input?.click();
  }

  private _onFileSelect(e: Event) {
    const input = e.target as HTMLInputElement;
    if (input.files) void this._addFiles(Array.from(input.files));
    input.value = '';
  }

  /** The files picked, as the page holds them. A template never reads this: it gets `change`. */
  get files(): File[] {
    return [...this._files];
  }

  private async _addFiles(files: File[]) {
    const picked = this.multiple ? files : files.slice(0, 1);
    const pick = ++this._pick;
    const answers = await Promise.all(
      picked.map(async (file) => {
        if (this.raw) return { file, value: file as FileToken | File };
        const held = requestFileHold(this, file);
        if (!held) return { file, value: file as FileToken | File };
        try {
          return { file, value: await held };
        } catch (error) {
          return { file, error: error instanceof Error ? error.message : String(error) };
        }
      }),
    );
    if (pick !== this._pick) return;
    const kept = answers.filter((answer): answer is { file: File; value: FileToken | File } => 'value' in answer);
    this._error = answers.flatMap((answer) => ('error' in answer && answer.error ? [answer.error] : [])).join(' ');
    if (this.forget) {
      if (!kept.length) return;
      const values = kept.map((k) => k.value);
      this.dispatchEvent(
        new CustomEvent('change', { detail: this.multiple ? values : values[0], bubbles: true, composed: true }),
      );
      return;
    }
    // A single file control keeps what it had when the new pick was refused outright.
    if (!this.multiple && !kept.length) return;
    this._files = this.multiple ? [...this._files, ...kept.map((k) => k.file)] : kept.map((k) => k.file);
    this._values = this.multiple ? [...this._values, ...kept.map((k) => k.value)] : kept.map((k) => k.value);
    this._emit();
  }

  private _removeFile(index: number) {
    this._files = this._files.filter((_, i) => i !== index);
    this._values = this._values.filter((_, i) => i !== index);
    this._error = '';
    this._emit();
  }

  private _emit() {
    const detail = this.multiple ? [...this._values] : (this._values[0] ?? null);
    this.dispatchEvent(new CustomEvent('change', { detail, bubbles: true, composed: true }));
  }

  private _onDragOver(e: DragEvent) {
    e.preventDefault();
    this._dragover = true;
    this.setAttribute('dragover', '');
  }

  private _onDragLeave() {
    this._dragover = false;
    this.removeAttribute('dragover');
  }

  private _onDrop(e: DragEvent) {
    e.preventDefault();
    this._dragover = false;
    this.removeAttribute('dragover');
    if (e.dataTransfer?.files) {
      void this._addFiles(Array.from(e.dataTransfer.files));
    }
  }

  render() {
    return html`
      <div
        part="base"
        style=${styleMap(this.styles || {})}
        @click=${this._click}
        @dragover=${this._onDragOver}
        @dragleave=${this._onDragLeave}
        @drop=${this._onDrop}
      >
        <input
          part="native"
          type="file"
          accept=${this.accept || nothing}
          ?multiple=${this.multiple}
          @change=${this._onFileSelect}
        />
        <slot>
          <we-icon name="upload-simple" size="32px"></we-icon>
          <span>Drop files here or click to browse</span>
        </slot>

        ${
          this._files.length > 0
            ? html`
                <div part="file-list" @click=${(e: Event) => e.stopPropagation()}>
                  ${this._files.map(
                    (file, i) => html`
                      <div part="file-item">
                        <we-icon name="file" size="sm"></we-icon>
                        <span>${file.name}</span>
                        <we-button
                          part="remove"
                          variant="soft"
                          aria-label="Remove file"
                          @click=${() => this._removeFile(i)}
                        >
                          <we-icon name="x"></we-icon>
                        </we-button>
                      </div>
                    `,
                  )}
                </div>
              `
            : nothing
        }
        ${this._error ? html`<div part="error" role="alert">${this._error}</div>` : nothing}
      </div>
    `;
  }
}
