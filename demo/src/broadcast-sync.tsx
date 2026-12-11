import { useEffect } from 'react';
import * as Y from 'yjs';

const REMOTE = 'remote';

type Message =
  | { type: 'hello'; sv: Uint8Array }
  | { type: 'want'; sv: Uint8Array }
  | { type: 'update'; update: Uint8Array };

/**
 * Demo only: keeps the Y.Docs of tabs that show the same sheet in step over a
 * BroadcastChannel, standing in for the collaboration server. A new tab says
 * hello with its state vector; the others send what it lacks and ask for what
 * they lack. Updates arrive with origin 'remote', as from the server.
 */
export function BroadcastSync({ ydoc, room }: { ydoc?: Y.Doc | null; room: string }) {
  useEffect(() => {
    if (!ydoc) return undefined;
    const channel = new BroadcastChannel(`dsheet-demo:${room}`);
    const post = (message: Message) => channel.postMessage(message);
    const onUpdate = (update: Uint8Array, origin: unknown) => {
      if (origin !== REMOTE) post({ type: 'update', update });
    };
    channel.onmessage = (event: MessageEvent<Message>) => {
      const message = event.data;
      if (message.type === 'update') {
        Y.applyUpdate(ydoc, message.update, REMOTE);
        return;
      }
      post({ type: 'update', update: Y.encodeStateAsUpdate(ydoc, message.sv) });
      if (message.type === 'hello')
        post({ type: 'want', sv: Y.encodeStateVector(ydoc) });
    };
    ydoc.on('update', onUpdate);
    post({ type: 'hello', sv: Y.encodeStateVector(ydoc) });
    return () => {
      ydoc.off('update', onUpdate);
      channel.close();
    };
  }, [ydoc, room]);
  return null;
}
