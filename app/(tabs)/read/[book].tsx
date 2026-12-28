import React, { useEffect, useState, useCallback } from 'react';
import { View, StyleSheet, BackHandler } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useLocalSearchParams, router } from 'expo-router';
import { useTheme } from '../../../src/theme';
import { Header } from '../../../src/components/shared/Header';
import { ChapterGrid } from '../../../src/components/scripture/ChapterGrid';
import { VerseGrid } from '../../../src/components/scripture/VerseGrid';
import { useReaderStore, CHAPTERS_PER_BOOK } from '../../../src/stores/readerStore';
import { getBookName } from '../../../src/utils/bookTranslations';
import { getChapterVerses } from '../../../src/services/bibleService';

export default function BookChaptersScreen() {
  const { colors, spacing } = useTheme();
  const { book } = useLocalSearchParams<{ book: string }>();
  const { currentVersionId, currentBookNumber, currentChapter, navigateTo } = useReaderStore();

  const parsedBook = parseInt(Array.isArray(book) ? book[0] : (book || '1'), 10);
  const bookNumber = isNaN(parsedBook) ? 1 : Math.max(1, Math.min(66, parsedBook));
  const bookName = getBookName(bookNumber, currentVersionId);
  const totalChapters = CHAPTERS_PER_BOOK[bookNumber] || 1;

  const [selectedChapter, setSelectedChapter] = useState<number | null>(null);
  const [verseNumbers, setVerseNumbers] = useState<number[]>([]);
  const [versesLoading, setVersesLoading] = useState(false);

  // Reset verse step when switching books
  useEffect(() => {
    setSelectedChapter(null);
    setVerseNumbers([]);
  }, [bookNumber]);

  useEffect(() => {
    if (selectedChapter === null) return;
    let active = true;
    setVersesLoading(true);
    getChapterVerses(currentVersionId, bookNumber, selectedChapter)
      .then((verses) => {
        if (!active) return;
        setVerseNumbers(verses.map((v) => v.verseNumber));
      })
      .catch(() => {
        if (active) setVerseNumbers([]);
      })
      .finally(() => {
        if (active) setVersesLoading(false);
      });
    return () => {
      active = false;
    };
  }, [currentVersionId, bookNumber, selectedChapter]);

  const handleBack = useCallback(() => {
    if (selectedChapter !== null) {
      setSelectedChapter(null);
      return;
    }
    // Always return to the Bible books & translation screen rather than bouncing cross-tab to Home
    router.replace('/(tabs)/read');
  }, [selectedChapter]);

  useEffect(() => {
    if (selectedChapter === null) return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      setSelectedChapter(null);
      return true;
    });
    return () => sub.remove();
  }, [selectedChapter]);

  const handleSelectChapter = (chapterNumber: number) => {
    setSelectedChapter(chapterNumber);
  };

  const openChapter = (chapterNumber: number, verseNumber?: number) => {
    navigateTo(bookNumber, chapterNumber);
    router.push({
      pathname: '/(tabs)/read/[book]/[chapter]',
      params: {
        book: bookNumber.toString(),
        chapter: chapterNumber.toString(),
        ...(verseNumber ? { verse: verseNumber.toString() } : {}),
      },
    });
  };

  return (
    <SafeAreaView edges={['top', 'left', 'right']} style={[styles.container, { backgroundColor: colors.background }]}>
      <Header
        title={bookName}
        titleSuffix={selectedChapter !== null ? String(selectedChapter) : undefined}
        subtitle={selectedChapter !== null ? 'Select a verse' : 'Select a chapter'}
        showBack={true}
        onBack={handleBack}
      />
      <View style={[styles.content, { padding: spacing.base }]}>
        {selectedChapter === null ? (
          <ChapterGrid
            totalChapters={totalChapters}
            selectedChapter={bookNumber === currentBookNumber ? currentChapter : null}
            onSelectChapter={handleSelectChapter}
          />
        ) : (
          <VerseGrid
            verseNumbers={verseNumbers}
            loading={versesLoading}
            readChapterLabel={`Read ${bookName} ${selectedChapter}`}
            onReadWholeChapter={() => openChapter(selectedChapter)}
            onSelectVerse={(vNum) => openChapter(selectedChapter, vNum)}
          />
        )}
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  content: {
    flex: 1,
  },
});
