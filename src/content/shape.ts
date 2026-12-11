// A decoded type is untyped until read, and getArray types it for good, so the
// shape is checked before any read.
type RawType = { _map: Map<string, unknown>; _start: unknown };

export const hasListContent = (type: unknown) =>
  (type as RawType)._start !== null;

export const isMapShaped = (type: unknown) =>
  (type as RawType)._map.size > 0 && !hasListContent(type);
