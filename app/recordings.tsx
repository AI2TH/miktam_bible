import React, { useEffect, useState } from 'react';
import {
  View,
  StyleSheet,
  FlatList,
  TextInput,
  TouchableOpacity,
  Alert,
  AppState,
  ActivityIndicator,
  ScrollView,
  Share,
  KeyboardAvoidingView,
  Platform,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import * as FileSystem from 'expo-file-system/legacy';
import * as Sharing from 'expo-sharing';
import { useTheme } from '../src/theme';
import { Header } from '../src/components/shared/Header';
import { Card } from '../src/components/ui/Card';
import { Button } from '../src/components/ui/Button';
import { Text } from '../src/components/ui/Text';
import { Divider } from '../src/components/ui/Divider';
import { RecordButton } from '../src/components/recorder/RecordButton';
import { PlayButton } from '../src/components/recorder/PlayButton';
import { useRecorder } from '../src/hooks/useRecorder';
import { useReaderStore, CHAPTERS_PER_BOOK } from '../src/stores/readerStore';
import * as recordingService from '../src/services/recordingService';
import type { Recording } from '../src/types/user';
import { BOOK_NAMES } from '../src/utils/constants';
import { getBookName } from '../src/utils/bookTranslations';
import { BottomSheet } from '../src/components/ui/BottomSheet';
import { format } from 'date-fns';
import { Ionicons } from '@expo/vector-icons';
import { getAvailableModels, downloadModel } from '../src/ai/modelManager';
import type { AIModel } from '../src/types/ai';

function formatRecordedAt(raw: string): string {
  try {
    const normalized = raw.includes('T') ? raw : `${raw.replace(' ', 'T')}Z`;
    const parsed = new Date(normalized);
    if (isNaN(parsed.getTime())) return raw;
    return format(parsed, 'MMM dd, yyyy · h:mm a');
  } catch {
    return raw;
  }
}

export default function RecordingsScreen() {
  const { colors, spacing, borderRadius } = useTheme();
  const { currentBookNumber, currentChapter, currentVersionId } = useReaderStore();
  const { isRecording, durationSecs, transcribing, start, stop, transcribeRecording } = useRecorder();

  const [recordings, setRecordings] = useState<Recording[]>([]);
  const [title, setTitle] = useState('');
  const [expandedId, setExpandedId] = useState<string | null>(null);

  // Selector states for new recording
  const [selectedBookNumber, setSelectedBookNumber] = useState<number>(currentBookNumber);
  const [selectedChapter, setSelectedChapter] = useState<number>(currentChapter);
  const [bookSelectorVisible, setBookSelectorVisible] = useState(false);
  const [chapterSelectorVisible, setChapterSelectorVisible] = useState(false);

  // Edit topic & scripture link modal state
  const [editingItem, setEditingItem] = useState<Recording | null>(null);
  const [editTitle, setEditTitle] = useState('');
  const [editBook, setEditBook] = useState<number | null>(null);
  const [editChapter, setEditChapter] = useState<number | null>(null);
  const [savingEdit, setSavingEdit] = useState(false);

  // Sync state if store updates (e.g. initial mount)
  useEffect(() => {
    setSelectedBookNumber(currentBookNumber);
    setSelectedChapter(currentChapter);
  }, [currentBookNumber, currentChapter]);

  const fetchList = async () => {
    try {
      const all = await recordingService.getAllRecordings();
      setRecordings(all);
    } catch (e) {
      console.error(e);
    }
  };

  // Speech (Whisper) model state, for memos saved as 'needs_model'
  const [whisperModel, setWhisperModel] = useState<AIModel | null>(null);
  const [whisperDownloadPct, setWhisperDownloadPct] = useState<number | null>(null);

  const loadWhisperModelInfo = async () => {
    try {
      const models = await getAvailableModels();
      setWhisperModel(models.find((m) => m.modelType === 'whisper') ?? null);
    } catch (e) {
      console.warn('[Recordings] Failed to load speech model info:', e);
    }
  };

  useEffect(() => {
    fetchList();
    loadWhisperModelInfo();
  }, []);

  const handleDownloadWhisper = async () => {
    if (!whisperModel || whisperDownloadPct !== null) return;
    try {
      setWhisperDownloadPct(0);
      await downloadModel(whisperModel.id, (prog) => setWhisperDownloadPct(prog.percentage));
      await loadWhisperModelInfo();
      Alert.alert('Speech model ready', 'Tap "Transcribe now" on a memo to transcribe it.');
    } catch (e: any) {
      console.error('[Recordings] Failed to download speech model:', e);
      Alert.alert('Download Error', `Failed to download the speech model: ${e?.message || 'Unknown error'}`);
    } finally {
      setWhisperDownloadPct(null);
    }
  };

  const handleTranscribeNow = (item: Recording) => {
    setRecordings((prev) =>
      prev.map((r) => (r.id === item.id ? { ...r, transcriptionStatus: 'processing' } : r))
    );
    transcribeRecording(item).finally(fetchList);
  };

  const speechModelSizeMb = Math.round(whisperModel?.fileSizeMb ?? 140);

  const hasProcessing = recordings.some((r) => r.transcriptionStatus === 'processing');

  useEffect(() => {
    if (!hasProcessing) return;
    let timer: ReturnType<typeof setInterval> | null = null;

    const startPolling = () => {
      if (timer) return;
      timer = setInterval(() => {
        fetchList();
      }, 3000);
    };
    const stopPolling = () => {
      if (!timer) return;
      clearInterval(timer);
      timer = null;
    };

    if (AppState.currentState === 'active') {
      startPolling();
    }

    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') {
        fetchList();
        startPolling();
      } else {
        stopPolling();
      }
    });

    return () => {
      stopPolling();
      sub.remove();
    };
  }, [hasProcessing]);

  const handleStart = async () => {
    try {
      await start();
    } catch (e) {
      Alert.alert('Microphone Error', 'Please grant microphone access in Settings to record voice reflections.');
    }
  };

  const handleStop = async () => {
    const finalTitle =
      title.trim() || `Reflection on ${getBookName(selectedBookNumber, currentVersionId)} ${selectedChapter}`;
    try {
      await stop(finalTitle, selectedBookNumber, selectedChapter, null);
      setTitle('');
      fetchList();
    } catch (e) {
      Alert.alert('Error', 'Failed to save recording.');
    }
  };

  const openEditSheet = (item: Recording) => {
    setEditingItem(item);
    setEditTitle(item.title);
    setEditBook(item.linkedBook ?? null);
    setEditChapter(item.linkedChapter ?? null);
  };

  const handleSaveEdit = async () => {
    if (!editingItem) return;
    const cleaned = editTitle.trim();
    if (!cleaned) {
      Alert.alert('Topic Required', 'Please enter a topic or title for this reflection.');
      return;
    }
    setSavingEdit(true);
    try {
      await recordingService.updateRecording(editingItem.id, {
        title: cleaned,
        linkedBook: editBook,
        linkedChapter: editBook ? (editChapter || 1) : null,
        linkedVerse: editingItem.linkedBook === editBook && editingItem.linkedChapter === editChapter ? editingItem.linkedVerse : null,
      });
      setEditingItem(null);
      await fetchList();
    } catch (e) {
      console.error('[Recordings] Failed to update memo:', e);
      Alert.alert('Error', 'Could not update the reflection topic.');
    } finally {
      setSavingEdit(false);
    }
  };

  const shareAudioFile = async (item: Recording) => {
    try {
      if (!(await Sharing.isAvailableAsync())) {
        Alert.alert('Sharing Unavailable', 'File sharing is not supported on this device.');
        return;
      }
      const isWav = item.localFilePath.toLowerCase().endsWith('.wav');
      await Sharing.shareAsync(item.localFilePath, {
        dialogTitle: item.title,
        mimeType: isWav ? 'audio/wav' : 'audio/mp4',
        UTI: isWav ? 'com.microsoft.waveform-audio' : 'public.mpeg-4-audio',
      });
    } catch (e: any) {
      console.error('[Recordings] Share audio failed:', e);
      Alert.alert('Share Error', e?.message || 'Failed to share the audio recording.');
    }
  };

  const shareTextSummary = async (item: Recording) => {
    const bookName = item.linkedBook ? getBookName(item.linkedBook, currentVersionId) : '';
    const refPart = bookName ? `\nScripture: ${bookName} ${item.linkedChapter}${item.linkedVerse ? `:${item.linkedVerse}` : ''}` : '';
    const transcriptPart = item.transcript ? `\n\nTranscript:\n"${item.transcript}"` : '';
    const msg = `🎙️ ${item.title}${refPart}${transcriptPart}\n\nShared via Miktam Bible`;
    try {
      await Share.share({ message: msg, title: item.title });
    } catch (e) {
      console.error('[Recordings] Share text failed:', e);
    }
  };

  const handleShare = async (item: Recording) => {
    let audioExists = false;
    if (item.localFilePath) {
      try {
        const info = await FileSystem.getInfoAsync(item.localFilePath);
        audioExists = info.exists;
      } catch {
        audioExists = false;
      }
    }

    const hasTranscript = item.transcriptionStatus === 'done' && !!item.transcript?.trim();

    if (audioExists && hasTranscript) {
      Alert.alert('Share Voice Reflection', item.title, [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Share Transcript Text', onPress: () => shareTextSummary(item) },
        { text: 'Share Audio File', onPress: () => shareAudioFile(item) },
      ]);
      return;
    }

    if (audioExists) {
      await shareAudioFile(item);
      return;
    }

    if (hasTranscript) {
      await shareTextSummary(item);
      return;
    }

    Alert.alert('Nothing to Share', 'The audio file for this recording could not be found on this device.');
  };

  const handleDelete = async (id: string) => {
    Alert.alert('Delete Memo', 'Are you sure you want to delete this reflection?', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: async () => {
          try {
            await recordingService.deleteRecording(id);
          } catch (e) {
            console.error('[Recordings] Failed to delete memo:', e);
            Alert.alert('Error', 'Failed to delete the memo.');
          }
          fetchList();
        },
      },
    ]);
  };

  const formatTimer = (s: number) => {
    const mins = Math.floor(s / 60);
    const secs = s % 60;
    return `${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
  };

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: colors.background }]}>
      <Header title="Voice Reflections" showBack={true} />

      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        style={{ flex: 1 }}
      >
        <FlatList
          data={recordings}
          keyExtractor={(item) => item.id}
          contentContainerStyle={{ padding: spacing.base, gap: spacing.md, paddingBottom: spacing['2xl'] }}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
          ListHeaderComponent={
            /* Recording Panel Card */
            <Card style={[styles.recorderCard, { marginBottom: spacing.base }]} bordered>
              <Text variant="h3" color="primary" style={styles.recorderTitle}>
                Record Study Reflection
              </Text>

              <TextInput
                value={title}
                onChangeText={setTitle}
                placeholder="Give this reflection a topic/title (optional)..."
                placeholderTextColor={colors.textTertiary}
                style={[styles.input, { color: colors.textPrimary, borderColor: colors.border }]}
                editable={!isRecording}
              />

              <Text variant="caption" color="textSecondary" style={{ marginBottom: 4 }}>
                Link this recording to:
              </Text>

              <View style={styles.selectorRow}>
                <TouchableOpacity
                  style={[styles.dropdownButton, { borderColor: colors.border, backgroundColor: colors.surfaceMuted }]}
                  onPress={() => !isRecording && setBookSelectorVisible(true)}
                  disabled={isRecording}
                >
                  <Text style={{ color: colors.textPrimary, fontFamily: 'Outfit', fontSize: 14, flex: 1 }} numberOfLines={1}>
                    {getBookName(selectedBookNumber, currentVersionId)}
                  </Text>
                  <Ionicons name="chevron-down" size={14} color={colors.textSecondary} />
                </TouchableOpacity>

                <TouchableOpacity
                  style={[styles.dropdownButton, { borderColor: colors.border, backgroundColor: colors.surfaceMuted, flex: 0, width: 96 }]}
                  onPress={() => !isRecording && setChapterSelectorVisible(true)}
                  disabled={isRecording}
                >
                  <Text style={{ color: colors.textPrimary, fontFamily: 'Outfit', fontSize: 14 }}>
                    Ch {selectedChapter}
                  </Text>
                  <Ionicons name="chevron-down" size={14} color={colors.textSecondary} />
                </TouchableOpacity>
              </View>

              <RecordButton isRecording={isRecording} onPress={isRecording ? handleStop : handleStart} />

              {isRecording && (
                <Text variant="h2" color="error" align="center" style={styles.timerText}>
                  {formatTimer(durationSecs)}
                </Text>
              )}
            </Card>
          }
          renderItem={({ item }) => {
            const isExpanded = expandedId === item.id;
            const formattedDate = formatRecordedAt(item.createdAt);
            const bookName = item.linkedBook ? getBookName(item.linkedBook, currentVersionId) : '';
            const scriptureRef = bookName ? `${bookName} ${item.linkedChapter}${item.linkedVerse ? `:${item.linkedVerse}` : ''}` : '';

            return (
              <Card style={styles.memoCard} bordered>
                <TouchableOpacity activeOpacity={0.8} onPress={() => setExpandedId(isExpanded ? null : item.id)}>
                  <View style={styles.memoHeader}>
                    <View style={{ flex: 1, marginRight: 8 }}>
                      <Text variant="body" style={{ fontWeight: 'bold' }}>
                        {item.title}
                      </Text>
                      <Text variant="caption" color="textSecondary" style={{ marginTop: 2 }}>
                        {formattedDate} · {formatTimer(item.durationSecs)}
                      </Text>
                      {scriptureRef ? (
                        <View style={styles.linkBadge}>
                          <Text variant="caption" color="primary" style={{ fontWeight: '600' }}>
                            🔗 {scriptureRef}
                          </Text>
                        </View>
                      ) : null}
                    </View>
                    <PlayButton uri={item.localFilePath} />
                  </View>
                </TouchableOpacity>

                {/* Action Strip: Edit Topic, Share, Delete */}
                <View style={[styles.memoActionsRow, { borderTopColor: colors.border }]}>
                  <TouchableOpacity
                    onPress={() => openEditSheet(item)}
                    style={[styles.memoActionPill, { backgroundColor: colors.surfaceMuted }]}
                    accessibilityRole="button"
                    accessibilityLabel={`Edit topic for ${item.title}`}
                  >
                    <Ionicons name="pencil-outline" size={14} color={colors.primary} />
                    <Text variant="caption" color="primary" style={{ fontWeight: '600', fontSize: 12 }}>
                      Edit Topic
                    </Text>
                  </TouchableOpacity>

                  <TouchableOpacity
                    onPress={() => handleShare(item)}
                    style={[styles.memoActionPill, { backgroundColor: colors.surfaceMuted }]}
                    accessibilityRole="button"
                    accessibilityLabel={`Share ${item.title}`}
                  >
                    <Ionicons name="share-social-outline" size={14} color={colors.primary} />
                    <Text variant="caption" color="primary" style={{ fontWeight: '600', fontSize: 12 }}>
                      Share
                    </Text>
                  </TouchableOpacity>

                  <View style={{ flex: 1 }} />

                  <TouchableOpacity
                    onPress={() => handleDelete(item.id)}
                    style={[styles.memoActionPill, { backgroundColor: colors.surfaceMuted }]}
                    accessibilityRole="button"
                    accessibilityLabel={`Delete ${item.title}`}
                  >
                    <Ionicons name="trash-outline" size={14} color={colors.error} />
                    <Text variant="caption" color="error" style={{ fontWeight: '600', fontSize: 12 }}>
                      Delete
                    </Text>
                  </TouchableOpacity>
                </View>

                {isExpanded && (
                  <View style={{ marginTop: spacing.sm }}>
                    <Divider style={{ marginVertical: spacing.sm }} />
                    <View style={{ flexDirection: 'row', alignItems: 'center', marginBottom: spacing.xs }}>
                      <Ionicons name="document-text-outline" size={16} color={colors.primary} />
                      <Text variant="caption" color="primary" style={{ fontWeight: 'bold', marginLeft: 4 }}>
                        Transcript
                      </Text>
                    </View>

                    {item.transcriptionStatus === 'done' && item.transcript ? (
                      <Text variant="bodySmall" style={{ fontStyle: 'italic', color: colors.textSecondary }}>
                        &ldquo;{item.transcript}&rdquo;
                      </Text>
                    ) : item.transcriptionStatus === 'processing' ? (
                      <Text variant="bodySmall" color="textTertiary" style={{ fontStyle: 'italic' }}>
                        Whisper is transcribing your audio locally on-device...
                      </Text>
                    ) : item.transcriptionStatus === 'needs_model' ? (
                      <View>
                        {Platform.OS === 'android' ? (
                          <Text variant="bodySmall" color="textTertiary" style={{ fontStyle: 'italic' }}>
                            On-device transcription is not yet available for Android AAC recordings. Audio playback, editing topics, and sharing work fully offline.
                          </Text>
                        ) : (
                          <>
                            <Text variant="bodySmall" color="textTertiary" style={{ fontStyle: 'italic' }}>
                              Transcription needs the speech model ({speechModelSizeMb} MB).
                            </Text>
                            {whisperDownloadPct !== null ? (
                              <View style={[styles.inlineAction, { marginTop: spacing.sm }]}>
                                <ActivityIndicator size="small" color={colors.primary} />
                                <Text variant="caption" color="primary" style={{ fontWeight: 'bold', marginLeft: 6 }}>
                                  Downloading {whisperDownloadPct}%
                                </Text>
                              </View>
                            ) : whisperModel?.isDownloaded ? (
                              <TouchableOpacity
                                onPress={() => handleTranscribeNow(item)}
                                disabled={transcribing}
                                style={[styles.inlineAction, styles.actionButton, { backgroundColor: colors.primary, marginTop: spacing.sm, opacity: transcribing ? 0.6 : 1 }]}
                              >
                                <Ionicons name="text-outline" size={14} color={colors.textInverse} />
                                <Text variant="caption" color="inverse" style={{ fontWeight: 'bold', marginLeft: 4 }}>
                                  Transcribe now
                                </Text>
                              </TouchableOpacity>
                            ) : whisperModel ? (
                              <TouchableOpacity
                                onPress={handleDownloadWhisper}
                                style={[styles.inlineAction, styles.actionButton, { backgroundColor: colors.primary, marginTop: spacing.sm }]}
                              >
                                <Ionicons name="download-outline" size={14} color={colors.textInverse} />
                                <Text variant="caption" color="inverse" style={{ fontWeight: 'bold', marginLeft: 4 }}>
                                  Download speech model
                                </Text>
                              </TouchableOpacity>
                            ) : null}
                          </>
                        )}
                      </View>
                    ) : item.transcriptionStatus === 'failed' ? (
                      <Text variant="bodySmall" color="error" style={{ fontStyle: 'italic' }}>
                        Failed to transcribe: {item.transcript || 'Unknown error'}
                      </Text>
                    ) : (
                      <Text variant="bodySmall" color="textTertiary" style={{ fontStyle: 'italic' }}>
                        Transcription pending...
                      </Text>
                    )}
                  </View>
                )}
              </Card>
            );
          }}
        />
      </KeyboardAvoidingView>

      {/* Edit Reflection Topic & Linked Scripture Sheet */}
      <BottomSheet
        visible={!!editingItem}
        onClose={() => setEditingItem(null)}
        title="Edit Reflection Topic"
        maxHeight="85%"
      >
        <View style={{ gap: spacing.md, paddingVertical: spacing.xs }}>
          <View>
            <Text variant="bodySmall" style={{ fontWeight: 'bold', marginBottom: 6 }}>
              Reflection Topic / Title
            </Text>
            <TextInput
              value={editTitle}
              onChangeText={setEditTitle}
              placeholder="Enter reflection topic..."
              placeholderTextColor={colors.textTertiary}
              style={[
                styles.input,
                {
                  color: colors.textPrimary,
                  borderColor: colors.border,
                  backgroundColor: colors.surface,
                  marginBottom: 0,
                },
              ]}
            />
          </View>

          <View>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
              <Text variant="bodySmall" style={{ fontWeight: 'bold' }}>
                Linked Book (optional)
              </Text>
              {editBook !== null && (
                <TouchableOpacity
                  onPress={() => {
                    setEditBook(null);
                    setEditChapter(null);
                  }}
                >
                  <Text variant="caption" color="primary" style={{ fontWeight: '600' }}>
                    Clear Link
                  </Text>
                </TouchableOpacity>
              )}
            </View>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6, paddingBottom: 4 }}>
              {Object.keys(BOOK_NAMES).map((numStr) => {
                const num = parseInt(numStr, 10);
                const isSel = editBook === num;
                return (
                  <TouchableOpacity
                    key={num}
                    onPress={() => {
                      setEditBook(num);
                      setEditChapter((prev) => Math.min(prev || 1, CHAPTERS_PER_BOOK[num] || 1));
                    }}
                    style={[
                      styles.editChip,
                      {
                        backgroundColor: isSel ? colors.primary : colors.surface,
                        borderColor: isSel ? colors.primary : colors.border,
                        borderRadius: borderRadius.full,
                      },
                    ]}
                  >
                    <Text
                      variant="caption"
                      color={isSel ? 'inverse' : 'textPrimary'}
                      style={{ fontWeight: isSel ? '700' : '500' }}
                    >
                      {getBookName(num, currentVersionId)}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </ScrollView>
          </View>

          {editBook !== null && (
            <View>
              <Text variant="bodySmall" style={{ fontWeight: 'bold', marginBottom: 6 }}>
                Chapter
              </Text>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6, paddingBottom: 4 }}>
                {Array.from({ length: CHAPTERS_PER_BOOK[editBook] || 50 }, (_, i) => i + 1).map((ch) => {
                  const isSel = editChapter === ch;
                  return (
                    <TouchableOpacity
                      key={ch}
                      onPress={() => setEditChapter(ch)}
                      style={[
                        styles.editChapChip,
                        {
                          backgroundColor: isSel ? colors.primary : colors.surface,
                          borderColor: isSel ? colors.primary : colors.border,
                          borderRadius: borderRadius.sm,
                        },
                      ]}
                    >
                      <Text
                        variant="caption"
                        color={isSel ? 'inverse' : 'textPrimary'}
                        style={{ fontWeight: isSel ? '700' : '500' }}
                      >
                        {ch}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </ScrollView>
            </View>
          )}

          <View style={{ flexDirection: 'row', gap: 12, marginTop: spacing.sm }}>
            <Button
              label="Cancel"
              onPress={() => setEditingItem(null)}
              variant="outline"
              style={{ flex: 1 }}
            />
            <Button
              label="Save Changes"
              onPress={handleSaveEdit}
              loading={savingEdit}
              variant="primary"
              style={{ flex: 1 }}
            />
          </View>
        </View>
      </BottomSheet>

      <BottomSheet
        visible={bookSelectorVisible}
        onClose={() => setBookSelectorVisible(false)}
        title="Select Bible Book"
      >
        <View style={styles.gridContainer}>
          {Object.entries(BOOK_NAMES).map(([numStr]) => {
            const num = parseInt(numStr, 10);
            const isSelected = num === selectedBookNumber;
            return (
              <TouchableOpacity
                key={num}
                style={[
                  styles.gridItem,
                  {
                    backgroundColor: isSelected ? colors.primary : colors.surfaceMuted,
                    borderColor: isSelected ? colors.primary : colors.border,
                  },
                ]}
                onPress={() => {
                  setSelectedBookNumber(num);
                  setSelectedChapter(1);
                  setBookSelectorVisible(false);
                }}
              >
                <Text
                  style={[
                    styles.gridItemText,
                    { color: isSelected ? colors.background : colors.textPrimary },
                  ]}
                  numberOfLines={1}
                >
                  {getBookName(num, currentVersionId)}
                </Text>
              </TouchableOpacity>
            );
          })}
        </View>
      </BottomSheet>

      <BottomSheet
        visible={chapterSelectorVisible}
        onClose={() => setChapterSelectorVisible(false)}
        title="Select Chapter"
      >
        <View style={styles.gridContainer}>
          {Array.from({ length: CHAPTERS_PER_BOOK[selectedBookNumber] || 50 }, (_, i) => i + 1).map((ch) => {
            const isSelected = ch === selectedChapter;
            return (
              <TouchableOpacity
                key={ch}
                style={[
                  styles.gridItemChapter,
                  {
                    backgroundColor: isSelected ? colors.primary : colors.surfaceMuted,
                    borderColor: isSelected ? colors.primary : colors.border,
                  },
                ]}
                onPress={() => {
                  setSelectedChapter(ch);
                  setChapterSelectorVisible(false);
                }}
              >
                <Text
                  style={[
                    styles.gridItemText,
                    { color: isSelected ? colors.background : colors.textPrimary },
                  ]}
                >
                  {ch}
                </Text>
              </TouchableOpacity>
            );
          })}
        </View>
      </BottomSheet>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  recorderCard: {
    width: '100%',
  },
  recorderTitle: {
    fontWeight: 'bold',
    marginBottom: 12,
  },
  input: {
    borderWidth: 1,
    height: 44,
    borderRadius: 8,
    paddingHorizontal: 12,
    fontSize: 14,
    fontFamily: 'Outfit',
    marginBottom: 12,
  },
  timerText: {
    fontWeight: 'bold',
    marginTop: 12,
  },
  memoCard: {
    width: '100%',
  },
  memoHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  memoActionsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 8,
    marginTop: 10,
    paddingTop: 10,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  memoActionPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
  },
  inlineAction: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
  },
  actionButton: {
    borderRadius: 6,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  linkBadge: {
    marginTop: 4,
    alignSelf: 'flex-start',
  },
  selectorRow: {
    flexDirection: 'row',
    gap: 8,
    marginBottom: 16,
  },
  dropdownButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderWidth: 1,
    borderRadius: 8,
    paddingHorizontal: 12,
    height: 44,
    flex: 1,
  },
  editChip: {
    borderWidth: 1,
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
  editChapChip: {
    borderWidth: 1,
    minWidth: 38,
    paddingHorizontal: 10,
    paddingVertical: 6,
    alignItems: 'center',
  },
  gridContainer: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    paddingVertical: 8,
  },
  gridItem: {
    width: '31%',
    aspectRatio: 2.2,
    justifyContent: 'center',
    alignItems: 'center',
    borderRadius: 6,
    borderWidth: 1,
  },
  gridItemChapter: {
    width: '18%',
    aspectRatio: 1,
    justifyContent: 'center',
    alignItems: 'center',
    borderRadius: 6,
    borderWidth: 1,
  },
  gridItemText: {
    fontSize: 12,
    fontWeight: '600',
    textAlign: 'center',
    fontFamily: 'Outfit',
  },
});
