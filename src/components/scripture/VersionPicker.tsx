import React, { useState, useMemo, useEffect, useCallback } from 'react';
import {
  View,
  StyleSheet,
  TouchableOpacity,
  TextInput,
  FlatList,
  ActivityIndicator,
  Dimensions,
} from 'react-native';
import { useTheme } from '../../theme';
import { Text } from '../ui/Text';
import type { BibleVersion } from '../../types/bible';
import {
  GLOBAL_LANGUAGES,
  GLOBAL_BIBLE_VERSIONS,
  GlobalLanguage,
  GlobalVersionCatalogItem,
} from '../../database/globalBibleCatalog';
import {
  downloadBibleVersion,
  deleteBibleVersion,
  subscribeDownloadProgress,
  DownloadProgress,
} from '../../services/bibleDownloadService';
import { getDownloadedVersions } from '../../services/bibleService';
import { ROMANIZED_SPEC_MAP } from '../../database/catalogNormalization';
import { Ionicons } from '@expo/vector-icons';
import { Alert } from 'react-native';

interface VersionPickerProps {
  versions?: BibleVersion[];
  selectedVersionId: string;
  onSelectVersion: (versionId: string) => void;
  onVersionsUpdated?: () => void;
  onClose?: () => void;
}

const TOP_LANGUAGES = [
  { code: 'all', label: 'All' },
  { code: 'downloaded', label: '✓ Downloaded' },
  { code: 'rom', label: 'Aa Romanized' },
  { code: 'eng', label: 'English' },
  { code: 'jpn', label: 'Japanese' },
  { code: 'kor', label: 'Korean' },
  { code: 'tam', label: 'Tamil' },
  { code: 'hin', label: 'Hindi' },
  { code: 'tel', label: 'Telugu' },
  { code: 'mal', label: 'Malayalam' },
  { code: 'kan', label: 'Kannada' },
  { code: 'spa', label: 'Spanish' },
  { code: 'fra', label: 'French' },
  { code: 'deu', label: 'German' },
  { code: 'por', label: 'Portuguese' },
  { code: 'rus', label: 'Russian' },
  { code: 'cmn', label: 'Chinese' },
  { code: 'ara', label: 'Arabic' },
  { code: 'tgl', label: 'Tagalog' },
  { code: 'vie', label: 'Vietnamese' },
  { code: 'ukr', label: 'Ukrainian' },
];

const LANGUAGE_CODE_MAP: Record<string, string[]> = {
  en: ['eng'],
  eng: ['eng'],
  rom: ['rom', 'urd_rom'],
  es: ['spa'],
  spa: ['spa'],
  fr: ['fra', 'fre'],
  fra: ['fra', 'fre'],
  de: ['deu', 'ger'],
  deu: ['deu', 'ger'],
  pt: ['por'],
  por: ['por'],
  ru: ['rus'],
  rus: ['rus'],
  ja: ['jpn', 'jap'],
  jpn: ['jpn', 'jap'],
  ko: ['kor'],
  kor: ['kor'],
  zh: ['cmn', 'zho', 'nan', 'yue', 'cjy', 'chi'],
  zho: ['cmn', 'zho', 'nan', 'yue', 'cjy', 'chi'],
  cmn: ['cmn', 'zho', 'nan', 'yue', 'cjy', 'chi'],
  ar: ['ara', 'arb', 'arq', 'acw', 'acm', 'apc', 'pga', 'shu_rom'],
  ara: ['ara', 'arb', 'arq', 'acw', 'acm', 'apc', 'pga', 'shu_rom'],
  hi: ['hin'],
  hin: ['hin'],
  ta: ['tam'],
  tam: ['tam'],
  te: ['tel'],
  tel: ['tel'],
  ml: ['mal'],
  mal: ['mal'],
  kn: ['kan'],
  kan: ['kan'],
  tl: ['tgl', 'fil'],
  tgl: ['tgl', 'fil'],
  vi: ['vie'],
  vie: ['vie'],
  uk: ['ukr'],
  ukr: ['ukr'],
};

export function VersionPicker({
  versions = [],
  selectedVersionId,
  onSelectVersion,
  onVersionsUpdated,
  onClose,
}: VersionPickerProps) {
  const { colors, spacing, borderRadius } = useTheme();

  const [activeTab, setActiveTab] = useState<'versions' | 'languages'>('versions');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedLanguageCode, setSelectedLanguageCode] = useState<string>('all');
  const [activeDownloads, setActiveDownloads] = useState<Record<string, DownloadProgress>>({});
  const [downloadedSet, setDownloadedSet] = useState<Set<string>>(() => {
    const s = new Set(versions.filter((v) => v.isDownloaded).map((v) => v.id.toLowerCase()));
    s.add('kjv'); // KJV is the bundled default
    return s;
  });

  const refreshDownloadedFromDb = useCallback(async () => {
    try {
      const dl = await getDownloadedVersions();
      const s = new Set<string>(['kjv']);
      for (const v of dl) {
        s.add(v.id.toLowerCase());
      }
      setDownloadedSet(s);
    } catch (e) {
      console.warn('[VersionPicker] Failed to refresh downloaded versions:', e);
    }
  }, []);

  // Keep downloadedSet in sync with props AND direct SQLite state
  useEffect(() => {
    const nextSet = new Set<string>(['kjv']);
    for (const v of versions) {
      if (v.isDownloaded) {
        nextSet.add(v.id.toLowerCase());
      }
    }
    setDownloadedSet((prev) => (versions.length > 0 ? nextSet : prev));
    refreshDownloadedFromDb();
  }, [versions, refreshDownloadedFromDb]);

  // Subscribe to live download events
  useEffect(() => {
    const timers: ReturnType<typeof setTimeout>[] = [];
    const unsubscribe = subscribeDownloadProgress((progress) => {
      const vId = progress.versionId.toLowerCase();
      setActiveDownloads((prev) => ({ ...prev, [vId]: progress }));

      if (progress.stage === 'completed') {
        setDownloadedSet((prev) => new Set(prev).add(vId));
        refreshDownloadedFromDb();
        onVersionsUpdated?.();
        // Auto remove from activeDownloads after 2 seconds
        timers.push(
          setTimeout(() => {
            setActiveDownloads((prev) => {
              const next = { ...prev };
              delete next[vId];
              return next;
            });
          }, 2000)
        );
      } else if (progress.stage === 'error') {
        timers.push(
          setTimeout(() => {
            setActiveDownloads((prev) => {
              const next = { ...prev };
              delete next[vId];
              return next;
            });
          }, 4000)
        );
      }
    });

    return () => {
      timers.forEach(clearTimeout);
      unsubscribe();
    };
  }, [refreshDownloadedFromDb, onVersionsUpdated]);

  // Handle Download trigger
  const handleDownload = useCallback(async (versionId: string) => {
    try {
      const res = await downloadBibleVersion(versionId);
      if (res.success) {
        await refreshDownloadedFromDb();
        onVersionsUpdated?.();
      } else if (res.error) {
        Alert.alert('Download Failed', res.error);
      }
    } catch (e: any) {
      console.error('[VersionPicker] Download error:', e);
      Alert.alert('Download Error', e?.message || 'Could not download translation.');
    }
  }, [refreshDownloadedFromDb, onVersionsUpdated]);

  const handleDeleteDownloaded = useCallback(
    (item: GlobalVersionCatalogItem) => {
      Alert.alert(
        'Remove Offline Bible',
        `Remove ${item.name} from offline storage? You can download it again anytime.`,
        [
          { text: 'Cancel', style: 'cancel' },
          {
            text: 'Remove',
            style: 'destructive',
            onPress: async () => {
              const ok = await deleteBibleVersion(item.id);
              if (ok) {
                await refreshDownloadedFromDb();
                onVersionsUpdated?.();
                if (selectedVersionId.toLowerCase() === item.id.toLowerCase()) {
                  onSelectVersion('kjv');
                }
              }
            },
          },
        ]
      );
    },
    [refreshDownloadedFromDb, onVersionsUpdated, selectedVersionId, onSelectVersion]
  );

  // Filtered versions based on search and language
  const filteredVersions = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const tokens = q ? q.split(/\s+/).filter(Boolean) : [];
    const langFilter = (selectedLanguageCode || 'all').trim().toLowerCase();

    const list = GLOBAL_BIBLE_VERSIONS.filter((v) => {
      // Offline / Downloaded filter
      if (langFilter === 'downloaded') {
        const isDl = downloadedSet.has(v.id.toLowerCase()) || v.id.toLowerCase() === 'kjv';
        if (!isDl) return false;
      } else if (langFilter !== 'all') {
        const vLang = (v.language || '').toLowerCase().trim();
        const vLangName = (v.languageName || '').toLowerCase().trim();
        const aliases = LANGUAGE_CODE_MAP[langFilter];

        const matches =
          (aliases && aliases.includes(vLang)) ||
          vLang === langFilter ||
          vLangName.includes(langFilter) ||
          vLang.startsWith(langFilter);

        if (!matches) return false;
      }
      // Multi-token search query filter (supports "tamil romanized", "japanese ot", "tanglish", etc.)
      if (tokens.length === 0) return true;
      const romSpec = ROMANIZED_SPEC_MAP.get(v.id.toLowerCase());
      const haystack = `${v.name} ${v.abbreviation} ${v.languageName} ${v.id} ${romSpec?.searchKeywords || ''}`.toLowerCase();
      return tokens.every((tok) => haystack.includes(tok));
    });

    if (langFilter === 'downloaded') {
      return [...list].sort((a, b) => {
        if (a.id.toLowerCase() === 'kjv') return -1;
        if (b.id.toLowerCase() === 'kjv') return 1;
        return a.name.localeCompare(b.name);
      });
    }

    return list;
  }, [searchQuery, selectedLanguageCode, downloadedSet]);

  // Filtered languages based on search
  const filteredLanguages = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return GLOBAL_LANGUAGES;
    return GLOBAL_LANGUAGES.filter(
      (l) =>
        l.name.toLowerCase().includes(q) ||
        l.localName.toLowerCase().includes(q) ||
        l.code.toLowerCase().includes(q)
    );
  }, [searchQuery]);

  const renderVersionItem = useCallback(
    ({ item }: { item: GlobalVersionCatalogItem }) => {
      const isSelected = selectedVersionId.toLowerCase() === item.id.toLowerCase();
      const isDownloaded = downloadedSet.has(item.id.toLowerCase()) || item.id.toLowerCase() === 'kjv';
      const downloadState = activeDownloads[item.id.toLowerCase()];
      const isDownloading = downloadState && downloadState.stage !== 'completed' && downloadState.stage !== 'error';

      return (
        <View
          style={[
            styles.versionCard,
            {
              backgroundColor: isSelected ? colors.primary + '14' : colors.surface,
              borderColor: isSelected ? colors.primary : colors.border,
              borderRadius: borderRadius.lg,
              padding: spacing.md,
              marginBottom: spacing.sm,
            },
          ]}
        >
          <TouchableOpacity
            style={styles.versionMainTouchable}
            activeOpacity={0.7}
            onPress={() => {
              if (isDownloaded) {
                onSelectVersion(item.id);
                onClose?.();
              } else if (!isDownloading) {
                handleDownload(item.id);
              }
            }}
          >
            <View style={styles.versionHeaderRow}>
              <View style={styles.badgeContainer}>
                <View
                  style={[
                    styles.langBadge,
                    {
                      backgroundColor: colors.surfaceMuted,
                      borderRadius: borderRadius.sm,
                      paddingHorizontal: spacing.xs + 2,
                      paddingVertical: 2,
                    },
                  ]}
                >
                  <Text variant="caption" color="textSecondary" style={styles.badgeText}>
                    {item.language.toUpperCase()}
                  </Text>
                </View>
              </View>

              {isDownloaded ? (
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                  <View style={[styles.statusPill, { backgroundColor: colors.success + '22' }]}>
                    <Text variant="caption" style={{ color: colors.success, fontWeight: 'bold' }}>
                      {item.id.toLowerCase() === 'kjv' ? '✓ Bundled Offline' : '✓ Ready Offline'}
                    </Text>
                  </View>
                  {item.id.toLowerCase() !== 'kjv' && (
                    <TouchableOpacity
                      onPress={() => handleDeleteDownloaded(item)}
                      hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                      accessibilityLabel={`Remove ${item.name}`}
                    >
                      <Ionicons name="trash-outline" size={16} color={colors.textTertiary} />
                    </TouchableOpacity>
                  )}
                </View>
              ) : isDownloading ? (
                <View style={styles.downloadingRow}>
                  <ActivityIndicator size="small" color={colors.primary} />
                  <Text variant="caption" color="primary" style={{ marginLeft: 6, fontWeight: '600' }}>
                    {downloadState?.percent ?? 0}%
                  </Text>
                </View>
              ) : (
                <TouchableOpacity
                  style={[
                    styles.downloadBtn,
                    {
                      backgroundColor: colors.primary,
                      borderRadius: borderRadius.md,
                      paddingHorizontal: spacing.sm + 4,
                      paddingVertical: 4,
                    },
                  ]}
                  activeOpacity={0.8}
                  onPress={() => handleDownload(item.id)}
                >
                  <Text variant="caption" color="inverse" style={{ fontWeight: 'bold' }}>
                    ⬇ Download
                  </Text>
                </TouchableOpacity>
              )}
            </View>

            <View style={{ marginTop: 6 }}>
              <Text
                variant="body"
                color={isSelected ? 'primary' : 'textPrimary'}
                style={[styles.versionTitle, isSelected && { fontWeight: 'bold' }]}
                numberOfLines={2}
              >
                {item.name} ({item.abbreviation})
              </Text>
              <Text variant="caption" color="textTertiary" style={{ marginTop: 2 }}>
                Language: {item.languageName} • {item.source ? `AI2TH/${item.source}` : 'AI2TH Bible DB'}
              </Text>
            </View>

            {/* Live Progress Bar */}
            {isDownloading && (
              <View style={styles.progressContainer}>
                <View
                  style={[
                    styles.progressBarTrack,
                    { backgroundColor: colors.border, borderRadius: borderRadius.sm },
                  ]}
                >
                  <View
                    style={[
                      styles.progressBarFill,
                      {
                        backgroundColor: colors.primary,
                        width: `${downloadState?.percent ?? 0}%`,
                        borderRadius: borderRadius.sm,
                      },
                    ]}
                  />
                </View>
                <Text variant="caption" color="textSecondary" style={{ marginTop: 4, fontSize: 11 }}>
                  {downloadState?.message}
                </Text>
              </View>
            )}
          </TouchableOpacity>
        </View>
      );
    },
    [
      selectedVersionId,
      downloadedSet,
      activeDownloads,
      colors,
      spacing,
      borderRadius,
      onSelectVersion,
      onClose,
      handleDownload,
      handleDeleteDownloaded,
    ]
  );

  const renderLanguageItem = useCallback(
    ({ item }: { item: GlobalLanguage }) => {
      const isSelected = selectedLanguageCode.toLowerCase() === item.code.toLowerCase();

      return (
        <TouchableOpacity
          style={[
            styles.languageRow,
            {
              backgroundColor: isSelected ? colors.primary + '18' : colors.surface,
              borderColor: isSelected ? colors.primary : colors.border,
              borderRadius: borderRadius.md,
              padding: spacing.md,
              marginBottom: spacing.xs,
            },
          ]}
          activeOpacity={0.7}
          onPress={() => {
            setSelectedLanguageCode(item.code);
            setActiveTab('versions');
          }}
        >
          <View style={{ flex: 1 }}>
            <Text variant="body" color={isSelected ? 'primary' : 'textPrimary'} style={{ fontWeight: '600' }}>
              {item.name}
            </Text>
            {item.localName && item.localName !== item.name && (
              <Text variant="caption" color="textSecondary" style={{ marginTop: 2 }}>
                {item.localName}
              </Text>
            )}
          </View>
          <View
            style={[
              styles.countPill,
              {
                backgroundColor: isSelected ? colors.primary : colors.surfaceMuted,
                borderRadius: borderRadius.full,
                paddingHorizontal: spacing.sm,
                paddingVertical: 2,
              },
            ]}
          >
            <Text
              variant="caption"
              color={isSelected ? 'inverse' : 'textSecondary'}
              style={{ fontWeight: 'bold' }}
            >
              {item.versionCount} {item.versionCount === 1 ? 'version' : 'versions'}
            </Text>
          </View>
        </TouchableOpacity>
      );
    },
    [selectedLanguageCode, colors, spacing, borderRadius]
  );

  return (
    <View style={styles.container}>
      {/* Search Input Bar */}
      <View
        style={[
          styles.searchBar,
          {
            backgroundColor: colors.surfaceMuted,
            borderColor: colors.border,
            borderRadius: borderRadius.md,
            paddingHorizontal: spacing.md,
          },
        ]}
      >
        <Text style={styles.searchIcon}>🔍</Text>
        <TextInput
          value={searchQuery}
          onChangeText={setSearchQuery}
          placeholder={
            activeTab === 'versions'
              ? `Search ${GLOBAL_BIBLE_VERSIONS.length.toLocaleString()} Bible versions & translations...`
              : `Search ${GLOBAL_LANGUAGES.length.toLocaleString()} world languages...`
          }
          placeholderTextColor={colors.textTertiary}
          style={[styles.searchInput, { color: colors.textPrimary }]}
          autoCapitalize="none"
          autoCorrect={false}
          clearButtonMode="while-editing"
        />
        {searchQuery.length > 0 && (
          <TouchableOpacity onPress={() => setSearchQuery('')} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
            <Text style={{ color: colors.textTertiary, fontSize: 16 }}>✕</Text>
          </TouchableOpacity>
        )}
      </View>

      {/* Tabs: Translations vs Languages */}
      <View style={[styles.tabBar, { borderBottomColor: colors.border }]}>
        <TouchableOpacity
          style={[
            styles.tabButton,
            activeTab === 'versions' && { borderBottomColor: colors.primary, borderBottomWidth: 2 },
          ]}
          onPress={() => setActiveTab('versions')}
        >
          <Text
            variant="button"
            color={activeTab === 'versions' ? 'primary' : 'textSecondary'}
            style={{ fontWeight: activeTab === 'versions' ? 'bold' : 'normal' }}
          >
            Translations ({filteredVersions.length})
          </Text>
        </TouchableOpacity>

        <TouchableOpacity
          style={[
            styles.tabButton,
            activeTab === 'languages' && { borderBottomColor: colors.primary, borderBottomWidth: 2 },
          ]}
          onPress={() => setActiveTab('languages')}
        >
          <Text
            variant="button"
            color={activeTab === 'languages' ? 'primary' : 'textSecondary'}
            style={{ fontWeight: activeTab === 'languages' ? 'bold' : 'normal' }}
          >
            {GLOBAL_LANGUAGES.length.toLocaleString()} Languages
          </Text>
        </TouchableOpacity>
      </View>

      {/* Language Quick Pills (Shown when in Versions Tab) */}
      {activeTab === 'versions' && (
        <View style={styles.quickPillsWrapper}>
          <FlatList
            horizontal
            data={TOP_LANGUAGES}
            keyExtractor={(item) => item.code}
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={{ paddingHorizontal: spacing.sm, paddingVertical: spacing.xs }}
            renderItem={({ item }) => {
              const curLang = selectedLanguageCode.toLowerCase();
              const itemCode = item.code.toLowerCase();
              const isPillActive =
                curLang === itemCode ||
                (LANGUAGE_CODE_MAP[itemCode]?.includes(curLang) ?? false);

              return (
                <TouchableOpacity
                  style={[
                    styles.langPill,
                    {
                      backgroundColor: isPillActive ? colors.primary : colors.surface,
                      borderColor: isPillActive ? colors.primary : colors.border,
                      borderRadius: borderRadius.full,
                      marginRight: spacing.xs,
                      paddingHorizontal: spacing.md,
                      paddingVertical: spacing.xs,
                    },
                  ]}
                  onPress={() => setSelectedLanguageCode(isPillActive && item.code !== 'all' ? 'all' : item.code)}
                >
                  <Text
                    variant="caption"
                    color={isPillActive ? 'inverse' : 'textSecondary'}
                    style={{ fontWeight: isPillActive ? 'bold' : 'normal' }}
                  >
                    {item.label}
                  </Text>
                </TouchableOpacity>
              );
            }}
          />
        </View>
      )}

      {/* Main Virtualized List */}
      <View style={styles.listContainer}>
        {activeTab === 'versions' ? (
          <FlatList
            data={filteredVersions}
            keyExtractor={(item) => item.id}
            renderItem={renderVersionItem}
            initialNumToRender={15}
            maxToRenderPerBatch={20}
            windowSize={7}
            removeClippedSubviews={true}
            contentContainerStyle={{ paddingBottom: spacing['2xl'] }}
            ListEmptyComponent={
              <View style={styles.emptyContainer}>
                <Text variant="body" color="textSecondary">
                  No Bible translation found matching "{searchQuery}"
                </Text>
              </View>
            }
          />
        ) : (
          <FlatList
            data={filteredLanguages}
            keyExtractor={(item) => item.code}
            renderItem={renderLanguageItem}
            initialNumToRender={20}
            maxToRenderPerBatch={25}
            windowSize={7}
            removeClippedSubviews={true}
            contentContainerStyle={{ paddingBottom: spacing['2xl'] }}
            ListEmptyComponent={
              <View style={styles.emptyContainer}>
                <Text variant="body" color="textSecondary">
                  No language found matching "{searchQuery}"
                </Text>
              </View>
            }
          />
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    maxHeight: '100%',
  },
  searchBar: {
    flexDirection: 'row',
    alignItems: 'center',
    height: 44,
    borderWidth: 1,
    marginBottom: 8,
  },
  searchIcon: {
    marginRight: 8,
    fontSize: 14,
  },
  searchInput: {
    flex: 1,
    fontSize: 14,
    paddingVertical: 4,
  },
  tabBar: {
    flexDirection: 'row',
    borderBottomWidth: 1,
    marginBottom: 8,
  },
  tabButton: {
    flex: 1,
    alignItems: 'center',
    paddingVertical: 10,
  },
  quickPillsWrapper: {
    marginBottom: 8,
  },
  langPill: {
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  listContainer: {
    flex: 1,
    minHeight: 160,
  },
  versionCard: {
    borderWidth: 1,
  },
  versionMainTouchable: {
    width: '100%',
  },
  versionHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  badgeContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  langBadge: {
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: '#9994',
  },
  badgeText: {
    fontWeight: 'bold',
    fontSize: 11,
  },
  audioIcon: {
    fontSize: 11,
    fontWeight: '600',
  },
  statusPill: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 12,
  },
  downloadBtn: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  downloadingRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  versionTitle: {
    fontSize: 15,
    lineHeight: 20,
  },
  progressContainer: {
    marginTop: 8,
  },
  progressBarTrack: {
    height: 4,
    width: '100%',
    overflow: 'hidden',
  },
  progressBarFill: {
    height: '100%',
  },
  languageRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderWidth: 1,
  },
  countPill: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  emptyContainer: {
    padding: 24,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
