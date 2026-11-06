const METHOD = 'windowSession.state';
const EVENT = 'windowSession.stateChanged';

const clone = value => structuredClone(value);
const initialState = owner => ({ owner, revision: -1, generation: null, enabled: false, records: [] });

export function createWindowSessionState(messages, { owner, main = false } = {}) {
  let state = initialState(owner);
  const notify = () => messages.emit(EVENT, state).catch(() => {});
  let stopRequest = () => {};
  let stopEvent = () => {};
  if (main) {
    stopRequest = messages.handle(METHOD, () => clone(state));
    stopEvent = messages.on(EVENT, payload => {
      if (payload?.owner !== owner) return;
      state = clone({ ...payload, records: Array.isArray(payload.records) ? payload.records : [] });
    });
  } else {
    stopEvent = messages.on(EVENT, payload => {
      if (payload?.owner === owner) state = clone(payload);
    });
  }
  return {
    main,
    read: () => clone(state),
    write(next) {
      state = clone({ ...next, owner, records: Array.isArray(next.records) ? next.records : [] });
      if (main) void notify();
      else void messages.emit(EVENT, state).catch(() => {});
      return clone(state);
    },
    async hydrate() {
      if (!main) state = clone(await messages.request('main', METHOD, null));
      return clone(state);
    },
    dispose() { stopRequest(); stopEvent(); },
  };
}

export { METHOD as WINDOW_SESSION_STATE_METHOD, EVENT as WINDOW_SESSION_STATE_EVENT };
