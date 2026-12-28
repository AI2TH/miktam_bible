import React from 'react';
import { View, StyleSheet, ScrollView } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { router } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../src/theme';
import { Header } from '../src/components/shared/Header';
import { Text } from '../src/components/ui/Text';
import { Button } from '../src/components/ui/Button';

export default function ChatDisabledScreen() {
  const { colors, spacing, borderRadius } = useTheme();

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: colors.background }]}>
      <Header title="Study Assistant" showBack={true} />
      <ScrollView
        contentContainerStyle={[styles.content, { padding: spacing.lg, gap: spacing.md }]}
        showsVerticalScrollIndicator={false}
      >
        <View style={[styles.iconWrap, { backgroundColor: colors.primaryMuted, borderRadius: borderRadius.full }]}>
          <Ionicons name="pause-circle-outline" size={48} color={colors.primary} />
        </View>

        <Text variant="h2" align="center" style={{ fontWeight: '700' }}>
          AI Assistant Temporarily Disabled
        </Text>

        <Text variant="body" color="textSecondary" align="center" style={{ lineHeight: 22 }}>
          The offline AI model has been disabled for now to ensure you never receive inaccurate answers about Scripture.
        </Text>

        <Text variant="bodySmall" color="textTertiary" align="center" style={{ lineHeight: 20 }}>
          Use Bible Search and Strong&apos;s Concordance to explore verified verses, cross-references, and original Hebrew &amp; Greek definitions directly from the text.
        </Text>

        <View style={styles.actions}>
          <Button
            label="Search Scripture"
            onPress={() => {
              if (router.canDismiss()) router.dismissAll();
              router.navigate('/(tabs)/search');
            }}
            variant="primary"
            icon={<Ionicons name="search-outline" size={18} color="white" />}
          />
          <Button
            label="Open Concordance"
            onPress={() => {
              if (router.canDismiss()) router.dismissAll();
              router.push('/concordance/search');
            }}
            variant="outline"
            icon={<Ionicons name="library-outline" size={18} color={colors.primary} />}
          />
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  content: {
    flexGrow: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  iconWrap: {
    width: 88,
    height: 88,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 8,
  },
  actions: {
    width: '100%',
    maxWidth: 320,
    gap: 10,
    marginTop: 12,
  },
});
