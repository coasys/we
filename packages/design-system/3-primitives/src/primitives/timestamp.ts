import { css, html } from 'lit';
import { customElement, property } from 'lit/decorators.js';

import { DesignSystemElement } from '../shared/design-system-element';
import sharedStyles from '../shared/styles';
import {
  formatClock,
  formatDate,
  formatDayLabel,
  formatElapsed,
  formatGlance,
  formatNearDay,
  formatRelativeTime,
} from '../utils';

/*
  A time is one atomic phrase, so it never gives up room and never breaks.

  A flex item's automatic minimum size is its content, which makes a run of text the sibling that
  yields when a row runs short — and "4 minutes ago" has no useful narrower form. Shrinking it does
  not reflow anything; it folds the phrase onto two lines mid-sentence, which is what every consumer
  then patched by hand. `recordCard` and the editor's inspector both carried `flexShrink: '0'`, one
  of them with `whiteSpace: 'nowrap'` beside it, which is this rule written out twice.

  The trade is deliberate: in a genuinely too-narrow box it overflows rather than wrapping. That is
  the better failure — legible and visibly wrong, rather than quietly mangled. (This paragraph used
  to offer `truncate` for the case that wants clipping. There is no such property here; it is
  `we-text`'s, and the way to clip a time is to put it in one.)

  ## Inline on BOTH halves, which is the half that was missing

  The host said `inline` and `[part='base']` kept the generated default — a `flex` box with
  `width: 100%`. A block-level box inside an inline one breaks the line around itself and takes the
  full width of its container, so a time written INTO a sentence could never be in it: "Added by you
  · " came out on one row and the time on the next, at any width, with the panel half empty. It read
  as a row running out of room, which is why it was looked for in the wrong place for a while.

  `we-text` sets the pair together under `:host([inline])`; this is the same pairing, and it is the
  default here because a time is almost always part of a line rather than a box of its own. Inside a
  flex row the host is blockified as any inline item is, so nothing about a byline changes.
*/
const styles = css`
  :host {
    --we-timestamp-host-display: inline;
    --we-timestamp-display: inline;
    display: var(--we-timestamp-host-display);
    /*
      The host takes the same size as its text, and that is an alignment fix rather than a cosmetic
      one.

      A design-system fontSize lands on [part='base'], inside the shadow root — the host keeps
      whatever it inherited. For a BLOCK host that costs nothing, but this one is inline, so its
      line box was struck for a 16px font while the text inside it was 12px: an 18px box holding
      14px of text, which sat low in it. In a byline centred by box that put the time a pixel under
      the name and made the row look as though it had been assembled by hand.

      Falls back to inherit, so a timestamp that sets no size is exactly as it was.

      (No backticks in here: this is a tagged template literal, and one ends the string.)
    */
    font-size: var(--we-timestamp-font-size, inherit);
    flex-shrink: 0;
    white-space: nowrap;
  }
`;

/**
 * Displays a formatted or relative timestamp that self-updates each minute
 * when `relative` is enabled.
 *
 * @element we-timestamp
 *
 * @attr {string}  value      - ISO 8601 date string or any value accepted by `new Date()`
 * @attr {boolean} relative   - Show relative time ("3 minutes ago") instead of absolute
 * @attr {boolean} glance     - As a list row shows it: "now", "4m", "3h", "Tue", "12 Dec"
 * @attr {boolean} dayLabel   - The day it falls on, as a heading: "Today", "Yesterday", "Tuesday", "12 December"
 * @attr {boolean} elapsed    - How long since it, as something still going is timed: "24 min", "1 hr 5 min"
 * @attr {boolean} clock      - How long since, as a running clock: "24:10", "1:02:05". Ticks each second
 * @attr {boolean} nearDay    - The day it fell on, at a line's end: "today", "Mon", "last week", "12 Dec"
 * @attr {string}  relativeStyle - How wordy a relative time is: 'long' (default, "4 minutes ago"),
 *                                 'short' ("4 min. ago") or 'narrow' ("4m ago")
 * @attr {string}  locale     - BCP 47 locale (default: 'en')
 * @attr {string}  dateStyle  - Intl.DateTimeFormat dateStyle: 'full'|'long'|'medium'|'short'
 * @attr {string}  timeStyle  - Intl.DateTimeFormat timeStyle: 'full'|'long'|'medium'|'short'
 * @attr {string}  weekday    - 'long'|'short'|'narrow'
 * @attr {string}  year       - 'numeric'|'2-digit'
 * @attr {string}  month      - 'numeric'|'2-digit'|'long'|'short'|'narrow'
 * @attr {string}  day        - 'numeric'|'2-digit'
 * @attr {string}  hour       - 'numeric'|'2-digit'
 * @attr {string}  minute     - 'numeric'|'2-digit'
 * @attr {string}  second     - 'numeric'|'2-digit'
 * @attr {string}  timeZone   - IANA timezone (e.g. 'America/New_York')
 * @attr {string}  hourCycle  - 'h11'|'h12'|'h23'|'h24'
 */
@customElement('we-timestamp')
export default class WeTimestamp extends DesignSystemElement {
  static styles = [sharedStyles, styles];

  @property({ type: String, reflect: true }) value = '';
  @property({ type: Boolean, reflect: true }) relative = false;
  /**
   * How wordy a relative time is — `Intl.RelativeTimeFormat`'s own `style`, and localised by it.
   *
   * `long` stays the default because it is what every byline in the app already reads as. A dense
   * row — a transcript line, a card footer — asks for `short` or `narrow` and gets a properly
   * translated abbreviation rather than a sliced string, which is the only reason this is a prop
   * and not something a consumer could do for itself.
   */
  @property({ type: String, reflect: true }) relativeStyle: Intl.RelativeTimeFormatStyle = 'long';
  @property({ type: String, reflect: true }) locale = 'en';
  /**
   * As a row of a list shows a time at a glance — "now", "4m", "3h", "Tue", "12 Dec" — where a
   * conversation or a notification says when, in as little room as it can. Wins over `relative`.
   */
  @property({ type: Boolean, reflect: true }) glance = false;
  /**
   * The day the time falls on, as a heading over that day's part of a list — "Today", "Yesterday",
   * "Tuesday", "12 December". Wins over `glance` and `relative`.
   */
  @property({ type: Boolean, reflect: true }) dayLabel = false;
  /**
   * How long it has been since the time, as something still going is timed — a call that is on,
   * "24 min" — rather than when it was. Wins over every other form.
   */
  @property({ type: Boolean, reflect: true }) elapsed = false;
  /**
   * How long since the time, as a running clock — "24:10", "1:02:05" — for something still going,
   * such as a call. Ticks each second. Wins over every other form.
   */
  @property({ type: Boolean, reflect: true }) clock = false;
  /**
   * The day it fell on, as the end of a line says it — "today", "yesterday", "Mon", "last week",
   * "12 Dec". Wins over `glance` and `relative`; `dayLabel` wins over it.
   */
  @property({ type: Boolean, reflect: true }) nearDay = false;

  // Intl.DateTimeFormat options (mirrored as attributes)
  @property({ type: String, reflect: true }) dateStyle: Intl.DateTimeFormatOptions['dateStyle'] | null = null;
  @property({ type: String, reflect: true }) timeStyle: Intl.DateTimeFormatOptions['timeStyle'] | null = null;
  @property({ type: String, reflect: true }) weekday: Intl.DateTimeFormatOptions['weekday'] | null = null;
  @property({ type: String, reflect: true }) year: Intl.DateTimeFormatOptions['year'] | null = null;
  @property({ type: String, reflect: true }) month: Intl.DateTimeFormatOptions['month'] | null = null;
  @property({ type: String, reflect: true }) day: Intl.DateTimeFormatOptions['day'] | null = null;
  @property({ type: String, reflect: true }) hour: Intl.DateTimeFormatOptions['hour'] | null = null;
  @property({ type: String, reflect: true }) minute: Intl.DateTimeFormatOptions['minute'] | null = null;
  @property({ type: String, reflect: true }) second: Intl.DateTimeFormatOptions['second'] | null = null;
  @property({ type: String, reflect: true }) timeZone: string | null = null;
  @property({ type: String, reflect: true }) hourCycle: Intl.DateTimeFormatOptions['hourCycle'] | null = null;

  private _intervalId: ReturnType<typeof setInterval> | null = null;

  /** Whether the words change as time passes, and so need redrawing. */
  private get _ticks(): boolean {
    return this.clock || this.elapsed || this.relative || this.glance || this.dayLabel || this.nearDay;
  }

  override connectedCallback() {
    super.connectedCallback();
    if (this._ticks) this._startLoop();
  }

  override disconnectedCallback() {
    super.disconnectedCallback();
    this._stopLoop();
  }

  override updated(changed: Map<string, unknown>) {
    super.updated(changed);
    if (
      changed.has('relative') ||
      changed.has('glance') ||
      changed.has('dayLabel') ||
      changed.has('elapsed') ||
      changed.has('clock') ||
      changed.has('nearDay')
    ) {
      // A running clock ticks each second; the rest change no faster than a minute.
      this._stopLoop();
      if (this._ticks) this._startLoop();
    }
  }

  private _startLoop() {
    if (this._intervalId !== null) return;
    this._intervalId = setInterval(() => this.requestUpdate(), this.clock ? 1000 : 60_000);
  }

  private _stopLoop() {
    if (this._intervalId === null) return;
    clearInterval(this._intervalId);
    this._intervalId = null;
  }

  get formattedTime(): string {
    if (!this.value) return '';
    const date = new Date(this.value);
    if (isNaN(date.getTime())) return this.value;

    if (this.clock) return formatClock(date);
    if (this.elapsed) return formatElapsed(date, new Date(), this.locale);
    if (this.dayLabel) return formatDayLabel(date, new Date(), this.locale);
    if (this.nearDay) return formatNearDay(date, new Date(), this.locale);
    if (this.glance) return formatGlance(date, new Date(), this.locale);
    if (this.relative) {
      return formatRelativeTime(date, new Date(), this.locale, this.relativeStyle);
    }

    const options: Intl.DateTimeFormatOptions = {};
    if (this.dateStyle) {
      options.dateStyle = this.dateStyle;
      if (this.timeStyle) options.timeStyle = this.timeStyle;
      if (this.timeZone) options.timeZone = this.timeZone;
    } else {
      if (this.weekday) options.weekday = this.weekday;
      if (this.year) options.year = this.year;
      if (this.month) options.month = this.month;
      if (this.day) options.day = this.day;
      if (this.hour) options.hour = this.hour;
      if (this.minute) options.minute = this.minute;
      if (this.second) options.second = this.second;
      if (this.timeStyle) options.timeStyle = this.timeStyle;
      if (this.timeZone) options.timeZone = this.timeZone;
      if (this.hourCycle) options.hourCycle = this.hourCycle;
    }

    return formatDate(date, Object.keys(options).length ? options : { dateStyle: 'medium' }, this.locale);
  }

  render() {
    return html`<span part="base">${this.formattedTime}</span>`;
  }
}
