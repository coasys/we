import { vi } from 'vitest';

/** What a person does on a page: read it, press a button, fill a field. Each waits for the page to get there. */
export function person(root: HTMLElement) {
  // A form takes a submit only in a document.
  if (!root.isConnected) document.body.append(root);
  const buttonOf = (text: string) => [...root.querySelectorAll('button')].find((b) => b.textContent === text);
  return {
    sees: (text: string) =>
      vi.waitFor(
        () => {
          if (!root.textContent.includes(text)) throw new Error(`no "${text}"; the page says: ${root.textContent}`);
        },
        { timeout: 4000, interval: 2 },
      ),
    press: (text: string) =>
      vi.waitFor(
        () => {
          const found = buttonOf(text);
          if (!found) throw new Error(`no "${text}" button; the page says: ${root.textContent}`);
          found.click();
        },
        { timeout: 4000, interval: 2 },
      ),
    /** Opens the line of a list that says `text`. */
    open: (text: string) =>
      vi.waitFor(
        () => {
          const found = [...root.querySelectorAll<HTMLElement>('button.item')].find((b) =>
            b.textContent.includes(text),
          );
          if (!found) throw new Error(`no line "${text}"; the page says: ${root.textContent}`);
          found.click();
        },
        { timeout: 4000, interval: 2 },
      ),
    type: (value: string) => void ((root.querySelector('input, textarea') as HTMLInputElement).value = value),
    text: () => root.textContent,
  };
}
