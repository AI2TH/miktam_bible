import React, { useEffect, useRef, useState } from 'react';
import {
  View,
  StyleSheet,
  FlatList,
  TouchableOpacity,
  Alert,
  TextInput,
  ActivityIndicator,
  Modal,
  KeyboardAvoidingView,
  Platform,
  Share,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useTheme } from '../src/theme';
import { Header } from '../src/components/shared/Header';
import { EmptyState } from '../src/components/shared/EmptyState';
import { useNotes } from '../src/hooks/useNotes';
import { useReaderStore } from '../src/stores/readerStore';
import { getBookName } from '../src/utils/bookTranslations';
import { getVersionAbbreviation } from '../src/utils/bibleUtils';
import { router } from 'expo-router';
import { openChapterFromOverlay } from '../src/utils/navigation';
import { guarded } from '../src/utils/reportError';
import { Ionicons } from '@expo/vector-icons';
import { Text } from '../src/components/ui/Text';
import { Card } from '../src/components/ui/Card';
import { Button } from '../src/components/ui/Button';

export default function StudiesScreen() {
  const { colors, spacing, borderRadius } = useTheme();
  const { notes, edit, remove, search, loading } = useNotes();
  const { navigateTo, currentVersionId } = useReaderStore();
  const [searchQuery, setSearchQuery] = useState('');
  const searchTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const [editingNote, setEditingNote] = useState<{ id: string; refText: string; content: string } | null>(null);
  const [savingEdit, setSavingEdit] = useState(false);

  useEffect(() => {
    return () => {
      if (searchTimerRef.current) clearTimeout(searchTimerRef.current);
    };
  }, []);

  const handleSelectVerse = (bookNumber: number, chapter: number, verseNumber: number | null) => {
    navigateTo(bookNumber, chapter);
    openChapterFromOverlay(bookNumber, chapter, verseNumber);
  };

  const handleDelete = (id: string) => {
    Alert.alert('Delete Reflection', 'Are you sure you want to delete this study reflection note?', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: guarded('Studies', async () => {
          await remove(id);
        }, 'Could not delete the note.'),
      },
    ]);
  };

  const handleSaveEdit = async () => {
    if (!editingNote) return;
    const trimmed = editingNote.content.trim();
    if (!trimmed) {
      Alert.alert('Empty Note', 'Write a reflection or delete the note instead.');
      return;
    }
    setSavingEdit(true);
    try {
      await edit(editingNote.id, trimmed);
      setEditingNote(null);
    } catch {
      Alert.alert('Error', 'Could not update the study note.');
    } finally {
      setSavingEdit(false);
    }
  };

  const handleSearchChange = (q: string) => {
    setSearchQuery(q);
    if (searchTimerRef.current) clearTimeout(searchTimerRef.current);
    searchTimerRef.current = setTimeout(() => {
      search(q);
    }, 200);
  };

  const formatDate = (isoString: string) => {
    try {
      const date = new Date(isoString);
      return date.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
    } catch {
      return '';
    }
  };

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: colors.background }]}>
      <Header title="Study Reflections & Notes" showBack={true} />

      {/* Quick Search Input */}
      <View style={[styles.searchBox, { paddingHorizontal: spacing.base, paddingVertical: spacing.sm }]}>
        <View style={[styles.inputWrapper, { backgroundColor: colors.surface, borderColor: colors.border, borderRadius: borderRadius.md }]}>
          <Ionicons name="search" size={18} color={colors.primary} style={{ marginRight: 8 }} />
          <TextInput
            value={searchQuery}
            onChangeText={handleSearchChange}
            placeholder="Search study reflections..."
            placeholderTextColor={colors.textTertiary}
            style={[styles.input, { color: colors.textPrimary }]}
            returnKeyType="search"
            accessibilityLabel="Search study notes"
          />
          {searchQuery.length > 0 && (
            <TouchableOpacity
              onPress={() => handleSearchChange('')}
              accessibilityRole="button"
              accessibilityLabel="Clear search"
            >
              <Ionicons name="close-circle" size={18} color={colors.textTertiary} />
            </TouchableOpacity>
          )}
        </View>
      </View>

      {/* Switcher Tab between Highlights and Studies */}
      <View style={[styles.tabBar, { paddingHorizontal: spacing.base, marginBottom: spacing.sm }]}>
        <View style={[styles.tabContainer, { backgroundColor: colors.surface, borderRadius: borderRadius.md, borderColor: colors.border, borderWidth: 1 }]}>
          <TouchableOpacity
            onPress={() => router.replace('/bookmarks')}
            style={[styles.tabBtn, { borderRadius: borderRadius.md }]}
            accessibilityRole="tab"
            accessibilityState={{ selected: false }}
          >
            <Ionicons name="star-outline" size={15} color={colors.textSecondary} style={{ marginRight: 6 }} />
            <Text variant="button" color="textSecondary">
              Highlights
            </Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={[styles.tabBtn, { backgroundColor: colors.primary, borderRadius: borderRadius.md }]}
            accessibilityRole="tab"
            accessibilityState={{ selected: true }}
          >
            <Ionicons name="journal" size={15} color={colors.textInverse} style={{ marginRight: 6 }} />
            <Text variant="button" color="inverse" style={{ fontWeight: '700' }}>
              Study Notes ({notes.length})
            </Text>
          </TouchableOpacity>
        </View>
      </View>

      {loading ? (
        <View style={styles.loadingWrap}>
          <ActivityIndicator size="large" color={colors.primary} />
        </View>
      ) : notes.length === 0 ? (
        <EmptyState
          title={searchQuery ? 'No Reflections Match Search' : 'No Study Reflections Yet'}
          description={
            searchQuery
              ? 'Try another keyword or clear the search query.'
              : 'Long-press any verse in the Bible reading screen and type a reflection note to save your personal theological insights here.'
          }
          icon={<Ionicons name="journal-outline" size={48} color={colors.textTertiary} />}
        />
      ) : (
        <FlatList
          data={notes}
          keyExtractor={(item) => item.id}
          keyboardDismissMode="on-drag"
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={{ padding: spacing.base, gap: spacing.md }}
          renderItem={({ item }) => {
            const verId = item.versionId || currentVersionId;
            const bName = getBookName(item.bookNumber, verId) || item.bookName;
            const refText = `${bName} ${item.chapter}:${item.verseNumber ?? 'Chapter'}`;
            const wasEdited = item.updatedAt && item.updatedAt !== item.createdAt;
            return (
              <Card
                bordered
                style={[styles.noteCard, { borderColor: colors.border, backgroundColor: colors.surface }]}
              >
                <TouchableOpacity
                  activeOpacity={0.7}
                  onPress={() => handleSelectVerse(item.bookNumber, item.chapter, item.verseNumber)}
                  accessibilityRole="button"
                  accessibilityLabel={`Open ${refText}`}
                >
                  <View style={styles.cardHeader}>
                    <View style={styles.refRow}>
                      <Ionicons name="book-outline" size={16} color={colors.primary} style={{ marginRight: 6 }} />
                      <Text variant="h3" color="primary" style={{ fontWeight: '700' }}>
                        {refText}
                      </Text>
                    </View>
                    <Text variant="caption" color="textSecondary">
                      {wasEdited ? `Edited ${formatDate(item.updatedAt)}` : formatDate(item.createdAt)}
                    </Text>
                  </View>

                  <Text variant="body" color="textPrimary" style={styles.content}>
                    {item.content}
                  </Text>
                </TouchableOpacity>

                <View style={[styles.cardFooter, { borderTopColor: colors.border, borderTopWidth: StyleSheet.hairlineWidth }]}>
                  <View style={[styles.versionPill, { backgroundColor: colors.surfaceElevated, borderColor: colors.border, borderWidth: 1 }]}>
                    <Text variant="caption" color="textSecondary" style={{ fontSize: 11, fontWeight: 'bold' }}>
                      {getVersionAbbreviation(verId)}
                    </Text>
                  </View>

                  <View style={styles.footerActions}>
                    <TouchableOpacity
                      onPress={() => {
                        Share.share({
                          message: `${refText} (${getVersionAbbreviation(verId)})\n\n${item.content}`,
                        }).catch(() => {});
                      }}
                      style={styles.actionBtn}
                      accessibilityRole="button"
                      accessibilityLabel={`Share note for ${refText}`}
                    >
                      <Ionicons name="share-social-outline" size={16} color={colors.primary} />
                    </TouchableOpacity>

                    <TouchableOpacity
                      onPress={() => setEditingNote({ id: item.id, refText, content: item.content })}
                      style={styles.actionBtn}
                      accessibilityRole="button"
                      accessibilityLabel={`Edit note for ${refText}`}
                    >
                      <Ionicons name="create-outline" size={16} color={colors.primary} />
                      <Text variant="caption" color="primary" style={{ marginLeft: 4, fontWeight: '600' }}>
                        Edit
                      </Text>
                    </TouchableOpacity>

                    <TouchableOpacity
                      onPress={() => handleDelete(item.id)}
                      style={styles.actionBtn}
                      accessibilityRole="button"
                      accessibilityLabel={`Delete note for ${refText}`}
                    >
                      <Ionicons name="trash-outline" size={16} color={colors.error} />
                      <Text variant="caption" color="error" style={{ marginLeft: 4, fontWeight: '600' }}>
                        Delete
                      </Text>
                    </TouchableOpacity>
                  </View>
                </View>
              </Card>
            );
          }}
        />
      )}

      {/* Inline Edit Note Modal */}
      <Modal
        visible={editingNote !== null}
        transparent
        statusBarTranslucent
        animationType="fade"
        onRequestClose={() => setEditingNote(null)}
      >
        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
          style={styles.modalOverlay}
        >
          <View
            style={[
              styles.modalCard,
              { backgroundColor: colors.background, borderColor: colors.border, borderRadius: borderRadius.lg },
            ]}
          >
            <View style={styles.modalHeader}>
              <Text variant="h3" style={{ fontWeight: '700', flex: 1 }}>
                Edit Note • {editingNote?.refText}
              </Text>
              <TouchableOpacity
                onPress={() => setEditingNote(null)}
                accessibilityRole="button"
                accessibilityLabel="Close editor"
              >
                <Ionicons name="close" size={22} color={colors.textSecondary} />
              </TouchableOpacity>
            </View>
            <TextInput
              value={editingNote?.content ?? ''}
              onChangeText={(txt) => setEditingNote((prev) => (prev ? { ...prev, content: txt } : null))}
              multiline
              textAlignVertical="top"
              autoFocus
              placeholder="Write your reflection..."
              placeholderTextColor={colors.textTertiary}
              style={[
                styles.editInput,
                {
                  color: colors.textPrimary,
                  backgroundColor: colors.surface,
                  borderColor: colors.border,
                  borderRadius: borderRadius.md,
                },
              ]}
            />
            <View style={styles.modalActions}>
              <Button label="Cancel" onPress={() => setEditingNote(null)} variant="outline" style={{ flex: 1 }} />
              <Button label="Save Changes" onPress={handleSaveEdit} loading={savingEdit} variant="primary" style={{ flex: 1 }} />
            </View>
          </View>
        </KeyboardAvoidingView>
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  searchBox: {
    width: '100%',
  },
  inputWrapper: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    paddingHorizontal: 12,
    height: 44,
  },
  input: {
    flex: 1,
    fontSize: 15,
    height: '100%',
  },
  tabBar: {
    width: '100%',
  },
  tabContainer: {
    flexDirection: 'row',
    padding: 3,
  },
  tabBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 8,
  },
  loadingWrap: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  noteCard: {
    padding: 16,
  },
  cardHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 8,
  },
  refRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  content: {
    lineHeight: 22,
    marginBottom: 12,
  },
  cardFooter: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingTop: 10,
  },
  versionPill: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
  },
  footerActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
  },
  actionBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 4,
    paddingHorizontal: 6,
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.7)',
    justifyContent: 'center',
    padding: 18,
  },
  modalCard: {
    borderWidth: 1,
    padding: 18,
    gap: 12,
  },
  modalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  editInput: {
    borderWidth: 1,
    minHeight: 140,
    maxHeight: 260,
    padding: 12,
    fontSize: 15,
    lineHeight: 22,
  },
  modalActions: {
    flexDirection: 'row',
    gap: 10,
  },
});
