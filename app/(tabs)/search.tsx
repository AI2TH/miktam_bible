import React, { useState, useEffect, useCallback, useRef } from 'react';
import { View, StyleSheet, FlatList, TextInput, TouchableOpacity, ActivityIndicator, ScrollView } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useTheme } from '../../src/theme';
import { Header } from '../../src/components/shared/Header';
import { VerseCard } from '../../src/components/scripture/VerseCard';
import { EmptyState } from '../../src/components/shared/EmptyState';
import { BottomSheet } from '../../src/components/ui/BottomSheet';
import { VersionPicker } from '../../src/components/scripture/VersionPicker';
import { Text } from '../../src/components/ui/Text';
import { useSearch } from '../../src/hooks/useSearch';
import { useReaderStore } from '../../src/stores/readerStore';
import { getBookName } from '../../src/utils/bookTranslations';
import { getVersionAbbreviation, parseScriptureRef } from '../../src/utils/bibleUtils';
import { getAllVersions, getDownloadedVersions } from '../../src/services/bibleService';
import { subscribeDownloadProgress } from '../../src/services/bibleDownloadService';
import type { BibleVersion } from '../../src/types/bible';
import { router, useNavigation } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';

export default function SearchScreen() {
  const { colors, spacing, borderRadius } = useTheme();
  const navigation = useNavigation();
  const { currentVersionId, setVersion, navigateTo } = useReaderStore();
  const [query, setQuery] = useState('');
  const [searchVersionId, setSearchVersionId] = useState<string>(currentVersionId || 'kjv');
  const [downloadedVersions, setDownloadedVersions] = useState<BibleVersion[]>([]);
  const [allVersions, setAllVersions] = useState<BibleVersion[]>([]);
  const [versionSheetVisible, setVersionSheetVisible] = useState(false);

  const debounceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const skipNextAutoSearchRef = useRef(false);

  const { results, loading, loadingMore, error, hasMore, search, loadMore, clear, correctedQuery } = useSearch();

  const cancelPendingSearch = useCallback(() => {
    if (debounceTimerRef.current) {
      clearTimeout(debounceTimerRef.current);
      debounceTimerRef.current = null;
    }
  }, []);

  const refreshVersions = useCallback(async () => {
    try {
      const [dl, all] = await Promise.all([getDownloadedVersions(), getAllVersions()]);
      setDownloadedVersions(dl);
      setAllVersions(all);
    } catch (e) {
      console.warn('[SearchScreen] Failed to load versions:', e);
    }
  }, []);

  useEffect(() => {
    refreshVersions();
    const unsubFocus = navigation.addListener('focus', refreshVersions);
    const unsubBlur = navigation.addListener('blur', cancelPendingSearch);
    const unsubDownload = subscribeDownloadProgress((prog) => {
      if (prog.stage === 'completed') {
        refreshVersions();
      }
    });
    return () => {
      unsubFocus();
      unsubBlur();
      unsubDownload();
      cancelPendingSearch();
    };
  }, [navigation, refreshVersions, cancelPendingSearch]);

  // Sync default search translation when reader primary version changes, without overriding 'all'
  useEffect(() => {
    if (currentVersionId) {
      setSearchVersionId((prev) => {
        if (prev === 'all') return prev;
        if (prev.toLowerCase() === currentVersionId.toLowerCase()) return prev;
        // Skip spawning a background search if user isn't currently on SearchScreen
        if (!navigation.isFocused()) {
          skipNextAutoSearchRef.current = true;
        }
        return currentVersionId;
      });
    }
  }, [currentVersionId, navigation]);

  // Live Search on typing with a 300ms debounce
  useEffect(() => {
    cancelPendingSearch();
    if (skipNextAutoSearchRef.current) {
      skipNextAutoSearchRef.current = false;
      return;
    }
    debounceTimerRef.current = setTimeout(() => {
      debounceTimerRef.current = null;
      if (!navigation.isFocused()) return;
      if (query.trim()) {
        search(query.trim(), searchVersionId);
      } else {
        clear();
      }
    }, 300);

    return cancelPendingSearch;
  }, [query, searchVersionId, search, clear, cancelPendingSearch, navigation]);

  const handleSearch = () => {
    cancelPendingSearch();
    if (query.trim()) {
      search(query.trim(), searchVersionId);
    }
  };

  const handleClear = () => {
    cancelPendingSearch();
    setQuery('');
    clear();
  };

  const handleSelectVerse = (bookNumber: number, chapter: number, resultVersionId: string, verseNumber?: number) => {
    cancelPendingSearch();
    if (resultVersionId && resultVersionId.toLowerCase() !== (currentVersionId || '').toLowerCase()) {
      skipNextAutoSearchRef.current = true;
      setVersion(resultVersionId);
    }
    navigateTo(bookNumber, chapter);
    router.push({
      pathname: '/(tabs)/read/[book]/[chapter]',
      params: {
        book: bookNumber.toString(),
        chapter: chapter.toString(),
        ...(verseNumber && verseNumber > 0 ? { verse: verseNumber.toString() } : {}),
        from: 'search',
      },
    });
  };

  const searchPlaceholder =
    searchVersionId === 'all'
      ? `Search across all ${downloadedVersions.length} downloaded Bibles...`
      : `Search in ${getVersionAbbreviation(searchVersionId)}...`;

  return (
    <SafeAreaView edges={['top', 'left', 'right']} style={[styles.container, { backgroundColor: colors.background }]}>
      <Header
        title="Search"
        rightAction={
          <TouchableOpacity
            onPress={() => router.push('/concordance/search')}
            style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}
          >
            <Ionicons name="library-outline" size={18} color={colors.primary} />
            <Text variant="caption" color="primary" style={{ fontWeight: '600' }}>
              Concordance
            </Text>
          </TouchableOpacity>
        }
      />

      {/* Search Input Bar */}
      <View style={[styles.searchBar, { paddingHorizontal: spacing.base, paddingTop: spacing.xs, paddingBottom: spacing.xs }]}>
        <View style={[styles.inputContainer, { backgroundColor: colors.surface, borderColor: colors.border, borderRadius: borderRadius.md }]}>
          <TouchableOpacity onPress={handleSearch} activeOpacity={0.7}>
            <Ionicons name="search" size={20} color={colors.primary} style={styles.searchIcon} />
          </TouchableOpacity>
          <TextInput
            value={query}
            onChangeText={setQuery}
            onSubmitEditing={handleSearch}
            placeholder={searchPlaceholder}
            placeholderTextColor={colors.textTertiary}
            style={[styles.input, { color: colors.textPrimary }]}
            returnKeyType="search"
          />
          {query.length > 0 && (
            <TouchableOpacity onPress={handleClear}>
              <Ionicons name="close-circle" size={18} color={colors.textTertiary} style={styles.clearIcon} />
            </TouchableOpacity>
          )}
        </View>
      </View>

      {/* Downloaded Translations Selector Strip */}
      <View style={{ marginBottom: spacing.xs }}>
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={{ paddingHorizontal: spacing.base, gap: 6, paddingVertical: 4, alignItems: 'center' }}
        >
          <TouchableOpacity
            onPress={() => setSearchVersionId('all')}
            style={[
              styles.versionChip,
              {
                backgroundColor: searchVersionId === 'all' ? colors.primary : colors.surface,
                borderColor: searchVersionId === 'all' ? colors.primary : colors.border,
                borderRadius: borderRadius.full,
              },
            ]}
          >
            <Text
              variant="caption"
              color={searchVersionId === 'all' ? 'inverse' : 'textSecondary'}
              style={{ fontWeight: searchVersionId === 'all' ? '700' : '500', fontSize: 12 }}
            >
              All ({downloadedVersions.length})
            </Text>
          </TouchableOpacity>

          {downloadedVersions.map((v) => {
            const isSel = searchVersionId.toLowerCase() === v.id.toLowerCase();
            return (
              <TouchableOpacity
                key={v.id}
                onPress={() => setSearchVersionId(v.id)}
                style={[
                  styles.versionChip,
                  {
                    backgroundColor: isSel ? colors.primary : colors.surface,
                    borderColor: isSel ? colors.primary : colors.border,
                    borderRadius: borderRadius.full,
                  },
                ]}
              >
                <Text
                  variant="caption"
                  color={isSel ? 'inverse' : 'textSecondary'}
                  style={{ fontWeight: isSel ? '700' : '500', fontSize: 12 }}
                >
                  {getVersionAbbreviation(v.id)}
                </Text>
              </TouchableOpacity>
            );
          })}

          <TouchableOpacity
            onPress={() => {
              refreshVersions();
              setVersionSheetVisible(true);
            }}
            style={[
              styles.versionChip,
              {
                backgroundColor: colors.primary + '18',
                borderColor: colors.primary + '50',
                borderRadius: borderRadius.full,
                flexDirection: 'row',
                alignItems: 'center',
                gap: 4,
              },
            ]}
          >
            <Ionicons name="add-circle-outline" size={14} color={colors.primary} />
            <Text variant="caption" color="primary" style={{ fontWeight: '700', fontSize: 12 }}>
              Translations
            </Text>
          </TouchableOpacity>
        </ScrollView>
      </View>

      {/* Instant Scripture Reference Quick Jump (e.g. "John 3:16") */}
      {(() => {
        const ref = parseScriptureRef(query.trim());
        if (!ref) return null;
        const label = `${getBookName(ref.bookNumber, searchVersionId === 'all' ? currentVersionId : searchVersionId)} ${ref.chapter}${ref.verseNumber ? `:${ref.verseNumber}` : ''}`;
        return (
          <TouchableOpacity
            onPress={() => {
              cancelPendingSearch();
              if (searchVersionId !== 'all') {
                setVersion(searchVersionId);
              }
              navigateTo(ref.bookNumber, ref.chapter);
              router.push({
                pathname: '/(tabs)/read/[book]/[chapter]',
                params: {
                  book: ref.bookNumber.toString(),
                  chapter: ref.chapter.toString(),
                  ...(ref.verseNumber ? { verse: ref.verseNumber.toString() } : {}),
                  from: 'search',
                },
              });
            }}
            style={{
              marginHorizontal: spacing.base,
              marginBottom: spacing.sm,
              padding: spacing.md,
              borderRadius: borderRadius.md,
              backgroundColor: colors.primaryMuted,
              borderColor: colors.primary,
              borderWidth: 1,
              flexDirection: 'row',
              alignItems: 'center',
              justifyContent: 'space-between',
            }}
            accessibilityRole="button"
            accessibilityLabel={`Jump to ${label}`}
          >
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              <Ionicons name="book-outline" size={18} color={colors.primary} />
              <Text variant="body" color="primary" style={{ fontWeight: '700' }}>
                Go to {label}
              </Text>
            </View>
            <Ionicons name="arrow-forward" size={18} color={colors.primary} />
          </TouchableOpacity>
        );
      })()}

      {/* Results List */}
      {correctedQuery && (
        <View style={{ paddingHorizontal: spacing.base, paddingBottom: spacing.sm, flexDirection: 'row', alignItems: 'center', gap: 6 }}>
          <Ionicons name="sparkles" size={16} color={colors.primary} />
          <Text variant="bodySmall" color="textSecondary">
            Showing results for{' '}
            <Text
              variant="bodySmall"
              color="primary"
              style={{ fontWeight: 'bold' }}
              onPress={() => {
                cancelPendingSearch();
                skipNextAutoSearchRef.current = true;
                setQuery(correctedQuery);
                search(correctedQuery, searchVersionId);
              }}
            >
              {correctedQuery}
            </Text>
          </Text>
        </View>
      )}

      {loading ? (
        <View style={styles.center}>
          <ActivityIndicator color={colors.primary} size="large" />
        </View>
      ) : error ? (
        <EmptyState
          title="Search Unavailable"
          description={error}
          icon={<Ionicons name="alert-circle-outline" size={48} color={colors.error} />}
        />
      ) : results.length === 0 ? (
        <EmptyState
          title={query ? 'No Results' : 'Search the Bible'}
          description={
            query
              ? 'Try another word, switch translation above, or download a Romanized Bible for English-letter search.'
              : "Search in any downloaded translation (including Romanized editions like Tamil/Hindi Tanglish) or tap 'All'."
          }
          icon={<Ionicons name="search" size={48} color={colors.textTertiary} />}
        />
      ) : (
        <FlatList
          data={results}
          keyExtractor={(item) => `${item.verse.versionId}:${item.verse.bookNumber}:${item.verse.chapter}:${item.verse.verseNumber}:${item.verse.id}`}
          keyboardDismissMode="on-drag"
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={{ padding: spacing.base, gap: spacing.md, paddingBottom: spacing['2xl'] }}
          onEndReached={hasMore ? loadMore : undefined}
          onEndReachedThreshold={0.5}
          ListFooterComponent={
            hasMore ? (
              <TouchableOpacity
                onPress={loadMore}
                disabled={loadingMore}
                style={[styles.loadMore, { paddingVertical: spacing.md }]}
              >
                {loadingMore ? (
                  <ActivityIndicator color={colors.primary} />
                ) : (
                  <Text variant="body" color="primary" style={{ fontWeight: '600' }}>
                    Load more results
                  </Text>
                )}
              </TouchableOpacity>
            ) : null
          }
          renderItem={({ item }) => (
            <VerseCard
              bookName={item.bookName || getBookName(item.verse.bookNumber, item.verse.versionId)}
              chapter={item.verse.chapter}
              verseNumber={item.verse.verseNumber}
              text={item.verse.text}
              snippet={item.snippet}
              versionLabel={getVersionAbbreviation(item.verse.versionId)}
              onPress={() => handleSelectVerse(item.verse.bookNumber, item.verse.chapter, item.verse.versionId, item.verse.verseNumber)}
            />
          )}
        />
      )}

      {/* Browse / Download Translations & View Downloaded History */}
      <BottomSheet
        visible={versionSheetVisible}
        onClose={() => setVersionSheetVisible(false)}
        title="Search Translations & Downloads"
        maxHeight="88%"
        scrollable={false}
      >
        <VersionPicker
          versions={allVersions}
          selectedVersionId={searchVersionId === 'all' ? (currentVersionId || 'kjv') : searchVersionId}
          onSelectVersion={(v) => {
            setSearchVersionId(v);
            setVersionSheetVisible(false);
          }}
          onVersionsUpdated={refreshVersions}
          onClose={() => setVersionSheetVisible(false)}
        />
      </BottomSheet>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  searchBar: {
    width: '100%',
  },
  inputContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    paddingHorizontal: 12,
    height: 48,
  },
  searchIcon: {
    marginRight: 8,
  },
  input: {
    flex: 1,
    fontSize: 15,
    fontFamily: 'Outfit',
  },
  clearIcon: {
    marginLeft: 8,
  },
  versionChip: {
    borderWidth: 1,
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
  center: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  loadMore: {
    alignItems: 'center',
    justifyContent: 'center',
  },
});
