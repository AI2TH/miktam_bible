import React, { useEffect, useMemo, useState } from 'react';
import { View, StyleSheet, TouchableOpacity, TextInput, ScrollView } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../../theme';
import { Text } from '../ui/Text';
import { ChapterGrid } from './ChapterGrid';
import { VerseGrid } from './VerseGrid';
import { BOOK_NAMES } from '../../utils/constants';
import { getBookName, getBookAbbreviation } from '../../utils/bookTranslations';
import { getBooks, getChapterVerses } from '../../services/bibleService';
import { CHAPTERS_PER_BOOK } from '../../stores/readerStore';

type PickerStep = 'book' | 'chapter' | 'verse';

interface ScripturePickerSheetProps {
  currentBookNumber: number;
  currentChapter: number;
  versionId: string;
  onSelectLocation: (bookNumber: number, chapterNumber: number, verseNumber?: number) => void;
}

export function ScripturePickerSheet({
  currentBookNumber,
  currentChapter,
  versionId,
  onSelectLocation,
}: ScripturePickerSheetProps) {
  const { colors, spacing, borderRadius } = useTheme();
  const [step, setStep] = useState<PickerStep>('book');
  const [draftBook, setDraftBook] = useState(currentBookNumber);
  const [draftChapter, setDraftChapter] = useState(currentChapter);
  const [testament, setTestament] = useState<'OT' | 'NT'>(currentBookNumber >= 40 ? 'NT' : 'OT');
  const [search, setSearch] = useState('');
  const [availableBooks, setAvailableBooks] = useState<Set<number> | null>(null);
  const [verseNumbers, setVerseNumbers] = useState<number[]>([]);
  const [versesLoading, setVersesLoading] = useState(false);

  // Sync when reopened on a new chapter/book
  useEffect(() => {
    setDraftBook(currentBookNumber);
    setDraftChapter(currentChapter);
    setTestament(currentBookNumber >= 40 ? 'NT' : 'OT');
    setStep('book');
    setSearch('');
  }, [currentBookNumber, currentChapter]);

  // Check which books exist in the active translation
  useEffect(() => {
    let active = true;
    async function loadBooks() {
      if (!versionId || versionId.toLowerCase() === 'kjv') {
        setAvailableBooks(null);
        return;
      }
      try {
        const books = await getBooks(versionId);
        if (!active) return;
        setAvailableBooks(books.length > 0 ? new Set(books.map((b) => b.bookNumber)) : null);
      } catch {
        if (active) setAvailableBooks(null);
      }
    }
    loadBooks();
    return () => {
      active = false;
    };
  }, [versionId]);

  // Fetch verse list whenever the user enters the Verse step
  useEffect(() => {
    if (step !== 'verse') return;
    let active = true;
    setVersesLoading(true);
    getChapterVerses(versionId, draftBook, draftChapter)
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
  }, [step, versionId, draftBook, draftChapter]);

  const allBooks = useMemo(() => {
    return Object.keys(BOOK_NAMES).map((k) => {
      const bookNumber = parseInt(k, 10);
      return {
        bookNumber,
        name: getBookName(bookNumber, versionId),
        abbr: getBookAbbreviation(bookNumber, versionId),
        englishName: BOOK_NAMES[bookNumber],
      };
    });
  }, [versionId]);

  const filteredBooks = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (q) {
      return allBooks.filter(
        (b) =>
          b.name.toLowerCase().includes(q) ||
          b.englishName.toLowerCase().includes(q) ||
          b.abbr.toLowerCase().includes(q)
      );
    }
    return allBooks.filter((b) => (testament === 'OT' ? b.bookNumber <= 39 : b.bookNumber >= 40));
  }, [allBooks, search, testament]);

  const draftBookName = getBookName(draftBook, versionId);
  const totalChapters = CHAPTERS_PER_BOOK[draftBook] || 1;

  const handlePickBook = (bookNumber: number) => {
    setDraftBook(bookNumber);
    const maxCh = CHAPTERS_PER_BOOK[bookNumber] || 1;
    setDraftChapter(bookNumber === currentBookNumber ? Math.min(currentChapter, maxCh) : 1);
    setStep('chapter');
  };

  const handlePickChapter = (chapterNumber: number) => {
    setDraftChapter(chapterNumber);
    setStep('verse');
  };

  return (
    <View style={styles.root}>
      {/* Step Pills: Book -> Chapter -> Verse */}
      <View style={[styles.stepBar, { backgroundColor: colors.surface, borderColor: colors.border, borderRadius: borderRadius.md }]}>
        {([
          { id: 'book', label: draftBookName },
          { id: 'chapter', label: `Ch ${draftChapter}` },
          { id: 'verse', label: 'Verse' },
        ] as const).map((item) => {
          const isActive = step === item.id;
          return (
            <TouchableOpacity
              key={item.id}
              onPress={() => setStep(item.id)}
              activeOpacity={0.75}
              style={[
                styles.stepPill,
                {
                  backgroundColor: isActive ? colors.primary : 'transparent',
                  borderRadius: borderRadius.sm,
                },
              ]}
            >
              <Text
                variant="caption"
                color={isActive ? 'inverse' : 'textSecondary'}
                numberOfLines={1}
                style={styles.stepPillText}
              >
                {item.label}
              </Text>
            </TouchableOpacity>
          );
        })}
      </View>

      {step === 'book' && (
        <View style={styles.stepBody}>
          <View
            style={[
              styles.searchRow,
              {
                backgroundColor: colors.surface,
                borderColor: colors.border,
                borderRadius: borderRadius.md,
                paddingHorizontal: spacing.sm + 2,
              },
            ]}
          >
            <Ionicons name="search" size={16} color={colors.textTertiary} />
            <TextInput
              value={search}
              onChangeText={setSearch}
              placeholder="Search books..."
              placeholderTextColor={colors.textTertiary}
              style={[styles.searchInput, { color: colors.textPrimary }]}
            />
            {search.length > 0 && (
              <TouchableOpacity onPress={() => setSearch('')} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
                <Ionicons name="close-circle" size={16} color={colors.textTertiary} />
              </TouchableOpacity>
            )}
          </View>

          {search.trim().length === 0 && (
            <View style={[styles.testamentBar, { backgroundColor: colors.surface, borderRadius: borderRadius.md }]}>
              {(['OT', 'NT'] as const).map((t) => {
                const active = testament === t;
                return (
                  <TouchableOpacity
                    key={t}
                    onPress={() => setTestament(t)}
                    style={[
                      styles.testamentBtn,
                      {
                        backgroundColor: active ? colors.primary : 'transparent',
                        borderRadius: borderRadius.sm,
                      },
                    ]}
                  >
                    <Text variant="caption" color={active ? 'inverse' : 'textSecondary'} style={{ fontWeight: '700' }}>
                      {t === 'OT' ? 'Old Testament' : 'New Testament'}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>
          )}

          <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.booksScroll}>
            <View style={styles.booksGrid}>
              {filteredBooks.map((b) => {
                const isAvailable = availableBooks === null || availableBooks.has(b.bookNumber);
                const isCurrent = b.bookNumber === draftBook;
                return (
                  <TouchableOpacity
                    key={b.bookNumber}
                    disabled={!isAvailable}
                    onPress={() => handlePickBook(b.bookNumber)}
                    activeOpacity={0.8}
                    style={[
                      styles.bookChip,
                      {
                        backgroundColor: isCurrent ? colors.primary : colors.surface,
                        borderColor: isCurrent ? colors.primary : isAvailable ? colors.border : colors.borderMuted,
                        borderRadius: borderRadius.sm,
                        opacity: isAvailable ? 1 : 0.35,
                      },
                    ]}
                  >
                    <Text
                      variant="bodySmall"
                      color={isCurrent ? 'inverse' : 'textPrimary'}
                      style={{ fontWeight: '700' }}
                      numberOfLines={1}
                    >
                      {b.abbr}
                    </Text>
                    <Text
                      variant="caption"
                      color={isCurrent ? 'inverse' : 'textSecondary'}
                      style={{ fontSize: 11, textAlign: 'center' }}
                      numberOfLines={1}
                    >
                      {b.name}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>
          </ScrollView>
        </View>
      )}

      {step === 'chapter' && (
        <View style={styles.stepBody}>
          <ChapterGrid
            totalChapters={totalChapters}
            selectedChapter={draftBook === currentBookNumber ? currentChapter : draftChapter}
            onSelectChapter={handlePickChapter}
          />
        </View>
      )}

      {step === 'verse' && (
        <View style={styles.stepBody}>
          <VerseGrid
            verseNumbers={verseNumbers}
            loading={versesLoading}
            readChapterLabel={`Read ${draftBookName} ${draftChapter}`}
            onReadWholeChapter={() => onSelectLocation(draftBook, draftChapter)}
            onSelectVerse={(vNum) => onSelectLocation(draftBook, draftChapter, vNum)}
          />
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
  stepBar: {
    flexDirection: 'row',
    borderWidth: 1,
    padding: 3,
    gap: 4,
    marginBottom: 12,
  },
  stepPill: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 8,
    paddingHorizontal: 6,
  },
  stepPillText: {
    fontWeight: '700',
  },
  stepBody: {
    flex: 1,
  },
  searchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    height: 40,
    gap: 8,
    marginBottom: 10,
  },
  searchInput: {
    flex: 1,
    fontSize: 14,
    paddingVertical: 4,
  },
  testamentBar: {
    flexDirection: 'row',
    padding: 3,
    marginBottom: 10,
    gap: 4,
  },
  testamentBtn: {
    flex: 1,
    alignItems: 'center',
    paddingVertical: 7,
  },
  booksScroll: {
    paddingBottom: 28,
  },
  booksGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    gap: 8,
  },
  bookChip: {
    width: '31%',
    minHeight: 58,
    paddingHorizontal: 6,
    paddingVertical: 8,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
