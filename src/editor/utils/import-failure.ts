import { toast } from '@fileverse/ui';
import { errorName } from '../../sheet-binding/binding';

const showImportFailed = () =>
  toast({
    title: 'Import failed',
    variant: 'error',
    showCloseButton: true,
  });

const announced = new WeakSet<object>();

/** An importer that has shown its own message marks the error it throws. */
export function markImportFailureShown<T>(error: T): T {
  if (typeof error === 'object' && error !== null) announced.add(error);
  return error;
}

/**
 * Runs an import the user started in the editor; a failed one tells them,
 * unless the importer already has.
 */
export async function catchImportFailure(
  run: () => unknown,
  notify: () => void = showImportFailed,
): Promise<void> {
  try {
    await run();
  } catch (error) {
    console.error('[dsheet] import failed', errorName(error));
    if (!announced.has(error as object)) notify();
  }
}
