import { toast } from '@fileverse/ui';
import { errorName } from '../../sheet-binding/binding';

const showImportFailed = () =>
  toast({
    title: 'Import failed',
    variant: 'error',
    showCloseButton: true,
  });

/** Runs an import the user started in the editor; a failed one tells them. */
export async function catchImportFailure(
  run: () => unknown,
  notify: () => void = showImportFailed,
): Promise<void> {
  try {
    await run();
  } catch (error) {
    console.error('[dsheet] import failed', errorName(error));
    notify();
  }
}
