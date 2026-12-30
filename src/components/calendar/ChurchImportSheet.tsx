import React, { useEffect, useState } from 'react';
import { View, StyleSheet, TextInput, TouchableOpacity, Alert, Share } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../../theme';
import { Text } from '../ui/Text';
import { Button } from '../ui/Button';
import { Card } from '../ui/Card';
import { BOOK_NAMES } from '../../utils/constants';
import { CHAPTERS_PER_BOOK } from '../../stores/readerStore';
import {
  buildGoogleSheetCsvUrl,
  buildGoogleSheetHtmlViewUrl,
  buildSubscriptionId,
  DEFAULT_CHURCH_SHEET_URL,
  extractGoogleSheetInfo,
  parseChurchCalendarInput,
  parseGoogleSheetTabs,
  SAMPLE_CHURCH_CALENDAR_CSV,
  type ChurchCalendarSubscription,
  type GoogleSheetTab,
  type ValidatedChurchCalendar,
} from '../../services/churchCalendarImport';
import { importChurchCalendar, type ChurchImportSummary } from '../../services/calendarPlannerService';
import {
  getChurchCalendarSubscriptions,
  removeChurchCalendarSubscription,
  saveChurchCalendarSubscription,
  syncSubscribedChurchCalendars,
} from '../../services/churchCalendarSyncService';

interface ChurchImportSheetProps {
  defaultYear: string;
  onImported: (summary: ChurchImportSummary, churchName: string) => void;
  onSynced?: () => void;
}

function formatLastSynced(iso?: string): string {
  if (!iso) return 'Not synced yet';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return 'Recently';
  return d.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

const FETCH_TIMEOUT_MS = 10000;

async function fetchWithTimeout(targetUrl: string, timeoutMs = FETCH_TIMEOUT_MS): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(targetUrl, { signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

function formatImportSummary(summary: ChurchImportSummary): string {
  const parts: string[] = [];
  if (summary.eventsAdded > 0) parts.push(`+${summary.eventsAdded} events`);
  if (summary.todosAdded > 0) parts.push(`+${summary.todosAdded} tasks`);
  if (summary.promisesSaved > 0) parts.push(`${summary.promisesSaved} promises`);
  return parts.length > 0 ? parts.join(', ') : 'Up to date';
}

export function ChurchImportSheet({ defaultYear, onImported, onSynced }: ChurchImportSheetProps) {
  const { colors, spacing, borderRadius } = useTheme();
  const [url, setUrl] = useState(DEFAULT_CHURCH_SHEET_URL);
  const [tabName, setTabName] = useState('');
  const [tabs, setTabs] = useState<GoogleSheetTab[]>([]);
  const [selectedTab, setSelectedTab] = useState<string | null>(null);
  const [activeCsvUrl, setActiveCsvUrl] = useState<string | null>(null);
  const [activeGid, setActiveGid] = useState<string | undefined>(undefined);
  const [rawText, setRawText] = useState('');
  const [fetching, setFetching] = useState(false);
  const [importing, setImporting] = useState(false);
  const [syncingAll, setSyncingAll] = useState(false);
  const [subscriptions, setSubscriptions] = useState<ChurchCalendarSubscription[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [warnings, setWarnings] = useState<string[]>([]);
  const [preview, setPreview] = useState<ValidatedChurchCalendar | null>(null);

  useEffect(() => {
    let active = true;
    getChurchCalendarSubscriptions().then((list) => {
      if (active) setSubscriptions(list);
    });
    return () => {
      active = false;
    };
  }, []);

  const validateAndPreview = (raw: string, churchHint?: string) => {
    const res = parseChurchCalendarInput(raw, BOOK_NAMES, CHAPTERS_PER_BOOK, defaultYear, churchHint);
    if (!res.ok) {
      setPreview(null);
      setWarnings([]);
      setError(res.error);
      return;
    }
    setError(null);
    setWarnings(res.warnings);
    setPreview(res.pack);
  };

  const fetchCsvAndPreview = async (csvUrl: string, churchHint?: string, gid?: string) => {
    const response = await fetchWithTimeout(csvUrl);
    if (!response.ok) {
      setError(
        `Could not download sheet (HTTP ${response.status}). Make sure sharing is set to "Anyone with the link can view".`
      );
      return;
    }
    const raw = await response.text();
    if (/^\s*<!doctype html/i.test(raw) || /^\s*<html/i.test(raw)) {
      setError(
        'Google returned a login page instead of spreadsheet rows. Set the sheet sharing to "Anyone with the link can view".'
      );
      return;
    }
    setActiveCsvUrl(csvUrl);
    setActiveGid(gid);
    setRawText(raw);
    if (!raw.trim()) {
      const label = churchHint ? `"${churchHint}"` : 'This sheet';
      setPreview(null);
      setWarnings([]);
      setError(
        `${label} is currently empty. Tap "Share Template" below, paste it into Row 1 of your Google Sheet, add your church dates, and tap Load again.`
      );
      return;
    }
    validateAndPreview(raw, churchHint);
  };

  const handleSelectTab = async (tab: GoogleSheetTab) => {
    setSelectedTab(tab.name);
    setTabName(tab.name);
    const csvUrl = buildGoogleSheetCsvUrl(url, { gid: tab.gid });
    if (!csvUrl) return;
    setFetching(true);
    setError(null);
    try {
      await fetchCsvAndPreview(csvUrl, tab.name, tab.gid);
    } catch {
      setError('Could not load that church tab. Check your internet connection and try again.');
    } finally {
      setFetching(false);
    }
  };

  const handleLoadUrl = async () => {
    const trimmed = url.trim();
    if (!/^https:\/\/\S+/i.test(trimmed)) {
      setError('Enter a valid https:// Google Sheet or CSV link.');
      return;
    }
    setFetching(true);
    setError(null);
    setPreview(null);
    setWarnings([]);
    setActiveCsvUrl(null);
    setActiveGid(undefined);

    try {
      const sheetInfo = extractGoogleSheetInfo(trimmed);
      if (sheetInfo) {
        // If user explicitly typed a tab name, fetch that exact church tab directly
        if (tabName.trim()) {
          const explicitCsv = buildGoogleSheetCsvUrl(trimmed, { tabName: tabName.trim() });
          if (explicitCsv) {
            setSelectedTab(tabName.trim());
            await fetchCsvAndPreview(explicitCsv, tabName.trim());
            return;
          }
        }

        // Otherwise discover all church tabs in the spreadsheet
        const htmlViewUrl = buildGoogleSheetHtmlViewUrl(trimmed);
        if (htmlViewUrl) {
          const htmlRes = await fetchWithTimeout(htmlViewUrl);
          if (htmlRes.ok) {
            const html = await htmlRes.text();
            const discovered = parseGoogleSheetTabs(html);
            if (discovered.length > 0) {
              setTabs(discovered);
              // Auto-load the gid in the URL or the only tab available
              const matched = sheetInfo.gid
                ? discovered.find((t) => t.gid === sheetInfo.gid)
                : discovered.length === 1
                  ? discovered[0]
                  : null;
              if (matched) {
                setSelectedTab(matched.name);
                const csvUrl = buildGoogleSheetCsvUrl(trimmed, { gid: matched.gid });
                if (csvUrl) {
                  await fetchCsvAndPreview(csvUrl, matched.name, matched.gid);
                }
              }
              return;
            }
          }
        }

        // Fallback: fetch CSV directly using gid (or first tab)
        const fallbackCsv = buildGoogleSheetCsvUrl(trimmed);
        if (fallbackCsv) {
          await fetchCsvAndPreview(fallbackCsv, undefined, sheetInfo.gid);
        }
        return;
      }

      // Direct CSV or JSON URL
      await fetchCsvAndPreview(trimmed);
    } catch {
      setError('Could not fetch that link. Check your internet connection or paste rows below.');
    } finally {
      setFetching(false);
    }
  };

  const handleLoadSample = () => {
    setActiveCsvUrl(null);
    setActiveGid(undefined);
    setRawText(SAMPLE_CHURCH_CALENDAR_CSV);
    validateAndPreview(SAMPLE_CHURCH_CALENDAR_CSV, selectedTab || tabName.trim() || 'Sample Church');
  };

  const handleShareTemplate = async () => {
    try {
      await Share.share({
        title: 'Miktam Church Calendar Template (CSV / Excel)',
        message: SAMPLE_CHURCH_CALENDAR_CSV,
      });
    } catch {
      // User cancelled share
    }
  };

  const handleSyncAll = async () => {
    setSyncingAll(true);
    try {
      const res = await syncSubscribedChurchCalendars({ force: true });
      const updated = await getChurchCalendarSubscriptions();
      setSubscriptions(updated);
      onSynced?.();
      Alert.alert(
        'Sync Complete',
        res.synced > 0
          ? `Checked ${res.synced} synced tab(s):\n• ${res.eventsAdded} new event(s) added\n• ${res.todosAdded} new task(s) added\n• ${res.promisesSaved} promise verse(s) refreshed${res.failed > 0 ? `\n(${res.failed} could not be reached)` : ''}`
          : 'Could not reach your synced sheets right now. Please check your internet connection.'
      );
    } finally {
      setSyncingAll(false);
    }
  };

  const handleRemoveSubscription = async (sub: ChurchCalendarSubscription) => {
    const updated = await removeChurchCalendarSubscription(sub.id);
    setSubscriptions(updated);
  };

  const handleImport = async () => {
    if (!preview) return;
    setImporting(true);
    try {
      const summary = await importChurchCalendar(preview);
      // Remember URL-backed imports so new rows sync automatically when online
      if (activeCsvUrl) {
        const cleanTab = selectedTab || tabName.trim() || undefined;
        const nextList = await saveChurchCalendarSubscription({
          id: buildSubscriptionId(url.trim(), cleanTab, activeGid),
          sourceUrl: url.trim(),
          csvUrl: activeCsvUrl,
          tabName: cleanTab,
          gid: activeGid,
          churchName: preview.churchName,
          lastSyncedAt: new Date().toISOString(),
          lastAddedSummary: formatImportSummary(summary),
        });
        setSubscriptions(nextList);
      }
      onImported(summary, preview.churchName);
    } catch (e) {
      console.error('[ChurchImportSheet] Import failed:', e);
      Alert.alert('Import Failed', 'Could not save the church calendar to your device.');
    } finally {
      setImporting(false);
    }
  };

  const isGoogleSheet = Boolean(extractGoogleSheetInfo(url));

  return (
    <View style={{ gap: spacing.md, paddingVertical: spacing.sm }}>
      <Text variant="bodySmall" color="textSecondary" style={{ lineHeight: 19 }}>
        Import Google Sheets tabs, CSV/Excel rows, or JSON. Multi-day conventions (e.g. &quot;Jan 7-10, 2027&quot; or EndDate) mark every day on the calendar, and recurring rules (e.g. &quot;Every Sunday&quot; / repeat: &quot;sunday&quot;) expand automatically.
      </Text>

      {/* Auto-Synced Subscriptions */}
      {subscriptions.length > 0 && (
        <Card bordered style={{ padding: spacing.md, gap: 8, backgroundColor: colors.surface }}>
          <View style={styles.labelRow}>
            <View style={styles.syncHeaderRow}>
              <Ionicons name="sync-outline" size={16} color={colors.primary} />
              <Text variant="bodySmall" style={{ fontWeight: '700' }}>
                Auto-Synced Tabs ({subscriptions.length})
              </Text>
            </View>
            <TouchableOpacity onPress={handleSyncAll} disabled={syncingAll}>
              <Text variant="caption" color="primary" style={{ fontWeight: '700' }}>
                {syncingAll ? 'Syncing...' : 'Sync All Now'}
              </Text>
            </TouchableOpacity>
          </View>
          {subscriptions.map((sub) => (
            <View key={sub.id} style={[styles.subRow, { borderTopColor: colors.border }]}>
              <View style={{ flex: 1 }}>
                <Text variant="bodySmall" style={{ fontWeight: '600' }} numberOfLines={1}>
                  {sub.tabName || sub.churchName}
                </Text>
                <Text variant="caption" color="textTertiary" numberOfLines={1}>
                  {formatLastSynced(sub.lastSyncedAt)}
                  {sub.lastAddedSummary ? ` • ${sub.lastAddedSummary}` : ''}
                </Text>
              </View>
              <TouchableOpacity
                onPress={() => handleRemoveSubscription(sub)}
                hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                accessibilityLabel={`Stop auto-syncing ${sub.tabName || sub.churchName}`}
              >
                <Ionicons name="trash-outline" size={16} color={colors.textTertiary} />
              </TouchableOpacity>
            </View>
          ))}
        </Card>
      )}

      {/* Google Sheet / CSV Loader */}
      <View style={{ gap: 8 }}>
        <Text variant="bodySmall" style={{ fontWeight: '700' }}>
          1. Load from Google Sheet or CSV Link
        </Text>
        <View style={styles.urlRow}>
          <TextInput
            value={url}
            onChangeText={(txt) => {
              setUrl(txt);
              setTabs([]);
              setSelectedTab(null);
              setActiveCsvUrl(null);
              setActiveGid(undefined);
            }}
            autoCapitalize="none"
            autoCorrect={false}
            placeholder="https://docs.google.com/spreadsheets/d/..."
            placeholderTextColor={colors.textTertiary}
            style={[
              styles.urlInput,
              {
                backgroundColor: colors.surface,
                borderColor: colors.border,
                color: colors.textPrimary,
                borderRadius: borderRadius.md,
              },
            ]}
          />
          <Button
            label={isGoogleSheet && tabs.length === 0 ? 'Find' : 'Load'}
            onPress={handleLoadUrl}
            loading={fetching}
            variant="secondary"
            style={styles.loadBtn}
          />
        </View>

        {isGoogleSheet && (
          <TextInput
            value={tabName}
            onChangeText={setTabName}
            autoCapitalize="words"
            autoCorrect={false}
            placeholder="Optional tab name (e.g. TPM Conventions 2027)"
            placeholderTextColor={colors.textTertiary}
            style={[
              styles.tabInput,
              {
                backgroundColor: colors.surface,
                borderColor: colors.border,
                color: colors.textPrimary,
                borderRadius: borderRadius.md,
              },
            ]}
          />
        )}

        {tabs.length > 0 && (
          <View style={{ gap: 6 }}>
            <Text variant="caption" color="textSecondary" style={{ fontWeight: '600' }}>
              Choose a tab to import (you can import multiple tabs):
            </Text>
            <View style={styles.tabsWrap}>
              {tabs.map((tab) => {
                const active = selectedTab === tab.name;
                return (
                  <TouchableOpacity
                    key={tab.gid}
                    onPress={() => handleSelectTab(tab)}
                    style={[
                      styles.tabChip,
                      {
                        backgroundColor: active ? colors.primary : colors.surfaceElevated,
                        borderColor: active ? colors.primary : colors.border,
                        borderRadius: borderRadius.md,
                      },
                    ]}
                  >
                    <Text
                      variant="caption"
                      style={{ fontWeight: '700' }}
                      color={active ? 'inverse' : 'textPrimary'}
                    >
                      {tab.name}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>
          </View>
        )}
      </View>

      {/* Paste from Excel / Sheets / CSV / JSON */}
      <View style={{ gap: 6 }}>
        <View style={styles.labelRow}>
          <Text variant="bodySmall" style={{ fontWeight: '700' }}>
            2. Or Paste from Excel / Sheets
          </Text>
          <View style={styles.helperLinks}>
            <TouchableOpacity onPress={handleLoadSample}>
              <Text variant="caption" color="primary" style={{ fontWeight: '700' }}>
                Load Sample
              </Text>
            </TouchableOpacity>
            <TouchableOpacity onPress={handleShareTemplate}>
              <Text variant="caption" color="secondary" style={{ fontWeight: '700' }}>
                Share Template
              </Text>
            </TouchableOpacity>
          </View>
        </View>
        <TextInput
          value={rawText}
          onChangeText={(txt) => {
            setRawText(txt);
            setActiveCsvUrl(null);
            setActiveGid(undefined);
            if (preview) setPreview(null);
            if (error) setError(null);
          }}
          multiline
          textAlignVertical="top"
          autoCapitalize="none"
          autoCorrect={false}
          placeholder={'Type,Date,Title,Book,Chapter,Verse,Version,Time,Location,Notes,Reminder\nyearly,2026,Yearly Promise,Jeremiah,29,11,kjv,,,,'}
          placeholderTextColor={colors.textTertiary}
          style={[
            styles.dataInput,
            {
              backgroundColor: colors.surface,
              borderColor: error ? '#D9534F' : colors.border,
              color: colors.textPrimary,
              borderRadius: borderRadius.md,
            },
          ]}
        />
        <Button
          label="Validate & Preview"
          onPress={() => validateAndPreview(rawText, selectedTab || tabName.trim() || undefined)}
          variant="outline"
          disabled={!rawText.trim()}
        />
      </View>

      {error && (
        <View style={[styles.alertBox, { backgroundColor: '#D9534F18', borderColor: '#D9534F', borderRadius: borderRadius.md }]}>
          <Ionicons name="alert-circle-outline" size={18} color="#D9534F" />
          <Text variant="caption" style={{ color: '#D9534F', flex: 1 }}>
            {error}
          </Text>
        </View>
      )}

      {preview && (
        <Card bordered style={{ padding: spacing.md, borderColor: colors.primary, borderWidth: 1, gap: 6 }}>
          <Text variant="h3" color="primary" style={{ fontWeight: '700' }}>
            {preview.churchName}{preview.year ? ` (${preview.year})` : ''}
          </Text>
          <Text variant="bodySmall" color="textSecondary">
            • {preview.promises.length} promise {preview.promises.length === 1 ? 'verse' : 'verses'} (yearly / monthly)
          </Text>
          <Text variant="bodySmall" color="textSecondary">
            • {preview.events.length} church {preview.events.length === 1 ? 'meeting / session' : 'meetings / sessions'}
          </Text>
          <Text variant="bodySmall" color="textSecondary">
            • {preview.todos.length} calendar {preview.todos.length === 1 ? 'task' : 'tasks'}
          </Text>
          {activeCsvUrl && (
            <Text variant="caption" color="primary" style={{ marginTop: 2 }}>
              Auto-sync will stay enabled for this tab when online.
            </Text>
          )}
          {warnings.length > 0 && (
            <Text variant="caption" color="textTertiary" style={{ marginTop: 4 }}>
              Note: {warnings.length} invalid {warnings.length === 1 ? 'row was' : 'rows were'} skipped ({warnings[0]}).
            </Text>
          )}
          <Button
            label="Import Into Calendar"
            onPress={handleImport}
            loading={importing}
            variant="primary"
            style={{ marginTop: spacing.xs }}
            icon={<Ionicons name="cloud-download-outline" size={18} color="white" />}
          />
        </Card>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  syncHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  subRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingTop: 8,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  urlRow: {
    flexDirection: 'row',
    gap: 8,
    alignItems: 'center',
  },
  urlInput: {
    flex: 1,
    borderWidth: 1,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 13,
  },
  tabInput: {
    borderWidth: 1,
    paddingHorizontal: 12,
    paddingVertical: 8,
    fontSize: 13,
  },
  loadBtn: {
    minWidth: 72,
  },
  tabsWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  tabChip: {
    borderWidth: 1,
    paddingHorizontal: 12,
    paddingVertical: 7,
  },
  labelRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 8,
  },
  helperLinks: {
    flexDirection: 'row',
    gap: 12,
  },
  dataInput: {
    borderWidth: 1,
    minHeight: 132,
    maxHeight: 200,
    padding: 12,
    fontSize: 12,
    fontFamily: 'monospace',
  },
  alertBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    padding: 10,
    borderWidth: 1,
  },
});
