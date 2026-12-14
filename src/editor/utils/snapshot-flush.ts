import type { SheetBinding } from '../../sheet-binding/binding';

/**
 * Takes a snapshot after the binding writes the edits already committed on
 * screen. Formula results still waiting to be written are not included.
 */
export function flushedSnapshot<T>(
  binding: Pick<SheetBinding, 'flush'> | null | undefined,
  take: () => T,
): T {
  binding?.flush();
  return take();
}
