import { useCallback, useEffect, useState } from 'react';
import { api } from './api.js';

/** Which questions of an interview are saved to workbooks: { "roundId:index": [workbookId, ...] }. */
export function useSessionSaved(sessionId) {
  const [saved, setSavedMap] = useState({});
  useEffect(() => {
    if (!sessionId) return;
    let live = true;
    api.sessionSaved(sessionId)
      .then(({ saved: s }) => live && setSavedMap(Object.fromEntries(Object.entries(s).map(([k, v]) => [k, v.workbookIds]))))
      .catch(() => {});
    return () => { live = false; };
  }, [sessionId]);
  const get = useCallback((roundId, index) => saved[`${roundId}:${index}`] || [], [saved]);
  const set = useCallback((roundId, index, ids) => setSavedMap((m) => ({ ...m, [`${roundId}:${index}`]: ids })), []);
  return [get, set];
}
