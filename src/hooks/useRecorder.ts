import { useState, useRef, useEffect, useCallback } from 'react';
import { useAudioRecorder, requestRecordingPermissionsAsync, setAudioModeAsync, RecordingOptions } from 'expo-audio';
import { Platform } from 'react-native';
import * as recordingService from '../services/recordingService';
import { transcribeAudio, loadWhisperModel } from '../ai/whisperEngine';
import { getDatabase, isDatabaseInitialized } from '../services/database';
import type { Recording } from '../types/user';

const RECORDING_OPTIONS_16KHZ_MONO: RecordingOptions = {
  isMeteringEnabled: true,
  extension: Platform.OS === 'ios' ? '.wav' : '.m4a',
  sampleRate: 16000,
  numberOfChannels: 1,
  bitRate: 128000,
  android: {
    extension: '.m4a',
    outputFormat: 'mpeg4',
    audioEncoder: 'aac',
    sampleRate: 16000,
  },
  ios: {
    extension: '.wav',
    outputFormat: 'lpcm',
    audioQuality: 96,
    sampleRate: 16000,
    linearPCMBitDepth: 16,
    linearPCMIsBigEndian: false,
    linearPCMIsFloat: false,
  },
  web: {
    mimeType: 'audio/webm',
    bitsPerSecond: 128000,
  },
};

export function useRecorder() {
  const [isRecording, setIsRecording] = useState(false);
  const [durationSecs, setDurationSecs] = useState(0);
  const [transcribing, setTranscribing] = useState(false);
  const timerRef = useRef<any>(null);
  const startTimeRef = useRef<number>(0);
  const mountedRef = useRef(true); // Guard against state updates after unmount

  const recorder = useAudioRecorder(RECORDING_OPTIONS_16KHZ_MONO);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      if (timerRef.current) clearInterval(timerRef.current);
      try {
        if (recorder.isRecording) {
          recorder.stop().catch(() => {});
        }
      } catch (e) {
        // safe ignore on unmount
      }
    };
  }, [recorder]);

  const startRecording = useCallback(async () => {
    try {
      const permission = await requestRecordingPermissionsAsync();
      if (!permission.granted) {
        throw new Error('Microphone permission not granted');
      }

      await setAudioModeAsync({
        allowsRecording: true,
        playsInSilentMode: true,
      });

      await recorder.prepareToRecordAsync();
      recorder.record();

      startTimeRef.current = Date.now();
      setIsRecording(true);
      setDurationSecs(0);

      if (timerRef.current) clearInterval(timerRef.current);
      timerRef.current = setInterval(() => {
        const elapsed = Math.floor((Date.now() - startTimeRef.current) / 1000);
        setDurationSecs(elapsed);
      }, 1000);
    } catch (e) {
      console.error('[useRecorder] Failed to start recording:', e);
      throw e;
    }
  }, [recorder]);

  /**
   * Transcribe a saved memo. Without a downloaded Whisper model the memo is kept
   * with status 'needs_model' and an empty transcript; nothing is invented.
   */
  const transcribeInBackground = useCallback(async (recordId: string, uri: string) => {
    if (mountedRef.current) setTranscribing(true);
    try {
      // 1. Check database for any downloaded Whisper model path
      let whisperModelPath = '';
      try {
        // getDatabase() is synchronous — do NOT await it
        if (isDatabaseInitialized()) {
          const db = getDatabase();
          const rows = await db.getAllAsync<{ file_path: string }>(
            "SELECT file_path FROM ai_models WHERE model_type = 'whisper' AND is_downloaded = 1 LIMIT 1"
          );
          if (rows && rows.length > 0) {
            whisperModelPath = rows[0].file_path;
          }
        }
      } catch (e) {
        console.warn('[useRecorder] Failed to query downloaded whisper model path:', e);
      }

      // Ensure Whisper engine is initialized (no-op if this model is already loaded)
      const hasModel = await loadWhisperModel(whisperModelPath);
      if (!hasModel) {
        await recordingService.updateRecordingTranscript(recordId, '', 'needs_model');
        return;
      }

      await recordingService.updateRecordingTranscript(recordId, '', 'processing');

      // 2. Perform transcription
      const text = await transcribeAudio(uri);

      // 3. Save transcript to SQLite
      await recordingService.updateRecordingTranscript(recordId, text, 'done');
    } catch (err) {
      console.error('[useRecorder] Background transcription failed:', err);
      try {
        await recordingService.updateRecordingTranscript(
          recordId,
          err instanceof Error ? err.message : 'Transcription failed',
          'failed'
        );
      } catch (updateErr) {
        console.error('[useRecorder] Failed to save transcription failure:', updateErr);
      }
    } finally {
      // Guard: only update state if component is still mounted
      if (mountedRef.current) setTranscribing(false);
    }
  }, []);

  /** Transcribe an existing memo, e.g. one saved as 'needs_model' before the model was downloaded */
  const transcribeRecording = useCallback(
    (recording: Pick<Recording, 'id' | 'localFilePath'>) =>
      transcribeInBackground(recording.id, recording.localFilePath),
    [transcribeInBackground]
  );

  const stopRecording = useCallback(async (
    title: string,
    linkedBook: number | null = null,
    linkedChapter: number | null = null,
    linkedVerse: number | null = null
  ) => {
    if (!isRecording) return null;

    if (timerRef.current) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }

    try {
      await recorder.stop();
      await setAudioModeAsync({
        allowsRecording: false,
        playsInSilentMode: true,
      }).catch(() => {});
      const uri = recorder.uri || '';
      if (!uri) {
        throw new Error('No audio file was saved by the recorder');
      }
      const calculatedDuration = startTimeRef.current > 0 
        ? Math.max(1, Math.round((Date.now() - startTimeRef.current) / 1000))
        : durationSecs;
      const finalDuration = calculatedDuration;

      setIsRecording(false);
      setDurationSecs(0);
      startTimeRef.current = 0;

      // Log metadata to local SQLite
      const record = await recordingService.addRecording(
        title,
        uri,
        finalDuration,
        linkedBook,
        linkedChapter,
        linkedVerse
      );

      // Trigger asynchronous transcription via Whisper
      transcribeInBackground(record.id, uri);

      return record;
    } catch (e) {
      console.error('[useRecorder] Failed to stop recording:', e);
      setIsRecording(false);
      setDurationSecs(0);
      throw e;
    }
  }, [isRecording, durationSecs, recorder, transcribeInBackground]);

  return {
    isRecording,
    durationSecs,
    transcribing,
    start: startRecording,
    stop: stopRecording,
    transcribeRecording,
  };
}
