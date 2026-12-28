import React from 'react';
import { View, StyleSheet, TouchableOpacity, ScrollView, ActivityIndicator } from 'react-native';
import { useTheme } from '../../theme';
import { Text } from '../ui/Text';
import { Ionicons } from '@expo/vector-icons';

interface VerseGridProps {
  verseNumbers: number[];
  selectedVerse?: number | null;
  loading?: boolean;
  readChapterLabel?: string;
  onReadWholeChapter?: () => void;
  onSelectVerse: (verseNumber: number) => void;
}

export function VerseGrid({
  verseNumbers,
  selectedVerse = null,
  loading = false,
  readChapterLabel,
  onReadWholeChapter,
  onSelectVerse,
}: VerseGridProps) {
  const { colors, spacing, borderRadius } = useTheme();

  return (
    <ScrollView contentContainerStyle={styles.container} showsVerticalScrollIndicator={false}>
      {onReadWholeChapter && (
        <TouchableOpacity
          onPress={onReadWholeChapter}
          activeOpacity={0.8}
          style={[
            styles.readAllBtn,
            {
              backgroundColor: colors.primary + '14',
              borderColor: colors.primary,
              borderRadius: borderRadius.md,
              paddingHorizontal: spacing.md,
              paddingVertical: spacing.sm + 2,
              marginBottom: spacing.md,
            },
          ]}
        >
          <Ionicons name="book-outline" size={18} color={colors.primary} />
          <Text variant="bodySmall" color="primary" style={styles.readAllText}>
            {readChapterLabel || 'Read Chapter from Verse 1'}
          </Text>
          <Ionicons name="arrow-forward" size={16} color={colors.primary} />
        </TouchableOpacity>
      )}

      {loading ? (
        <View style={styles.centerBox}>
          <ActivityIndicator size="small" color={colors.primary} />
          <Text variant="bodySmall" color="textSecondary" style={{ marginTop: spacing.xs }}>
            Loading verses...
          </Text>
        </View>
      ) : verseNumbers.length === 0 ? (
        <View style={styles.centerBox}>
          <Text variant="bodySmall" color="textSecondary" style={{ textAlign: 'center' }}>
            No verses found for this chapter in the selected translation.
          </Text>
        </View>
      ) : (
        <View style={styles.grid}>
          {verseNumbers.map((vNum) => {
            const isSelected = selectedVerse === vNum;
            return (
              <TouchableOpacity
                key={vNum}
                onPress={() => onSelectVerse(vNum)}
                activeOpacity={0.8}
                accessibilityRole="button"
                accessibilityLabel={`Verse ${vNum}`}
                style={[
                  styles.verseItem,
                  {
                    backgroundColor: isSelected ? colors.primary : colors.surface,
                    borderColor: isSelected ? colors.primary : colors.border,
                    borderRadius: borderRadius.sm,
                  },
                ]}
              >
                <Text
                  variant="body"
                  color={isSelected ? 'inverse' : 'primary'}
                  style={styles.text}
                >
                  {vNum}
                </Text>
              </TouchableOpacity>
            );
          })}
        </View>
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: {
    paddingVertical: 8,
    paddingBottom: 32,
  },
  readAllBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    borderWidth: 1,
  },
  readAllText: {
    fontWeight: '700',
  },
  centerBox: {
    paddingVertical: 28,
    alignItems: 'center',
    justifyContent: 'center',
  },
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
    justifyContent: 'center',
  },
  verseItem: {
    width: 56,
    height: 52,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
  },
  text: {
    fontWeight: 'bold',
  },
});
