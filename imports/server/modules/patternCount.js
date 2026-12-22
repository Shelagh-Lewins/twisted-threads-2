import { Meteor } from 'meteor/meteor';
import { Patterns } from '../../modules/collection';

const observers = new Map();
const countsInFlight = new Map();
const OBSERVER_IDLE_MS = 30000;
let revision = 0;

function observeChanges(selector, listeners) {
  let initialized = false;
  const changed = () => {
    if (!initialized) return;
    revision += 1;
    listeners.forEach((listener) => listener());
  };
  return Patterns.find(selector, {
    fields: {
      createdBy: 1,
      isPublic: 1,
      numberOfTablets: 1,
      tags: 1,
      name: 1,
      nameSort: 1,
      threadColorCount: 1,
      hasIdlePicks: 1,
      hasMissedHole: 1,
      isTwistNeutral: 1,
      willRepeat: 1,
      holes: 1,
      patternType: 1,
    },
  })
    .observeChangesAsync({
      added: changed,
      changed,
      removed: changed,
    })
    .then((handle) => {
      initialized = true;
      return handle;
    });
}

function watchPatternChanges(viewerId, listener) {
  // Share the public cursor across all viewers. Observe private patterns only
  // for owners with an active count.
  const selector = viewerId
    ? { createdBy: viewerId, isPublic: { $ne: true } }
    : { isPublic: true };
  let entry = observers.get(viewerId);
  if (!entry) {
    const listeners = new Set();
    const ready = observeChanges(selector, listeners);
    entry = { listeners, ready };
    observers.set(viewerId, entry);
    void ready.catch(() => {
      if (observers.get(viewerId) === entry) observers.delete(viewerId);
    });
  }

  if (entry.stopTimer !== undefined) {
    Meteor.clearTimeout(entry.stopTimer);
    entry.stopTimer = undefined;
  }
  entry.listeners.add(listener);

  return {
    ready: entry.ready,
    stop() {
      entry.listeners.delete(listener);
      if (entry.listeners.size !== 0 || observers.get(viewerId) !== entry)
        return;

      // Keep the cursor warm while a viewer changes filters or routes.
      entry.stopTimer = Meteor.setTimeout(() => {
        observers.delete(viewerId);
        void entry.ready.then(
          (handle) => handle.stop(),
          () => {},
        );
      }, OBSERVER_IDLE_MS);
    },
  };
}

function countPatterns(selector) {
  const key = JSON.stringify([revision, selector], (_key, value) =>
    value instanceof RegExp
      ? { source: value.source, flags: value.flags }
      : value,
  );
  if (!countsInFlight.has(key)) {
    countsInFlight.set(
      key,
      Patterns.find(selector)
        .countAsync()
        .finally(() => {
          countsInFlight.delete(key);
        }),
    );
  }
  return countsInFlight.get(key);
}

export async function publishPatternCount(publication, countId, selector) {
  let stopped = false;
  let count;
  let running = true;
  let dirty = false;
  let timer;

  const refresh = async () => {
    timer = undefined;
    running = true;
    try {
      const nextCount = await countPatterns(selector);
      if (!stopped && count !== nextCount) {
        count = nextCount;
        publication.changed('patternCounts', countId, { count });
      }
    } catch (error) {
      if (!stopped) publication.error(error);
    } finally {
      running = false;
      if (dirty) schedule();
    }
  };

  function schedule() {
    if (stopped) return;
    dirty = true;
    if (!running && timer === undefined) {
      timer = Meteor.setTimeout(() => {
        dirty = false;
        void refresh();
      }, 100);
    }
  }

  const watchers = [watchPatternChanges(undefined, schedule)];
  if (publication.userId) {
    watchers.push(watchPatternChanges(publication.userId, schedule));
  }
  publication.onStop(() => {
    stopped = true;
    watchers.forEach((watcher) => watcher.stop());
    if (timer !== undefined) Meteor.clearTimeout(timer);
  });

  try {
    await Promise.all(watchers.map((watcher) => watcher.ready));
    if (stopped) return;
    count = await countPatterns(selector);
    if (stopped) return;

    publication.added('patternCounts', countId, { count });
    publication.ready();
  } finally {
    running = false;
    if (dirty) schedule();
  }
}
