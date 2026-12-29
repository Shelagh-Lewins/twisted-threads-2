import { useCallback, useEffect, useMemo, useState } from 'react';
import { Meteor } from 'meteor/meteor';
import { ReactiveVar } from 'meteor/reactive-var';

export default function usePatternSubscription(patternId) {
  const [attempt, setAttempt] = useState(0);
  const [subscription, setSubscription] = useState();
  const request = useMemo(() => ({ patternId, attempt }), [patternId, attempt]);
  const retryPattern = useCallback(
    () => setAttempt((current) => current + 1),
    [],
  );

  useEffect(() => {
    if (!request.patternId) return undefined;

    const failed = new ReactiveVar(false);
    let active = true;
    const handle = Meteor.subscribe('pattern', request.patternId, {
      onStop(error) {
        if (active && error) failed.set(true);
      },
    });
    setSubscription({ request, handle, failed });

    return () => {
      active = false;
      handle.stop();
    };
  }, [request]);

  return {
    patternSubscription:
      subscription?.request === request ? subscription : undefined,
    retryPattern,
  };
}
