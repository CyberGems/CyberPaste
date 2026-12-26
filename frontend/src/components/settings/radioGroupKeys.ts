import type { KeyboardEvent } from 'react';

/** Arrow keys move focus and selection inside grouped radio controls (theme, tint). */
export function handleRadioGroupKeyDown(event: KeyboardEvent<HTMLDivElement>) {
  if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(event.key)) return;
  const options = Array.from(
    event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="radio"]:not(:disabled)')
  );
  const index = options.indexOf(document.activeElement as HTMLButtonElement);
  if (index < 0) return;
  event.preventDefault();
  const step = event.key === 'ArrowLeft' || event.key === 'ArrowUp' ? -1 : 1;
  const next = options[(index + step + options.length) % options.length];
  next.focus();
  next.click();
}

/**
 * The toast position picker is a 3x3 grid with the center cell empty; arrows step
 * along the matching row or column, skipping the missing center and wrapping around.
 */
export function handleToastPositionKeyDown(event: KeyboardEvent<HTMLDivElement>) {
  if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(event.key)) return;
  const buttons = Array.from(
    event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="radio"]')
  );
  const current = buttons.findIndex((button) => button === document.activeElement);
  if (current < 0) return;
  event.preventDefault();
  const row = Number(buttons[current].dataset.row);
  const col = Number(buttons[current].dataset.col);
  const rowStep = event.key === 'ArrowUp' ? -1 : event.key === 'ArrowDown' ? 1 : 0;
  const colStep = event.key === 'ArrowLeft' ? -1 : event.key === 'ArrowRight' ? 1 : 0;
  let next: HTMLButtonElement | undefined;
  for (let step = 1; step <= 3 && !next; step += 1) {
    const nextRow = (row + rowStep * step + 3) % 3;
    const nextCol = (col + colStep * step + 3) % 3;
    next = buttons.find(
      (button) => Number(button.dataset.row) === nextRow && Number(button.dataset.col) === nextCol
    );
  }
  if (next) {
    next.focus();
    next.click();
  }
}
