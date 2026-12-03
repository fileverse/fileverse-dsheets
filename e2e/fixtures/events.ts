import type { Page } from '@playwright/test';

export const FAILING_EVENTS = [
  'self-check-mismatch',
  'axis-mismatch',
  'apply-failed',
  'unknown-patch',
  'load-failed',
];
export type StoreEvent = {
  type: string;
  tab?: string;
  cells?: number;
  [k: string]: unknown;
};
type Entry = { label: string; at: number; event: StoreEvent };

export class EventLog {
  private entries: Entry[] = [];

  record(label: string, event: StoreEvent, at = Date.now()) {
    this.entries.push({ label, at, event });
  }

  attach(page: Page, label: string) {
    page.on('console', (msg) => {
      const text = msg.text();
      if (!text.startsWith('[sheet-store] ')) return;
      try {
        this.record(label, JSON.parse(text.slice('[sheet-store] '.length)));
      } catch {
        this.record(label, { type: 'unparsed' });
      }
    });
  }

  seen(label: string, after: number, type: string, tab?: string) {
    return this.entries.some(
      (e) =>
        e.label === label &&
        e.at >= after &&
        e.event.type === type &&
        (tab === undefined || e.event.tab === tab),
    );
  }

  all(label?: string) {
    return this.entries
      .filter((e) => !label || e.label === label)
      .map((e) => e.event);
  }

  failing(label?: string) {
    return this.all(label)
      .map((e) => e.type)
      .filter((t) => FAILING_EVENTS.includes(t));
  }

  counts(label?: string) {
    const out: Record<string, number> = {};
    for (const e of this.all(label)) out[e.type] = (out[e.type] ?? 0) + 1;
    return out;
  }

  async waitForSelfCheck(
    label: string,
    after: number,
    timeoutMs: number,
    tab?: string,
  ) {
    const until = Date.now() + timeoutMs;
    while (Date.now() < until) {
      if (this.seen(label, after, 'self-check', tab)) return true;
      await new Promise((r) => setTimeout(r, 200));
    }
    return false;
  }
}
