import { useState, useCallback, useEffect, useRef } from 'react';
import * as concordanceService from '../services/concordanceService';
import type { CrossReferenceWithText } from '../types/concordance';
import { createLatestRequest } from '../utils/latestRequest';

export function useCrossReferences() {
  const [refs, setRefs] = useState<CrossReferenceWithText[]>([]);
  const [loading, setLoading] = useState(false);
  const reqRef = useRef(createLatestRequest());

  useEffect(() => {
    const req = reqRef.current;
    return () => {
      req.cancel();
    };
  }, []);

  const loadRefs = useCallback(async (
    bookNumber: number,
    chapter: number,
    verseNumber: number,
    versionId: string = 'kjv'
  ) => {
    const id = reqRef.current.begin();
    setRefs([]);
    setLoading(true);
    try {
      const data = await concordanceService.getCrossReferences(bookNumber, chapter, verseNumber, versionId);
      if (reqRef.current.isLatest(id)) setRefs(data);
    } catch (e) {
      console.error('[useCrossReferences] Failed to load cross refs:', e);
    } finally {
      if (reqRef.current.isLatest(id)) setLoading(false);
    }
  }, []);

  return {
    refs,
    loading,
    loadRefs,
  };
}
