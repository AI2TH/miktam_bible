import { useState, useEffect, useCallback, useRef } from 'react';
import * as noteService from '../services/noteService';
import type { Note } from '../types/user';
import { createLatestRequest } from '../utils/latestRequest';

export function useNotes(options: { autoFetch?: boolean } = {}) {
  const { autoFetch = true } = options;
  const [notes, setNotes] = useState<(Note & { bookName: string })[]>([]);
  const [loading, setLoading] = useState(false);
  const reqRef = useRef(createLatestRequest());

  useEffect(() => {
    const req = reqRef.current;
    return () => {
      req.cancel();
    };
  }, []);

  const fetchNotes = useCallback(async () => {
    const id = reqRef.current.begin();
    setLoading(true);
    try {
      const data = await noteService.getAllNotes();
      if (reqRef.current.isLatest(id)) setNotes(data);
    } catch (e) {
      console.error('[useNotes] Failed to fetch notes:', e);
    } finally {
      if (reqRef.current.isLatest(id)) setLoading(false);
    }
  }, []);

  const save = useCallback(async (
    versionId: string,
    bookNumber: number,
    chapter: number,
    verseNumber: number | null,
    content: string
  ) => {
    try {
      const newNote = await noteService.addNote(versionId, bookNumber, chapter, verseNumber, content);
      await fetchNotes();
      return newNote;
    } catch (e) {
      console.error('[useNotes] Failed to save note:', e);
      throw e;
    }
  }, [fetchNotes]);

  const edit = useCallback(async (id: string, content: string) => {
    try {
      await noteService.updateNote(id, content);
      await fetchNotes();
    } catch (e) {
      console.error('[useNotes] Failed to edit note:', e);
      throw e;
    }
  }, [fetchNotes]);

  const remove = useCallback(async (id: string) => {
    try {
      await noteService.deleteNote(id);
      await fetchNotes();
    } catch (e) {
      console.error('[useNotes] Failed to remove note:', e);
      throw e;
    }
  }, [fetchNotes]);

  const getNote = useCallback(async (
    bookNumber: number,
    chapter: number,
    verseNumber: number | null
  ) => {
    try {
      return await noteService.getNoteForVerse(bookNumber, chapter, verseNumber);
    } catch (e) {
      console.error('[useNotes] Failed to load note:', e);
      return null;
    }
  }, []);

  const search = useCallback(async (query: string) => {
    if (!query.trim()) {
      await fetchNotes();
      return;
    }
    const id = reqRef.current.begin();
    setLoading(true);
    try {
      const data = await noteService.searchNotes(query);
      if (reqRef.current.isLatest(id)) setNotes(data);
    } catch (e) {
      console.error('[useNotes] Failed to search notes:', e);
    } finally {
      if (reqRef.current.isLatest(id)) setLoading(false);
    }
  }, [fetchNotes]);

  useEffect(() => {
    if (autoFetch) {
      fetchNotes();
    }
  }, [autoFetch, fetchNotes]);

  return {
    notes,
    loading,
    save,
    edit,
    remove,
    getNote,
    search,
    refetch: fetchNotes,
  };
}
