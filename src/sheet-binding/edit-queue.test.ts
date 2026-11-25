import { describe, expect, it } from 'vitest';
import { EditQueue } from './edit-queue';

describe('EditQueue', () => {
  it('sends an edit once when its updater runs twice', () => {
    const sent: string[] = [];
    const queue = new EditQueue<string>((v) => sent.push(v));
    const fill = queue.reserve();
    fill('first run');
    fill('second run');
    queue.flush();
    queue.flush();
    expect(sent).toEqual(['second run']);
  });

  it('keeps call order when a later updater runs first', () => {
    const sent: string[] = [];
    const queue = new EditQueue<string>((v) => sent.push(v));
    const a = queue.reserve();
    const b = queue.reserve();
    b('b');
    queue.flush();
    expect(sent).toEqual([]);
    a('a');
    queue.flush();
    expect(sent).toEqual(['a', 'b']);
    expect(queue.pending).toBe(0);
  });

  it('a filled edit that changes nothing is not pending, so an update React drops does not hold the queue', () => {
    const sent: string[] = [];
    const queue = new EditQueue<string>(
      (value) => sent.push(value),
      (value) => value === '',
    );
    queue.reserve()('');
    expect(queue.pending).toBe(0);
    const fill = queue.reserve();
    expect(queue.pending).toBe(1);
    fill('edit');
    expect(queue.pending).toBe(1);
    queue.flush();
    expect(sent).toEqual(['', 'edit']);
    expect(queue.pending).toBe(0);
  });

  it('drops only the unfilled slots reserved before the mark, and keeps the order of the rest', () => {
    const sent: string[] = [];
    const queue = new EditQueue<string>((value) => sent.push(value));
    queue.reserve();
    queue.reserve()('old');
    queue.mark();
    const later = queue.reserve();
    queue.reserve()('after');
    queue.abandonUnfilled();
    expect(sent).toEqual(['old']);
    expect(queue.pending).toBe(2);
    later('new');
    queue.flush();
    expect(sent).toEqual(['old', 'new', 'after']);
    expect(queue.pending).toBe(0);
  });
});
