import React, { useEffect, useMemo, useState } from 'react';
import { View, StyleSheet, FlatList, TouchableOpacity, Alert, ActivityIndicator, ScrollView, Share } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useTheme } from '../src/theme';
import { HIGHLIGHT_COLORS } from '../src/theme/colors';
import { Header } from '../src/components/shared/Header';
import { VerseCard } from '../src/components/scripture/VerseCard';
import { EmptyState } from '../src/components/shared/EmptyState';
import { useBookmarks } from '../src/hooks/useBookmarks';
import { useReaderStore } from '../src/stores/readerStore';
import { useHighlightLabelsStore } from '../src/stores/highlightLabelsStore';
import { getBookName } from '../src/utils/bookTranslations';
import { getVersionAbbreviation } from '../src/utils/bibleUtils';
import { router } from 'expo-router';
import { openChapterFromOverlay } from '../src/utils/navigation';
import { guarded } from '../src/utils/reportError';
import { Ionicons } from '@expo/vector-icons';
import { Text } from '../src/components/ui/Text';
import type { Bookmark } from '../src/types/user';

type BookmarkWithVerse = Bookmark & { text: string };

export default function BookmarksScreen() {
  const { colors, spacing, borderRadius } = useTheme();
  const { bookmarks, removeByVerse, loading } = useBookmarks();
  const { navigateTo, currentVersionId } = useReaderStore();
  const { labels, hydrate: hydrateLabels, getLabel } = useHighlightLabelsStore();
  const [selectedColorFilter, setSelectedColorFilter] = useState<string | null>(null);

  useEffect(() => {
    hydrateLabels();
  }, [hydrateLabels]);

  const filteredBookmarks = useMemo(() => {
    if (!selectedColorFilter) return bookmarks;
    return bookmarks.filter(
      (b) => (b.highlightColor || '').toLowerCase() === selectedColorFilter.toLowerCase()
    );
  }, [bookmarks, selectedColorFilter]);

  const handleSelectVerse = (bookNumber: number, chapter: number, verseNumber: number) => {
    navigateTo(bookNumber, chapter);
    openChapterFromOverlay(bookNumber, chapter, verseNumber);
  };

  const handleDelete = (item: BookmarkWithVerse) => {
    Alert.alert('Remove Highlight', 'Are you sure you want to delete this highlight?', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: guarded('Bookmarks', async () => {
          // Delete by verse coordinates so hidden cross-version legacy rows are cleared too
          await removeByVerse(item.bookNumber, item.chapter, item.verseNumber);
        }, 'Could not delete the highlight.'),
      },
    ]);
  };

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: colors.background }]}>
      <Header title="Bookmarks & Highlights" showBack={true} />

      {/* Switcher Tab between Highlights and Studies */}
      <View style={[styles.tabBar, { paddingHorizontal: spacing.base, marginBottom: spacing.sm }]}>
        <View style={[styles.tabContainer, { backgroundColor: colors.surface, borderRadius: borderRadius.md, borderColor: colors.border, borderWidth: 1 }]}>
          <TouchableOpacity
            style={[styles.tabBtn, { backgroundColor: colors.primary, borderRadius: borderRadius.md }]}
            accessibilityRole="tab"
            accessibilityState={{ selected: true }}
            accessibilityLabel={`Highlights tab, ${bookmarks.length} items`}
          >
            <Ionicons name="star" size={15} color={colors.textInverse} style={{ marginRight: 6 }} />
            <Text variant="button" color="inverse" style={{ fontWeight: '700' }}>
              Highlights ({bookmarks.length})
            </Text>
          </TouchableOpacity>
          <TouchableOpacity
            onPress={() => router.replace('/studies' as any)}
            style={[styles.tabBtn, { borderRadius: borderRadius.md }]}
            accessibilityRole="tab"
            accessibilityState={{ selected: false }}
            accessibilityLabel="Switch to Study Notes tab"
          >
            <Ionicons name="journal-outline" size={15} color={colors.textSecondary} style={{ marginRight: 6 }} />
            <Text variant="button" color="textSecondary">
              Study Notes
            </Text>
          </TouchableOpacity>
        </View>
      </View>

      {/* Color Category Filter Chips */}
      {bookmarks.length > 0 && (
        <View style={{ marginBottom: spacing.sm }}>
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={{ paddingHorizontal: spacing.base, gap: 8 }}
          >
            <TouchableOpacity
              onPress={() => setSelectedColorFilter(null)}
              style={[
                styles.filterChip,
                {
                  backgroundColor: !selectedColorFilter ? colors.primary : colors.surface,
                  borderColor: !selectedColorFilter ? colors.primary : colors.border,
                  borderRadius: borderRadius.full,
                },
              ]}
              accessibilityRole="button"
              accessibilityState={{ selected: !selectedColorFilter }}
            >
              <Text
                variant="caption"
                color={!selectedColorFilter ? 'inverse' : 'textSecondary'}
                style={{ fontWeight: '700' }}
              >
                All ({bookmarks.length})
              </Text>
            </TouchableOpacity>
            {HIGHLIGHT_COLORS.map((c) => {
              const count = bookmarks.filter(
                (b) => (b.highlightColor || '').toLowerCase() === c.value.toLowerCase()
              ).length;
              const active = selectedColorFilter?.toLowerCase() === c.value.toLowerCase();
              const catName = labels[c.value] || c.name;
              return (
                <TouchableOpacity
                  key={c.value}
                  onPress={() => setSelectedColorFilter(active ? null : c.value)}
                  style={[
                    styles.filterChip,
                    {
                      backgroundColor: active ? c.value + '30' : colors.surface,
                      borderColor: active ? c.value : colors.border,
                      borderRadius: borderRadius.full,
                    },
                  ]}
                  accessibilityRole="button"
                  accessibilityState={{ selected: active }}
                  accessibilityLabel={`Filter by ${catName}, ${count} highlights`}
                >
                  <View style={[styles.chipDot, { backgroundColor: c.value }]} />
                  <Text variant="caption" color="textPrimary" style={{ fontWeight: active ? '700' : '500' }}>
                    {catName} ({count})
                  </Text>
                </TouchableOpacity>
              );
            })}
          </ScrollView>
        </View>
      )}

      {loading ? (
        <View style={styles.loadingWrap}>
          <ActivityIndicator size="large" color={colors.primary} />
        </View>
      ) : filteredBookmarks.length === 0 ? (
        <EmptyState
          title={selectedColorFilter ? 'No Highlights in This Category' : 'No Highlights Yet'}
          description={
            selectedColorFilter
              ? 'Tap "All" above or highlight a verse with this category color.'
              : 'Long-press a verse in the reading pane to select a highlight color and bookmark it.'
          }
          icon={<Ionicons name="star" size={48} color={colors.textTertiary} />}
        />
      ) : (
        <FlatList
          data={filteredBookmarks}
          keyExtractor={(item) => item.id}
          contentContainerStyle={{ padding: spacing.base, gap: spacing.md }}
          renderItem={({ item }) => {
            const catLabel = getLabel(item.highlightColor);
            const verLabel = getVersionAbbreviation(item.versionId || currentVersionId);
            return (
              <View style={styles.cardWrapper}>
                <View style={{ flex: 1 }}>
                  <VerseCard
                    bookName={getBookName(item.bookNumber, item.versionId || currentVersionId)}
                    chapter={item.chapter}
                    verseNumber={item.verseNumber}
                    text={item.text}
                    versionLabel={`${catLabel} • ${verLabel}`}
                    onPress={() => handleSelectVerse(item.bookNumber, item.chapter, item.verseNumber)}
                    style={[{ borderLeftColor: item.highlightColor, borderLeftWidth: 4 }]}
                  />
                </View>
                <View style={{ gap: 6, marginLeft: 8 }}>
                  <TouchableOpacity
                    onPress={() => {
                      const bName = getBookName(item.bookNumber, item.versionId || currentVersionId);
                      Share.share({
                        message: `"${item.text}"\n— ${bName} ${item.chapter}:${item.verseNumber} (${verLabel}) [${catLabel}]`,
                      }).catch(() => {});
                    }}
                    style={[styles.deleteBtn, { backgroundColor: colors.surfaceElevated, marginLeft: 0 }]}
                    accessibilityRole="button"
                    accessibilityLabel={`Share highlight for verse ${item.verseNumber}`}
                  >
                    <Ionicons name="share-social-outline" size={18} color={colors.primary} />
                  </TouchableOpacity>
                  <TouchableOpacity
                    onPress={() => handleDelete(item)}
                    style={[styles.deleteBtn, { backgroundColor: colors.surfaceElevated, marginLeft: 0 }]}
                    accessibilityRole="button"
                    accessibilityLabel={`Delete highlight for verse ${item.verseNumber}`}
                  >
                    <Ionicons name="trash-outline" size={18} color={colors.error} />
                  </TouchableOpacity>
                </View>
              </View>
            );
          }}
        />
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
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
  filterChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    borderWidth: 1,
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
  chipDot: {
    width: 10,
    height: 10,
    borderRadius: 5,
  },
  loadingWrap: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  cardWrapper: {
    flexDirection: 'row',
    alignItems: 'center',
    width: '100%',
  },
  deleteBtn: {
    width: 44,
    height: 44,
    borderRadius: 8,
    justifyContent: 'center',
    alignItems: 'center',
    marginLeft: 8,
  },
});
