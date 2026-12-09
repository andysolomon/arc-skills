// The claim's states and steps in the words of someone who uses Notes. Colors and words only: what breaks comes from TLC.
const mine = 'k1'; // one note's life. The other one's steps change nothing here.

const state = (v) => {
  const inList = v.loaded.set.includes(mine), stored = v.stored[mine] > 0;
  if (v.stored[mine] > 1) return 'Stored twice';
  if (v.unminted.set.includes(mine) || v.draftKey === mine) return 'Being typed';
  if (v.phase[mine] === 'Saving') return stored ? 'Saving, and already stored' : 'Saving';
  if (v.phase[mine] === 'Saved') return 'Marked saved';
  if (v.phase[mine] === 'Failed') return stored ? 'Marked not saved, but stored' : 'Marked not saved, with Retry';
  return inList ? 'An ordinary note' : 'Not on the screen';
};

const step = (action, from, to) => ({
  Minted: 'the app makes a key for the next note',
  Submit: 'you press Add',
  Retry: 'you press Retry',
  ServerStores: from.stored[mine] > 0 ? 'another copy reaches the server' : from.phase[mine] === 'Saving' ? 'the server stores it' : 'a late copy reaches the server',
  SendPost: 'the app sends it',
  LosePost: 'the network loses a copy',
  SaveSucceeded: 'the reply arrives',
  SaveFailed: 'no reply comes',
  FetchSucceeded: 'the list loads and has it',
})[action] ?? action;

const group = (v) => {
  const s = state(v);
  return s === 'Stored twice' ? null : s === 'Being typed' ? 'yours' : s.startsWith('Saving') ? 'waiting' : s.includes('not saved') ? 'needs you' : 'done';
};

export const charts = [
  { title: 'The life of one note', state, step, group, colors: { yours: 'tan', waiting: 'yellow', 'needs you': 'orange', done: 'teal' } },
  {
    title: 'The connection',
    state: (v) => ({ Loading: 'Loading', Failure: 'Unreachable', Success: 'Up to date', Refreshing: 'Up to date, checking', Stale: 'Reconnecting' })[v.list],
    step: (action) => ({ Tick: 'five seconds pass', FetchSucceeded: 'the list arrives', FetchFailed: 'the load fails' })[action] ?? action,
  },
];
