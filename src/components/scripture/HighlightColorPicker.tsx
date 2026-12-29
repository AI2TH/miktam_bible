import React, { useEffect, useState } from 'react';
import {
  View,
  TouchableOpacity,
  StyleSheet,
  Modal,
  TextInput,
  ScrollView,
  KeyboardAvoidingView,
  Platform,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../../theme';
import { HIGHLIGHT_COLORS } from '../../theme/colors';
import { useHighlightLabelsStore } from '../../stores/highlightLabelsStore';
import { Text } from '../ui/Text';
import { Button } from '../ui/Button';

interface HighlightColorPickerProps {
  selectedColor: string;
  onSelectColor: (color: string) => void;
  showLabels?: boolean;
  allowEditLabels?: boolean;
}

export function HighlightColorPicker({
  selectedColor,
  onSelectColor,
  showLabels = true,
  allowEditLabels = true,
}: HighlightColorPickerProps) {
  const { colors, spacing, borderRadius } = useTheme();
  const { labels, hydrate, setLabel, resetLabels } = useHighlightLabelsStore();
  const [editModalVisible, setEditModalVisible] = useState(false);
  const [draftLabels, setDraftLabels] = useState<Record<string, string>>({});

  useEffect(() => {
    hydrate();
  }, [hydrate]);

  const openEditor = () => {
    setDraftLabels({ ...labels });
    setEditModalVisible(true);
  };

  const handleSaveLabels = async () => {
    for (const item of HIGHLIGHT_COLORS) {
      await setLabel(item.value, draftLabels[item.value] ?? labels[item.value] ?? item.name);
    }
    setEditModalVisible(false);
  };

  const handleReset = async () => {
    await resetLabels();
    setDraftLabels({ ...useHighlightLabelsStore.getState().labels });
  };

  return (
    <View style={styles.wrap}>
      <View style={[styles.container, { gap: spacing.sm }]}>
        {HIGHLIGHT_COLORS.map((item) => {
          const isSelected = selectedColor.toLowerCase() === item.value.toLowerCase();
          const categoryLabel = labels[item.value] || item.name;
          return (
            <TouchableOpacity
              key={item.name}
              onPress={() => onSelectColor(item.value)}
              style={styles.swatchCol}
              accessibilityRole="radio"
              accessibilityState={{ selected: isSelected }}
              accessibilityLabel={`${categoryLabel} (${item.name}) highlight color`}
              activeOpacity={0.75}
            >
              <View
                style={[
                  styles.circle,
                  {
                    backgroundColor: item.value,
                    borderRadius: borderRadius.full,
                    borderColor: isSelected ? colors.textPrimary : colors.border,
                    borderWidth: isSelected ? 3 : 1,
                  },
                ]}
              >
                {isSelected && <Ionicons name="checkmark" size={18} color="#1A1A24" />}
              </View>
              {showLabels && (
                <Text
                  variant="caption"
                  numberOfLines={1}
                  color={isSelected ? 'primary' : 'textSecondary'}
                  style={[styles.labelText, isSelected && { fontWeight: '700' }]}
                >
                  {categoryLabel}
                </Text>
              )}
            </TouchableOpacity>
          );
        })}
      </View>

      {allowEditLabels && (
        <TouchableOpacity
          onPress={openEditor}
          style={styles.editLink}
          accessibilityRole="button"
          accessibilityLabel="Customize highlight color category names"
          hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
        >
          <Ionicons name="create-outline" size={14} color={colors.primary} />
          <Text variant="caption" color="primary" style={{ fontWeight: '600' }}>
            Edit Color Names
          </Text>
        </TouchableOpacity>
      )}

      {/* Custom Color Category Editor Modal */}
      <Modal
        visible={editModalVisible}
        transparent
        statusBarTranslucent
        animationType="fade"
        onRequestClose={() => setEditModalVisible(false)}
      >
        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
          style={styles.modalOverlay}
        >
          <View
            style={[
              styles.modalCard,
              {
                backgroundColor: colors.background,
                borderColor: colors.border,
                borderRadius: borderRadius.lg,
              },
            ]}
          >
            <View style={styles.modalHeader}>
              <Text variant="h3" style={{ fontWeight: '700', flex: 1 }}>
                Color Categories
              </Text>
              <TouchableOpacity
                onPress={() => setEditModalVisible(false)}
                accessibilityRole="button"
                accessibilityLabel="Close color categories editor"
                hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
              >
                <Ionicons name="close" size={22} color={colors.textSecondary} />
              </TouchableOpacity>
            </View>
            <Text variant="caption" color="textSecondary" style={{ marginBottom: spacing.sm }}>
              Name each color so you can organize highlights &amp; study notes (e.g. Bible Study, Love, Prayer, Promise).
            </Text>

            <ScrollView style={{ flexShrink: 1 }} contentContainerStyle={{ gap: 10, paddingVertical: 4 }}>
              {HIGHLIGHT_COLORS.map((item) => (
                <View key={item.value} style={styles.editorRow}>
                  <View
                    style={[
                      styles.editorDot,
                      { backgroundColor: item.value, borderColor: colors.border },
                    ]}
                  />
                  <TextInput
                    value={draftLabels[item.value] ?? ''}
                    onChangeText={(txt) =>
                      setDraftLabels((prev) => ({ ...prev, [item.value]: txt }))
                    }
                    placeholder={item.name}
                    placeholderTextColor={colors.textTertiary}
                    maxLength={24}
                    style={[
                      styles.editorInput,
                      {
                        color: colors.textPrimary,
                        backgroundColor: colors.surface,
                        borderColor: colors.border,
                        borderRadius: borderRadius.md,
                      },
                    ]}
                  />
                </View>
              ))}
            </ScrollView>

            <View style={styles.modalActions}>
              <Button label="Reset" onPress={handleReset} variant="ghost" style={{ flex: 0.7 }} />
              <Button
                label="Cancel"
                onPress={() => setEditModalVisible(false)}
                variant="outline"
                style={{ flex: 1 }}
              />
              <Button label="Save" onPress={handleSaveLabels} variant="primary" style={{ flex: 1 }} />
            </View>
          </View>
        </KeyboardAvoidingView>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    width: '100%',
    paddingVertical: 6,
  },
  container: {
    flexDirection: 'row',
    justifyContent: 'space-around',
    alignItems: 'flex-start',
  },
  swatchCol: {
    flex: 1,
    alignItems: 'center',
    gap: 5,
    maxWidth: 72,
  },
  circle: {
    width: 38,
    height: 38,
    justifyContent: 'center',
    alignItems: 'center',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.2,
    shadowRadius: 3,
    elevation: 3,
  },
  labelText: {
    fontSize: 10,
    textAlign: 'center',
  },
  editLink: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-end',
    gap: 4,
    marginTop: 8,
    paddingHorizontal: 4,
    paddingVertical: 2,
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.7)',
    justifyContent: 'center',
    padding: 20,
  },
  modalCard: {
    borderWidth: 1,
    padding: 18,
    maxHeight: '85%',
  },
  modalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 6,
  },
  editorRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  editorDot: {
    width: 24,
    height: 24,
    borderRadius: 12,
    borderWidth: 1,
  },
  editorInput: {
    flex: 1,
    borderWidth: 1,
    paddingHorizontal: 12,
    paddingVertical: 8,
    fontSize: 14,
  },
  modalActions: {
    flexDirection: 'row',
    gap: 8,
    marginTop: 14,
  },
});
