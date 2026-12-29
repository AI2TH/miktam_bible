import React, { useEffect, useState, useCallback } from 'react';
import { View, StyleSheet, TextInput, ScrollView, TouchableOpacity, Switch, Share, Alert } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useLocalSearchParams, router, useNavigation } from 'expo-router';
import { useTheme } from '../../../../src/theme';
import { Header } from '../../../../src/components/shared/Header';
import { ChapterView } from '../../../../src/components/scripture/ChapterView';
import { BottomSheet } from '../../../../src/components/ui/BottomSheet';
import { HighlightColorPicker } from '../../../../src/components/scripture/HighlightColorPicker';
import { InterlinearView } from '../../../../src/components/scripture/InterlinearView';
import { StrongsPopover } from '../../../../src/components/scripture/StrongsPopover';
import { CrossRefPanel } from '../../../../src/components/scripture/CrossRefPanel';
import { ParallelView } from '../../../../src/components/scripture/ParallelView';
import { VersionPicker } from '../../../../src/components/scripture/VersionPicker';
import { ScripturePickerSheet } from '../../../../src/components/scripture/ScripturePickerSheet';
import { Button } from '../../../../src/components/ui/Button';
import { Text } from '../../../../src/components/ui/Text';
import { Divider } from '../../../../src/components/ui/Divider';
import { IconButton } from '../../../../src/components/ui/IconButton';
import { useBibleReader } from '../../../../src/hooks/useBibleReader';
import { useBookmarks } from '../../../../src/hooks/useBookmarks';
import { useNotes } from '../../../../src/hooks/useNotes';
import { useConcordance } from '../../../../src/hooks/useConcordance';
import { useCrossReferences } from '../../../../src/hooks/useCrossReferences';
import { useReaderStore, CHAPTERS_PER_BOOK } from '../../../../src/stores/readerStore';
import { markChapterAsRead } from '../../../../src/services/readingProgressService';
import { BOOK_NAMES } from '../../../../src/utils/constants';
import { getBookName } from '../../../../src/utils/bookTranslations';
import { getVersionAbbreviation, formatMultiVerseRef, cleanVerseText } from '../../../../src/utils/bibleUtils';
import { getAllVersions } from '../../../../src/services/bibleService';
import { subscribeDownloadProgress } from '../../../../src/services/bibleDownloadService';
import { hasNonLatinScript } from '../../../../src/utils/romanizer';
import type { BibleVersion } from '../../../../src/types/bible';
import type { Bookmark } from '../../../../src/types/user';
import { Ionicons } from '@expo/vector-icons';

export default function ChapterReaderScreen() {
  const { colors, spacing, borderRadius } = useTheme();
  const navigation = useNavigation();
  const { book, chapter, verse, from } = useLocalSearchParams<{ book: string; chapter: string; verse?: string; from?: string }>();
  const parsedBook = parseInt(Array.isArray(book) ? book[0] : (book || '1'), 10);
  const bookNumber = isNaN(parsedBook) ? 1 : Math.max(1, Math.min(66, parsedBook));
  const maxChapters = CHAPTERS_PER_BOOK[bookNumber] || 50;
  const parsedChapter = parseInt(Array.isArray(chapter) ? chapter[0] : (chapter || '1'), 10);
  const chapterNumber = isNaN(parsedChapter) ? 1 : Math.max(1, Math.min(maxChapters, parsedChapter));
  const rawVerse = Array.isArray(verse) ? verse[0] : verse;
  const parsedVerse = rawVerse ? parseInt(rawVerse, 10) : NaN;
  const routeTargetVerse = !isNaN(parsedVerse) && parsedVerse > 0 ? parsedVerse : null;

  // Zustand Store sync
  const {
    navigateTo,
    currentVersionId,
    fontSize,
    setFontSize,
    setVersion,
    dualLanguageEnabled,
    secondaryVersionId,
    setDualLanguageEnabled,
    setSecondaryVersion,
    showRomanized,
    toggleRomanized,
    swapLanguages,
  } = useReaderStore();
  
  // Update state store with current position
  useEffect(() => {
    navigateTo(bookNumber, chapterNumber);
  }, [bookNumber, chapterNumber, navigateTo]);

  // Hook layers. Load the chapter from the route: the store only catches up in
  // the effect above, after the first render.
  const { verses, secondaryVerseMap, loading, error: chapterError, reload: reloadChapter } = useBibleReader({
    bookNumber,
    chapter: chapterNumber,
  });

  // Dwell-gated reading tracking: only record chapter read once loaded and stayed on >= 5s
  useEffect(() => {
    if (loading || chapterError || verses.length === 0) return;
    const timer = setTimeout(() => {
      markChapterAsRead(currentVersionId, bookNumber, chapterNumber, 10).catch(() => {});
    }, 5000);
    return () => clearTimeout(timer);
  }, [loading, chapterError, verses.length, currentVersionId, bookNumber, chapterNumber]);
  const { add: addBookmark, removeByVerse: removeBookmarkByVerse, bookmarks, refetch: refetchBookmarks } = useBookmarks();
  const { getNote, save: saveNote } = useNotes({ autoFetch: false });
  const { originalWords, loadOriginalWords } = useConcordance();
  const { refs: crossRefs, loadRefs } = useCrossReferences();

  // Local component states
  const [versions, setVersions] = useState<BibleVersion[]>([]);
  const [downloadedVersions, setDownloadedVersions] = useState<BibleVersion[]>([]);
  type StudySheetMode = 'none' | 'actions' | 'concordance' | 'strongs' | 'cross_refs' | 'parallel';
  const [studySheetMode, setStudySheetMode] = useState<StudySheetMode>('none');
  const [selectedVerse, setSelectedVerse] = useState<number | null>(null);
  const [selectedVerses, setSelectedVerses] = useState<number[]>([]);
  const [highlightSheetVisible, setHighlightSheetVisible] = useState(false);
  
  // Note state
  const [noteContent, setNoteContent] = useState('');
  // Translation the existing note was written in (notes are shared across translations)
  const [noteVersionId, setNoteVersionId] = useState<string | null>(null);
  const [noteLoading, setNoteLoading] = useState(false);
  
  // Detail sheet states
  const [strongsNumber, setStrongsNumber] = useState<string | null>(null);
  const [versionSheetVisible, setVersionSheetVisible] = useState(false);
  const [dualSheetVisible, setDualSheetVisible] = useState(false);
  const [pickerSheetVisible, setPickerSheetVisible] = useState(false);
  const [jumpTarget, setJumpTarget] = useState<{ verse: number | null; token: number }>({
    verse: routeTargetVerse,
    token: 0,
  });

  // Sync target verse when route params change (Daily Verse, Book->Chapter->Verse, Cross-Ref)
  useEffect(() => {
    setJumpTarget((prev) => ({
      verse: routeTargetVerse,
      token: prev.token + 1,
    }));
  }, [bookNumber, chapterNumber, routeTargetVerse]);

  const loadVersions = useCallback(async () => {
    try {
      const all = await getAllVersions();
      setVersions(all);
      setDownloadedVersions(all.filter((v: BibleVersion) => v.isDownloaded));
    } catch (e) {
      console.error('[ChapterScreen] Error loading versions:', e);
    }
  }, []);

  // Keep active and downloaded versions synced across tab focus, downloads, and sheets
  useEffect(() => {
    loadVersions();
    const unsubFocus = navigation.addListener('focus', loadVersions);
    const unsubDL = subscribeDownloadProgress((prog) => {
      if (prog.stage === 'completed') loadVersions();
    });
    return () => {
      unsubFocus();
      unsubDL();
    };
  }, [navigation, loadVersions]);

  const hasNonLatinChapter = React.useMemo(() => {
    if (verses.some((v) => hasNonLatinScript(v.text))) return true;
    if (dualLanguageEnabled && secondaryVerseMap) {
      for (const sv of secondaryVerseMap.values()) {
        if (hasNonLatinScript(sv.text)) return true;
      }
    }
    return false;
  }, [verses, dualLanguageEnabled, secondaryVerseMap]);

  // Filter bookmarks for current chapter (per verse, across all translations)
  const chapterBookmarks = React.useMemo(() => {
    return bookmarks.filter(
      (b: Bookmark) => b.bookNumber === bookNumber && b.chapter === chapterNumber
    );
  }, [bookmarks, bookNumber, chapterNumber]);

  const noteLookupRef = React.useRef(0);

  // Handle multi-verse selection on tap (stable ref for React.memo on VerseText)
  const handleVerseTap = useCallback((verseNumber: number) => {
    setSelectedVerses((prev) => {
      let next: number[];
      if (prev.includes(verseNumber)) {
        next = prev.filter((v) => v !== verseNumber);
      } else {
        next = [...prev, verseNumber].sort((a, b) => a - b);
      }
      setSelectedVerse(next.length > 0 ? next[0] : null);
      return next;
    });
  }, []);

  const loadNoteForVerse = useCallback(async (verseNumber: number) => {
    const reqId = ++noteLookupRef.current;
    setNoteContent('');
    setNoteVersionId(null);
    setNoteLoading(true);
    try {
      const existingNote = await getNote(bookNumber, chapterNumber, verseNumber);
      if (reqId !== noteLookupRef.current) return;
      setNoteContent(existingNote ? existingNote.content : '');
      setNoteVersionId(existingNote ? existingNote.versionId : null);
    } finally {
      if (reqId === noteLookupRef.current) setNoteLoading(false);
    }
  }, [bookNumber, chapterNumber, getNote]);

  const handleVerseLongPress = useCallback(async (verseNumber: number) => {
    setSelectedVerses((prev) => {
      if (prev.includes(verseNumber)) return prev;
      return [...prev, verseNumber].sort((a, b) => a - b);
    });
    setSelectedVerse(verseNumber);
    setStudySheetMode('actions');
    await loadNoteForVerse(verseNumber);
  }, [loadNoteForVerse]);

  const handleShareSelected = async () => {
    if (selectedVerses.length === 0) return;
    const bookName = getBookName(bookNumber, currentVersionId);
    const refStr = formatMultiVerseRef(bookName, chapterNumber, selectedVerses);
    const versionAbbr = getVersionAbbreviation(currentVersionId);

    const verseTexts = selectedVerses.map((vNum) => {
      const vObj = verses.find((v) => v.verseNumber === vNum);
      const text = vObj ? cleanVerseText(vObj.text) : '';
      return `${vNum} ${text}`;
    });

    const fullMessage = `"${verseTexts.join('\n\n')}"\n\n— ${refStr} (${versionAbbr})\nShared via Miktam Bible`;

    try {
      await Share.share({
        message: fullMessage,
        title: refStr,
      });
    } catch (e) {
      console.error('[Share] Error sharing verses:', e);
    }
  };

  const handleApplyHighlightToAll = async (color: string) => {
    if (selectedVerses.length === 0) return;
    try {
      for (const vNum of selectedVerses) {
        await addBookmark(currentVersionId, bookNumber, chapterNumber, vNum, color);
      }
      refetchBookmarks();
      setHighlightSheetVisible(false);
      setSelectedVerses([]);
      setSelectedVerse(null);
    } catch (e) {
      console.error(e);
    }
  };

  const handleClearSelection = () => {
    setSelectedVerses([]);
    setSelectedVerse(null);
  };

  const handleApplyHighlight = async (color: string) => {
    if (selectedVerse === null) return;
    try {
      await addBookmark(currentVersionId, bookNumber, chapterNumber, selectedVerse, color);
      refetchBookmarks();
      setStudySheetMode('none');
      setSelectedVerses([]);
      setSelectedVerse(null);
    } catch (e) {
      console.error(e);
    }
  };

  const handleRemoveHighlight = async () => {
    if (selectedVerse === null) return;
    try {
      await removeBookmarkByVerse(bookNumber, chapterNumber, selectedVerse);
      refetchBookmarks();
    } catch (e) {
      console.error(e);
      Alert.alert('Error', 'Could not remove the highlight.');
    }
    setStudySheetMode('none');
    setSelectedVerses([]);
    setSelectedVerse(null);
  };

  const handleSaveNote = async () => {
    if (selectedVerse === null) return;
    const trimmed = noteContent.trim();
    if (!trimmed) {
      Alert.alert('Empty Note', 'Write a reflection note before saving.');
      return;
    }
    try {
      await saveNote(currentVersionId, bookNumber, chapterNumber, selectedVerse, trimmed);
      setStudySheetMode('none');
    } catch {
      Alert.alert('Error', 'Failed to save the note.');
    }
  };

  const handleOpenOriginalStudy = () => {
    if (selectedVerse === null) return;
    loadOriginalWords(bookNumber, chapterNumber, selectedVerse);
    setStudySheetMode('concordance');
  };

  const handleOpenCrossRefs = () => {
    if (selectedVerse === null) return;
    loadRefs(bookNumber, chapterNumber, selectedVerse, currentVersionId);
    setStudySheetMode('cross_refs');
  };

  const handleOpenParallel = () => {
    if (selectedVerse === null) return;
    setStudySheetMode('parallel');
  };

  const handleSelectStrongs = (num: string) => {
    setStrongsNumber(num);
    setStudySheetMode('strongs');
  };

  const handleNavigateFromCrossRef = (b: number, c: number, v: number) => {
    setStudySheetMode('none');
    setSelectedVerses([]);
    setSelectedVerse(null);
    if (b === bookNumber && c === chapterNumber) {
      setJumpTarget((prev) => ({ verse: v, token: prev.token + 1 }));
      return;
    }
    router.replace({
      pathname: '/(tabs)/read/[book]/[chapter]',
      params: { book: b.toString(), chapter: c.toString(), verse: v.toString() },
    });
  };

  const handleSelectScriptureLocation = (b: number, c: number, v?: number) => {
    setPickerSheetVisible(false);
    setSelectedVerses([]);
    setSelectedVerse(null);
    navigateTo(b, c);
    if (b === bookNumber && c === chapterNumber) {
      setJumpTarget((prev) => ({ verse: v ?? null, token: prev.token + 1 }));
      return;
    }
    router.replace({
      pathname: '/(tabs)/read/[book]/[chapter]',
      params: {
        book: b.toString(),
        chapter: c.toString(),
        ...(v ? { verse: v.toString() } : {}),
      },
    });
  };

  const handleViewAllVersesStrongs = (num: string) => {
    setStudySheetMode('none');
    router.push(`/concordance/${num}`);
  };

  const handleBack = () => {
    if (from === 'search') {
      router.navigate('/(tabs)/search');
      return;
    }
    // Always step back to this book's chapter/verse picker inside the Bible tab
    // instead of popping cross-tab back to Home (e.g. when opened from Daily Verse).
    router.replace({
      pathname: '/(tabs)/read/[book]',
      params: { book: bookNumber.toString() },
    });
  };

  // Title from the route, so the first frame already names the chapter being opened
  const titleBookName = getBookName(bookNumber, currentVersionId);

  return (
    <SafeAreaView edges={['top', 'left', 'right']} style={[styles.container, { backgroundColor: colors.background }]}>
      {/* Header: book and chapter get the whole first row; the reader controls
          sit on a second row so they can never cover the title on narrow
          phones or at large font sizes. */}
      <Header
        title={titleBookName}
        titleSuffix={String(chapterNumber)}
        titleLines={2}
        titleDropdown={true}
        onTitlePress={() => setPickerSheetVisible(true)}
        showBack={true}
        onBack={handleBack}
        showStreak={false}
        toolbar={
          <>
            <TouchableOpacity
              onPress={() => {
                loadVersions();
                setVersionSheetVisible(true);
              }}
              accessibilityRole="button"
              accessibilityLabel={`Translation: ${getVersionAbbreviation(currentVersionId)}. Change translation`}
              style={[
                styles.versionBadge,
                { backgroundColor: colors.surface, borderColor: colors.border }
              ]}
            >
              <Text variant="caption" color="primary" style={styles.versionBadgeText}>
                {getVersionAbbreviation(currentVersionId)}
              </Text>
            </TouchableOpacity>

            {/* Dual Language Badge */}
            <TouchableOpacity
              onPress={() => {
                loadVersions();
                setDualSheetVisible(true);
              }}
              accessibilityRole="button"
              accessibilityLabel={
                dualLanguageEnabled && secondaryVersionId
                  ? `Dual language on with ${getVersionAbbreviation(secondaryVersionId)}`
                  : 'Dual language off. Add a second translation'
              }
              style={[
                styles.dualBadge,
                dualLanguageEnabled
                  ? { backgroundColor: colors.primary, borderColor: colors.primary }
                  : { backgroundColor: colors.surface, borderColor: colors.border }
              ]}
            >
              <Ionicons
                name="globe-outline"
                size={12}
                color={dualLanguageEnabled ? colors.textInverse : colors.primary}
                style={{ marginRight: 3 }}
              />
              <Text
                variant="caption"
                style={[
                  styles.dualBadgeText,
                  { color: dualLanguageEnabled ? colors.textInverse : colors.primary }
                ]}
              >
                {dualLanguageEnabled && secondaryVersionId
                  ? getVersionAbbreviation(secondaryVersionId)
                  : '+ Dual'}
              </Text>
            </TouchableOpacity>

            {hasNonLatinChapter && (
              <TouchableOpacity
                onPress={toggleRomanized}
                accessibilityRole="button"
                accessibilityLabel={showRomanized ? 'Hide Romanized English letters' : 'Show Romanized English letters'}
                style={[
                  styles.dualBadge,
                  showRomanized
                    ? { backgroundColor: colors.primary, borderColor: colors.primary }
                    : { backgroundColor: colors.surface, borderColor: colors.border },
                ]}
              >
                <Text
                  variant="caption"
                  style={[
                    styles.dualBadgeText,
                    { color: showRomanized ? colors.textInverse : colors.primary },
                  ]}
                >
                  Aa Rom
                </Text>
              </TouchableOpacity>
            )}

            <View style={[styles.fontControlGroup, { borderColor: colors.border, backgroundColor: colors.surface }]}>
              <TouchableOpacity
                onPress={() => setFontSize(Math.max(14, fontSize - 2))}
                accessibilityRole="button"
                accessibilityLabel="Smaller text"
                hitSlop={{ top: 8, bottom: 8, left: 8, right: 4 }}
                style={styles.fontBtn}
              >
                <Ionicons name="remove" size={16} color={colors.primary} />
              </TouchableOpacity>
              <Text variant="caption" color="textSecondary" style={styles.fontSizeText}>
                A
              </Text>
              <TouchableOpacity
                onPress={() => setFontSize(Math.min(28, fontSize + 2))}
                accessibilityRole="button"
                accessibilityLabel="Larger text"
                hitSlop={{ top: 8, bottom: 8, left: 4, right: 8 }}
                style={styles.fontBtn}
              >
                <Ionicons name="add" size={16} color={colors.primary} />
              </TouchableOpacity>
            </View>
          </>
        }
      />

      {/* Scripture View */}
      <ChapterView
        verses={verses}
        bookmarks={chapterBookmarks}
        selectedVerseNumber={selectedVerse}
        selectedVerseNumbers={selectedVerses}
        highlightedVerseNumber={jumpTarget.verse}
        targetVerseNumber={jumpTarget.verse}
        scrollToken={jumpTarget.token}
        bookTitle={titleBookName}
        currentChapter={chapterNumber}
        onVerseTap={handleVerseTap}
        onVerseLongPress={handleVerseLongPress}
        fontSize={fontSize}
        secondaryVerseMap={secondaryVerseMap}
        secondaryVersionAbbr={secondaryVersionId ? getVersionAbbreviation(secondaryVersionId) : undefined}
        isDualMode={dualLanguageEnabled}
        showRomanized={showRomanized}
        loading={loading}
        error={chapterError}
        onRetry={reloadChapter}
        onNextChapter={
          bookNumber === 66 && chapterNumber >= maxChapters
            ? undefined
            : () => {
                if (chapterNumber < maxChapters) {
                  router.replace({
                    pathname: '/(tabs)/read/[book]/[chapter]',
                    params: { book: bookNumber.toString(), chapter: (chapterNumber + 1).toString() },
                  });
                } else if (bookNumber < 66) {
                  router.replace({
                    pathname: '/(tabs)/read/[book]/[chapter]',
                    params: { book: (bookNumber + 1).toString(), chapter: '1' },
                  });
                }
              }
        }
        onPrevChapter={
          bookNumber === 1 && chapterNumber <= 1
            ? undefined
            : () => {
                if (chapterNumber > 1) {
                  router.replace({
                    pathname: '/(tabs)/read/[book]/[chapter]',
                    params: { book: bookNumber.toString(), chapter: (chapterNumber - 1).toString() },
                  });
                } else if (bookNumber > 1) {
                  const prevBookChapters = CHAPTERS_PER_BOOK[bookNumber - 1] || 1;
                  router.replace({
                    pathname: '/(tabs)/read/[book]/[chapter]',
                    params: { book: (bookNumber - 1).toString(), chapter: prevBookChapters.toString() },
                  });
                }
              }
        }
      />

      {/* Floating Multi-Verse Selection Action Bar */}
      {selectedVerses.length > 0 && (
        <View
          style={[
            styles.floatingActionBar,
            {
              backgroundColor: colors.surfaceElevated,
              borderColor: colors.primary,
              borderRadius: borderRadius.lg,
            },
          ]}
        >
          <View style={styles.floatingRefInfo}>
            <Text variant="bodySmall" color="primary" style={{ fontWeight: 'bold' }}>
              {formatMultiVerseRef(getBookName(bookNumber, currentVersionId), chapterNumber, selectedVerses)}
            </Text>
            <Text variant="caption" color="textSecondary">
              {selectedVerses.length} {selectedVerses.length === 1 ? 'verse' : 'verses'} selected • {getVersionAbbreviation(currentVersionId)}
            </Text>
          </View>

          <View style={styles.floatingButtonsRow}>
            {/* Share Button */}
            <TouchableOpacity
              onPress={handleShareSelected}
              accessibilityRole="button"
              accessibilityLabel="Share selected verses"
              style={[styles.floatingActionBtn, { backgroundColor: colors.primary }]}
            >
              <Ionicons name="share-social" size={16} color={colors.textInverse} />
              <Text variant="caption" color="inverse" style={{ fontWeight: 'bold' }}>
                Share
              </Text>
            </TouchableOpacity>

            {/* Highlight Button */}
            <TouchableOpacity
              onPress={() => setHighlightSheetVisible(true)}
              accessibilityRole="button"
              accessibilityLabel="Highlight selected verses"
              style={[
                styles.floatingActionBtn,
                { backgroundColor: colors.surface, borderColor: colors.border, borderWidth: 1 },
              ]}
            >
              <Ionicons name="color-palette-outline" size={16} color={colors.primary} />
            </TouchableOpacity>

            {/* Study Button (available when 1 verse selected) */}
            {selectedVerses.length === 1 && (
              <TouchableOpacity
                onPress={() => {
                  setSelectedVerse(selectedVerses[0]);
                  setStudySheetMode('actions');
                  loadNoteForVerse(selectedVerses[0]);
                }}
                accessibilityRole="button"
                accessibilityLabel="Open verse study sheet"
                style={[
                  styles.floatingActionBtn,
                  { backgroundColor: colors.surface, borderColor: colors.border, borderWidth: 1 },
                ]}
              >
                <Ionicons name="book-outline" size={16} color={colors.primary} />
              </TouchableOpacity>
            )}

            {/* Close / Deselect */}
            <TouchableOpacity
              onPress={handleClearSelection}
              accessibilityRole="button"
              accessibilityLabel="Clear verse selection"
              style={[styles.floatingCloseBtn, { backgroundColor: colors.surface }]}
            >
              <Ionicons name="close" size={18} color={colors.textTertiary} />
            </TouchableOpacity>
          </View>
        </View>
      )}

      {/* Multi-verse Highlight Picker Sheet */}
      <BottomSheet
        visible={highlightSheetVisible}
        onClose={() => setHighlightSheetVisible(false)}
        title={`Highlight ${selectedVerses.length} Verses`}
      >
        <View style={{ paddingVertical: spacing.md, gap: spacing.md }}>
          <Text variant="bodySmall" color="textSecondary">
            Choose a highlight color for all {selectedVerses.length} selected verses:
          </Text>
          <HighlightColorPicker
            selectedColor=""
            onSelectColor={handleApplyHighlightToAll}
          />
        </View>
      </BottomSheet>

      {/* Unified Study BottomSheet */}
      <BottomSheet
        visible={studySheetMode !== 'none'}
        onClose={() => setStudySheetMode('none')}
        onBack={
          studySheetMode === 'strongs'
            ? () => setStudySheetMode('concordance')
            : studySheetMode !== 'actions'
            ? () => setStudySheetMode('actions')
            : undefined
        }
        title={
          studySheetMode === 'actions'
            ? selectedVerse !== null ? `Verse ${selectedVerse} Study` : 'Verse Study'
            : studySheetMode === 'concordance'
            ? `Word Study: ${getBookName(bookNumber, currentVersionId)} ${chapterNumber}:${selectedVerse}`
            : studySheetMode === 'strongs'
            ? `Strong's Dictionary: ${strongsNumber}`
            : studySheetMode === 'cross_refs'
            ? `Cross References: ${getBookName(bookNumber, currentVersionId)} ${chapterNumber}:${selectedVerse}`
            : studySheetMode === 'parallel'
            ? `Compare Translations: ${getBookName(bookNumber, currentVersionId)} ${chapterNumber}:${selectedVerse}`
            : undefined
        }
        scrollable={studySheetMode !== 'parallel'}
      >
        {studySheetMode === 'actions' && (
          <>
            <View style={styles.sheetSection}>
              <Text variant="h3" style={styles.sheetLabel}>
                Highlight Color
              </Text>
              <HighlightColorPicker
                selectedColor={
                  chapterBookmarks.find((b: Bookmark) => b.verseNumber === selectedVerse)?.highlightColor || ''
                }
                onSelectColor={handleApplyHighlight}
              />
              {chapterBookmarks.some((b: Bookmark) => b.verseNumber === selectedVerse) && (
                <Button
                  label="Remove Highlight"
                  onPress={handleRemoveHighlight}
                  variant="outline"
                  style={{ marginTop: spacing.xs }}
                />
              )}
            </View>

            <Divider style={{ marginVertical: spacing.md }} />

            {/* Study tools quick links */}
            <View style={[styles.toolRow, { gap: spacing.sm }]}>
              <Button
                label="Original Language"
                onPress={handleOpenOriginalStudy}
                variant="secondary"
                style={styles.toolBtn}
                icon={<Ionicons name="language" size={16} color={colors.primary} />}
              />
              <Button
                label="Cross References"
                onPress={handleOpenCrossRefs}
                variant="secondary"
                style={styles.toolBtn}
                icon={<Ionicons name="git-branch-outline" size={16} color={colors.primary} />}
              />
            </View>
            <Button
              label="Compare Translations"
              onPress={handleOpenParallel}
              variant="secondary"
              style={{ marginTop: spacing.sm }}
              icon={<Ionicons name="layers-outline" size={16} color={colors.primary} />}
            />

            <Divider style={{ marginVertical: spacing.md }} />

            {/* Notes editor */}
            <View style={styles.sheetSection}>
              <Text variant="h3" style={styles.sheetLabel}>
                Study Reflection Note
              </Text>
              {noteVersionId && noteVersionId.toLowerCase() !== (currentVersionId || '').toLowerCase() && (
                <Text variant="caption" color="textSecondary" style={{ marginBottom: spacing.xs }}>
                  Written while reading {noteVersionId.toUpperCase()}
                </Text>
              )}
              <TextInput
                value={noteContent}
                onChangeText={setNoteContent}
                placeholder="Write note/reflection on this verse..."
                placeholderTextColor={colors.textTertiary}
                multiline
                style={[
                  styles.noteInput,
                  {
                    color: colors.textPrimary,
                    borderColor: colors.border,
                    backgroundColor: colors.background,
                    borderRadius: borderRadius.md,
                    padding: spacing.md,
                  },
                ]}
              />
              <Button
                label={noteLoading ? 'Loading Note...' : 'Save Note'}
                onPress={handleSaveNote}
                disabled={noteLoading}
                variant="primary"
                style={{ marginTop: spacing.sm }}
              />
              <Button
                label="View All Study Notes →"
                onPress={() => {
                  setStudySheetMode('none');
                  router.push('/studies' as any);
                }}
                variant="ghost"
                style={{ marginTop: spacing.xs }}
              />
            </View>
          </>
        )}

        {studySheetMode === 'concordance' && (
          <InterlinearView originalWords={originalWords} onSelectStrongs={handleSelectStrongs} />
        )}

        {studySheetMode === 'strongs' && strongsNumber && (
          <StrongsPopover
            strongsNumber={strongsNumber}
            onClose={() => setStudySheetMode('none')}
            onViewAllVerses={handleViewAllVersesStrongs}
          />
        )}

        {studySheetMode === 'cross_refs' && (
          <CrossRefPanel refs={crossRefs} onNavigate={handleNavigateFromCrossRef} />
        )}

        {studySheetMode === 'parallel' && selectedVerse !== null && (
          <ParallelView
            bookNumber={bookNumber}
            chapter={chapterNumber}
            verseNumber={selectedVerse}
            downloadedVersions={downloadedVersions}
            fontSize={fontSize}
          />
        )}
      </BottomSheet>

      {/* Version Selector */}
      <BottomSheet
        visible={versionSheetVisible}
        onClose={() => setVersionSheetVisible(false)}
        title="Select Translation"
        maxHeight="88%"
        scrollable={false}
      >
        <VersionPicker
          versions={versions}
          selectedVersionId={currentVersionId || 'kjv'}
          onSelectVersion={(v) => {
            setVersion(v);
            setVersionSheetVisible(false);
          }}
          onVersionsUpdated={loadVersions}
          onClose={() => setVersionSheetVisible(false)}
        />
      </BottomSheet>

      {/* Book -> Chapter -> Verse Quick Selector Dropdown */}
      <BottomSheet
        visible={pickerSheetVisible}
        onClose={() => setPickerSheetVisible(false)}
        title="Go to Scripture"
        maxHeight="88%"
        scrollable={false}
      >
        {pickerSheetVisible && (
          <ScripturePickerSheet
            currentBookNumber={bookNumber}
            currentChapter={chapterNumber}
            versionId={currentVersionId || 'kjv'}
            onSelectLocation={handleSelectScriptureLocation}
          />
        )}
      </BottomSheet>

      {/* Dual Language Sheet */}
      <BottomSheet
        visible={dualSheetVisible}
        onClose={() => setDualSheetVisible(false)}
        title="Dual Language (Bilingual)"
        maxHeight="85%"
        scrollable={true}
      >
        <View style={styles.sheetSection}>
          {/* Enable / Disable Toggle Row */}
          <View style={styles.dualToggleRow}>
            <View style={{ flex: 1, paddingRight: 12 }}>
              <Text variant="h3" style={{ fontSize: 16, fontWeight: '700', marginBottom: 2 }}>
                Dual Language Mode
              </Text>
              <Text variant="bodySmall" color="textSecondary">
                Display two translations together verse-by-verse
              </Text>
            </View>
            <Switch
              value={dualLanguageEnabled}
              onValueChange={setDualLanguageEnabled}
              trackColor={{ false: colors.border, true: colors.primary }}
              thumbColor={colors.surface}
            />
          </View>

          {/* Primary & Secondary Language Indicator with Swap */}
          <View
            style={[
              styles.dualStatusBox,
              {
                backgroundColor: colors.surface,
                borderColor: colors.border,
                borderRadius: borderRadius.md,
                padding: spacing.md,
                marginTop: spacing.md,
              },
            ]}
          >
            <View style={styles.dualStatusRow}>
              <View style={styles.dualStatusCol}>
                <Text variant="caption" color="textTertiary" style={{ textTransform: 'uppercase', fontWeight: '600', fontSize: 11 }}>
                  Primary
                </Text>
                <Text variant="body" color="primary" style={{ fontWeight: '700', marginTop: 2 }}>
                  {getVersionAbbreviation(currentVersionId)}
                </Text>
              </View>

              <TouchableOpacity
                onPress={() => swapLanguages()}
                style={[
                  styles.swapButton,
                  {
                    backgroundColor: colors.primary + '15',
                    borderColor: colors.primary,
                  },
                ]}
                activeOpacity={0.7}
              >
                <Ionicons name="swap-horizontal" size={18} color={colors.primary} />
                <Text variant="caption" color="primary" style={{ fontWeight: '700', marginLeft: 4 }}>
                  Swap
                </Text>
              </TouchableOpacity>

              <View style={[styles.dualStatusCol, { alignItems: 'flex-end' }]}>
                <Text variant="caption" color="textTertiary" style={{ textTransform: 'uppercase', fontWeight: '600', fontSize: 11 }}>
                  Secondary
                </Text>
                <Text variant="body" color="primary" style={{ fontWeight: '700', marginTop: 2 }}>
                  {secondaryVersionId ? getVersionAbbreviation(secondaryVersionId) : 'None'}
                </Text>
              </View>
            </View>
          </View>

          <Divider style={{ marginVertical: spacing.lg }} />

          {/* Secondary Version Picker */}
          <Text variant="h3" style={[styles.sheetLabel, { marginBottom: spacing.xs }]}>
            Select Secondary Translation
          </Text>
          <Text variant="bodySmall" color="textSecondary" style={{ marginBottom: spacing.md }}>
            Choose a downloaded translation to display alongside your primary Bible:
          </Text>

          <View style={{ gap: spacing.sm, paddingBottom: spacing.xl }}>
            {downloadedVersions.length === 0 ? (
              <View style={{ paddingVertical: spacing.lg, alignItems: 'center' }}>
                <Text variant="bodySmall" color="textTertiary">
                  No downloaded translations found.
                </Text>
              </View>
            ) : (
              downloadedVersions.map((v) => {
                const isSelected = secondaryVersionId?.toLowerCase() === v.id.toLowerCase();
                const isPrimary = currentVersionId?.toLowerCase() === v.id.toLowerCase();

                return (
                  <TouchableOpacity
                    key={v.id}
                    onPress={() => {
                      if (isPrimary) {
                        swapLanguages();
                      } else {
                        setSecondaryVersion(v.id);
                        if (!dualLanguageEnabled) {
                          setDualLanguageEnabled(true);
                        }
                      }
                    }}
                    style={[
                      styles.versionOption,
                      {
                        borderColor: isSelected ? colors.primary : colors.border,
                        backgroundColor: isSelected ? colors.primary + '12' : colors.surface,
                        borderRadius: borderRadius.md,
                        padding: spacing.md,
                      },
                    ]}
                  >
                    <View style={{ flex: 1 }}>
                      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                        <Text
                          variant="body"
                          style={{
                            fontWeight: '700',
                            color: isSelected ? colors.primary : colors.textPrimary,
                          }}
                        >
                          {v.name} ({getVersionAbbreviation(v.id)})
                        </Text>
                        {isPrimary && (
                          <View style={[styles.primaryTag, { backgroundColor: colors.border }]}>
                            <Text variant="caption" style={{ fontSize: 10, fontWeight: '600' }}>
                              Primary
                            </Text>
                          </View>
                        )}
                      </View>
                      <Text variant="caption" color="textSecondary" style={{ marginTop: 2 }}>
                        {v.language.toUpperCase()} • {v.id.toUpperCase()}
                      </Text>
                    </View>

                    {isSelected && (
                      <Ionicons name="checkmark-circle" size={22} color={colors.primary} />
                    )}
                  </TouchableOpacity>
                );
              })
            )}
            <Button
              label="Browse & Download More Translations"
              variant="outline"
              onPress={() => {
                setDualSheetVisible(false);
                setVersionSheetVisible(true);
              }}
              style={{ marginTop: spacing.sm }}
              icon={<Ionicons name="cloud-download-outline" size={18} color={colors.primary} />}
            />
          </View>
        </View>
      </BottomSheet>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  versionBadge: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 6,
    borderWidth: 1,
  },
  versionBadgeText: {
    fontWeight: '700',
    fontSize: 12,
  },
  dualBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 6,
    borderWidth: 1,
  },
  dualBadgeText: {
    fontWeight: '700',
    fontSize: 12,
  },
  fontControlGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: 6,
    borderWidth: 1,
    paddingHorizontal: 4,
    paddingVertical: 4,
  },
  fontBtn: {
    paddingHorizontal: 4,
    paddingVertical: 2,
    justifyContent: 'center',
    alignItems: 'center',
  },
  fontSizeText: {
    fontSize: 13,
    fontWeight: 'bold',
    marginHorizontal: 4,
  },
  sheetSection: {
    width: '100%',
  },
  sheetLabel: {
    fontSize: 15,
    fontWeight: 'bold',
    marginBottom: 8,
  },
  toolRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: 8,
  },
  toolBtn: {
    flex: 1,
  },
  noteInput: {
    minHeight: 80,
    maxHeight: 150,
    borderWidth: 1,
    fontSize: 14,
    fontFamily: 'Outfit',
    textAlignVertical: 'top',
  },
  dualToggleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 4,
  },
  dualStatusBox: {
    borderWidth: 1,
  },
  dualStatusRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  dualStatusCol: {
    flex: 1,
  },
  swapButton: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 20,
    borderWidth: 1,
    marginHorizontal: 8,
  },
  versionOption: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
  },
  primaryTag: {
    paddingHorizontal: 6,
    paddingVertical: 1,
    borderRadius: 4,
  },
  floatingActionBar: {
    position: 'absolute',
    bottom: 24,
    left: 16,
    right: 16,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 10,
    paddingHorizontal: 14,
    borderWidth: 1.5,
    elevation: 8,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.35,
    shadowRadius: 6,
  },
  floatingRefInfo: {
    flex: 1,
    marginRight: 8,
  },
  floatingButtonsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  floatingActionBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: 8,
  },
  floatingCloseBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
