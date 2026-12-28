import React, { useEffect, useState } from 'react';
import { View, StyleSheet, ActivityIndicator, FlatList, Platform } from 'react-native';
import { useTheme } from '../../theme';
import { Text } from '../ui/Text';
import { Card } from '../ui/Card';
import { getVerse } from '../../services/bibleService';
import { cleanVerseText, getVersionAbbreviation, isComplexScript } from '../../utils/bibleUtils';
import type { BibleVersion, Verse } from '../../types/bible';

interface ParallelViewProps {
  bookNumber: number;
  chapter: number;
  verseNumber: number;
  downloadedVersions: BibleVersion[];
  fontSize: number;
}

interface ParallelItem {
  version: BibleVersion;
  verse: Verse | null;
  loading: boolean;
}

// Memoized Translation Card component for optimal rendering performance
const TranslationCard = React.memo(({ item, fontSize, colors, spacing }: {
  item: ParallelItem;
  fontSize: number;
  colors: any;
  spacing: any;
}) => {
  return (
    <Card style={styles.card}>
      <View style={styles.header}>
        <Text variant="h3" color="primary" style={{ fontWeight: 'bold' }}>
          {item.version.name} ({getVersionAbbreviation(item.version.id)})
        </Text>
      </View>
      {item.loading ? (
        <View style={styles.loadingContainer}>
          <ActivityIndicator color={colors.primary} size="small" />
        </View>
      ) : item.verse ? (() => {
        const isComplex = isComplexScript(item.verse.text);
        const pFontSize = fontSize - 1;
        const pLineHeight = isComplex
          ? Math.round(pFontSize * 1.85)
          : Math.round(pFontSize * 1.6);
        const pFontFamily = isComplex
          ? Platform.select({ android: 'sans-serif', default: undefined })
          : undefined;

        return (
          <Text
            variant="scripture"
            style={[
              styles.verseText,
              {
                fontSize: pFontSize,
                lineHeight: pLineHeight,
                ...(pFontFamily ? { fontFamily: pFontFamily } : {}),
              },
            ]}
          >
            {cleanVerseText(item.verse.text)}
          </Text>
        );
      })() : (
        <Text variant="caption" color="textTertiary">
          Verse not available in this version.
        </Text>
      )}
    </Card>
  );
});

export function ParallelView({
  bookNumber,
  chapter,
  verseNumber,
  downloadedVersions,
  fontSize,
}: ParallelViewProps) {
  const { colors, spacing } = useTheme();
  const [items, setItems] = useState<ParallelItem[]>([]);

  useEffect(() => {
    let active = true;
    async function loadParallelVerses() {
      const initialItems = downloadedVersions.map((v) => ({
        version: v,
        verse: null,
        loading: true,
      }));
      setItems(initialItems);

      const fetchedItems = await Promise.all(
        downloadedVersions.map(async (v) => {
          try {
            const verse = await getVerse(v.id, bookNumber, chapter, verseNumber);
            return { version: v, verse, loading: false };
          } catch (e) {
            console.error('[ParallelView] Failed to fetch verse for version', v.id, e);
            return { version: v, verse: null, loading: false };
          }
        })
      );
      if (active) setItems(fetchedItems);
    }

    if (downloadedVersions.length > 0) {
      loadParallelVerses();
    } else {
      setItems([]);
    }
    return () => {
      active = false;
    };
  }, [bookNumber, chapter, verseNumber, downloadedVersions]);

  if (downloadedVersions.length === 0) {
    return (
      <View style={styles.center}>
        <Text variant="bodySmall" color="textSecondary">
          No other Bible versions downloaded for comparison. Use the Version Selector in the Reader to download.
        </Text>
      </View>
    );
  }

  return (
    <FlatList
      data={items}
      keyExtractor={(item) => item.version.id}
      contentContainerStyle={[styles.listContent, { gap: spacing.md }]}
      showsVerticalScrollIndicator={false}
      renderItem={({ item }) => (
        <TranslationCard
          item={item}
          fontSize={fontSize}
          colors={colors}
          spacing={spacing}
        />
      )}
    />
  );
}

const styles = StyleSheet.create({
  listContent: {
    paddingVertical: 12,
  },
  card: {
    width: '100%',
  },
  header: {
    flexDirection: 'row',
    marginBottom: 6,
  },
  verseText: {
    marginTop: 4,
  },
  loadingContainer: {
    paddingVertical: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  center: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 24,
  },
});
