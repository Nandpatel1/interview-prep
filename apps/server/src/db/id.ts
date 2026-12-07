import { monotonicFactory } from 'ulid';

/** Monotonic ULIDs: ids created in the same millisecond still sort in creation order. */
export const newId = monotonicFactory();
