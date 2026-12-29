import React from 'react';
import { StyleSheet, TouchableOpacity, View, Platform } from 'react-native';
import { useTheme } from '../../theme';
import { Text } from '../ui/Text';
import type { Verse } from '../../types/bible';
import { cleanVerseText, isComplexScript } from '../../utils/bibleUtils';
import { hasNonLatinScript, romanizeText } from '../../utils/romanizer';

interface VerseTextProps {
  verse: Verse;
  highlightColor?: string | null;
  isSelected?: boolean;
  onTap: (verseNumber: number) => void;
  onLongPress: (verseNumber: number) => void;
  fontSize: number;
  secondaryVerse?: Verse | null;
  secondaryVersionAbbr?: string;
  isDualMode?: boolean;
  showRomanized?: boolean;
}

export const VerseText = React.memo(function VerseText({
  verse,
  highlightColor = null,
  isSelected = false,
  onTap,
  onLongPress,
  fontSize,
  secondaryVerse,
  secondaryVersionAbbr,
  isDualMode = false,
  showRomanized = false,
}: VerseTextProps) {
  const { colors, spacing, borderRadius } = useTheme();

  const cleanPrimary = cleanVerseText(verse.text);
  const isPrimaryComplex = isComplexScript(verse.text);
  const primaryLineHeight = isPrimaryComplex
    ? Math.round(fontSize * 1.85)
    : Math.round(fontSize * 1.6);
  const primaryFontFamily = isPrimaryComplex
    ? Platform.select({ android: 'sans-serif', default: undefined })
    : undefined;
  const primaryRomanized =
    showRomanized && hasNonLatinScript(cleanPrimary) ? romanizeText(cleanPrimary) : null;

  return (
    <TouchableOpacity
      activeOpacity={0.8}
      onPress={() => onTap(verse.verseNumber)}
      onLongPress={() => onLongPress(verse.verseNumber)}
      style={[
        styles.container,
        {
          paddingVertical: spacing.sm,
          paddingHorizontal: spacing.sm,
          borderRadius: borderRadius.sm,
          backgroundColor: isSelected
            ? 'rgba(201,165,92,0.15)' // Warm gold highlight for selection
            : highlightColor ? highlightColor + '20' : 'transparent', // Subtle background for user highlights
        },
      ]}
    >
      <Text
        variant="scripture"
        style={[
          styles.scriptureText,
          {
            fontSize,
            lineHeight: primaryLineHeight,
            ...(primaryFontFamily ? { fontFamily: primaryFontFamily } : {}),
          },
        ]}
      >
        {/* Gold verse number: rendered as an inline span without fixed lineHeight */}
        <Text
          inline
          color="gold"
          style={[
            styles.verseNumber,
            {
              fontSize: Math.round(fontSize * 0.72),
              fontWeight: 'bold',
              ...(primaryFontFamily ? { fontFamily: primaryFontFamily } : {}),
            },
          ]}
        >
          {verse.verseNumber}{' '}
        </Text>

        {/* Primary verse text */}
        {cleanPrimary}
      </Text>

      {/* Inline Phonetic Romanization for primary verse when enabled */}
      {primaryRomanized ? (
        <Text
          variant="bodySmall"
          color="textSecondary"
          style={{
            marginTop: 4,
            fontSize: Math.max(12, Math.round(fontSize * 0.85)),
            lineHeight: Math.round(Math.max(12, fontSize * 0.85) * 1.45),
            fontStyle: 'italic',
          }}
        >
          {primaryRomanized}
        </Text>
      ) : null}

      {/* Secondary translation text (Dual Language Mode) */}
      {isDualMode && secondaryVersionAbbr && (() => {
        const secText = secondaryVerse ? cleanVerseText(secondaryVerse.text) : 'Verse not available in this translation.';
        const secRomanized =
          showRomanized && secondaryVerse && hasNonLatinScript(secText) ? romanizeText(secText) : null;
        const isSecComplex = secondaryVerse ? isComplexScript(secondaryVerse.text) : false;
        const secFontSize = Math.max(12, Math.round(fontSize * 0.92));
        const secLineHeight = isSecComplex
          ? Math.round(secFontSize * 1.85)
          : Math.round(secFontSize * 1.55);
        const secFontFamily = isSecComplex
          ? Platform.select({ android: 'sans-serif', default: undefined })
          : undefined;

        return (
          <View
            style={[
              styles.secondaryBlock,
              {
                backgroundColor: colors.surface,
                borderColor: colors.border,
                borderLeftColor: colors.primary,
                borderRadius: borderRadius.sm,
                paddingHorizontal: spacing.sm + 2,
                paddingVertical: spacing.sm,
                marginTop: spacing.xs + 4,
              },
            ]}
          >
            <View style={styles.secondaryHeader}>
              <View
                style={[
                  styles.badgePill,
                  {
                    backgroundColor: colors.primary + '25',
                    borderColor: colors.primary + '60',
                    borderWidth: 1,
                    borderRadius: borderRadius.sm,
                    paddingHorizontal: 6,
                    paddingVertical: 2,
                  },
                ]}
              >
                <Text
                  variant="caption"
                  color="primary"
                  style={{ fontSize: 11, fontWeight: '700', letterSpacing: 0.5 }}
                >
                  {secondaryVersionAbbr.toUpperCase()}
                </Text>
              </View>
            </View>
            <Text
              variant="scripture"
              color={secondaryVerse ? 'textPrimary' : 'textTertiary'}
              style={[
                styles.secondaryText,
                {
                  fontSize: secFontSize,
                  lineHeight: secLineHeight,
                  color: secondaryVerse ? colors.textPrimary : colors.textTertiary,
                  fontStyle: secondaryVerse ? 'normal' : 'italic',
                  opacity: secondaryVerse ? 0.96 : 0.7,
                  ...(secFontFamily ? { fontFamily: secFontFamily } : {}),
                },
              ]}
            >
              {secText}
            </Text>
            {secRomanized ? (
              <Text
                variant="bodySmall"
                color="textSecondary"
                style={{
                  marginTop: 4,
                  fontSize: Math.max(11, Math.round(secFontSize * 0.85)),
                  lineHeight: Math.round(Math.max(11, secFontSize * 0.85) * 1.45),
                  fontStyle: 'italic',
                }}
              >
                {secRomanized}
              </Text>
            ) : null}
          </View>
        );
      })()}
    </TouchableOpacity>
  );
});

const styles = StyleSheet.create({
  container: {
    width: '100%',
  },
  verseNumber: {
    marginRight: 4,
  },
  scriptureText: {
    // Standard text wraps perfectly on its own
  },
  secondaryBlock: {
    borderLeftWidth: 3,
    borderWidth: 1,
  },
  secondaryHeader: {
    flexDirection: 'row',
    marginBottom: 2,
  },
  badgePill: {
    alignSelf: 'flex-start',
  },
  secondaryText: {
    marginTop: 2,
  },
});

