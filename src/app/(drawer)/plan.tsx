import { useCallback, useState } from 'react';
import { ActionSheetIOS, Alert, FlatList, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { useFocusEffect } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';

import { AppButton } from '@/components/AppButton';
import { NightEditor } from '@/components/NightEditor';
import {
  PLAN_DAYS,
  applySuggestions,
  getOutPerWeek,
  getPlanCategoryId,
  getPlanRange,
  getPlanStart,
  setPlanStart,
} from '@/db/mealPlan';
import { addDays, formatDay, formatRange, nextSunday, todayISO, windowDates } from '@/services/dates';
import { isRecipeDeleted, nightTitle } from '@/services/planText';
import { RecipePhoto } from '@/components/RecipePhoto';
import { printPlan, sharePlanPdf, sharePlanText } from '@/services/shareRecipe';
import { useTheme } from '@/theme/ThemeProvider';
import type { PlanNight } from '@/types/plan';

type MenuAction = { label: string; run: () => void };

function showMenu(title: string, actions: MenuAction[]) {
  if (Platform.OS === 'ios') {
    ActionSheetIOS.showActionSheetWithOptions(
      { title, options: [...actions.map((a) => a.label), 'Cancel'], cancelButtonIndex: actions.length },
      (index) => actions[index]?.run(),
    );
  } else {
    Alert.alert(title, undefined, [
      ...actions.map((a) => ({ text: a.label, onPress: a.run })),
      { text: 'Cancel', style: 'cancel' as const },
    ]);
  }
}

export default function PlanScreen() {
  const { colors } = useTheme();
  const db = useSQLiteContext();
  const [start, setStart] = useState<string | null>(null);
  const [nights, setNights] = useState<Map<string, PlanNight>>(new Map());
  const [categoryId, setCategoryId] = useState<number | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const today = todayISO();

  const load = useCallback(
    async (forStart?: string) => {
      const s = forStart ?? (await getPlanStart(db, todayISO()));
      const [map, cat] = await Promise.all([getPlanRange(db, s), getPlanCategoryId(db)]);
      setStart(s);
      setNights(map);
      setCategoryId(cat);
    },
    [db],
  );

  // Reload on focus so settings changes and recipe edits show up.
  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );

  const moveWindow = async (nextStart: string) => {
    await setPlanStart(db, nextStart);
    await load(nextStart);
  };

  const guard = async (fn: () => Promise<unknown>) => {
    try {
      const result = await fn();
      if (result === false) Alert.alert('Not available', 'Sharing files is not available on this device.');
    } catch (e) {
      Alert.alert('Could not share', e instanceof Error ? e.message : String(e));
    }
  };

  const suggest = async (mode: 'fill' | 'redo') => {
    if (!start) return;
    const wrote = await applySuggestions(db, {
      start,
      today: todayISO(),
      mode,
      filters: { categoryId },
      outPerWeek: await getOutPerWeek(db),
    });
    await load(start);
    if (wrote === 0) Alert.alert('Nothing to fill', 'Every remaining night is already planned, locked, or in the past.');
  };

  const openSuggestMenu = () => {
    showMenu('Suggest dinners', [
      { label: 'Fill empty nights', run: () => void suggest('fill') },
      {
        label: 'Redo all unlocked nights',
        run: () =>
          Alert.alert('Redo unlocked nights?', 'Planned nights that are not locked or marked will be replaced with new suggestions.', [
            { text: 'Cancel', style: 'cancel' },
            { text: 'Redo', style: 'destructive', onPress: () => void suggest('redo') },
          ]),
      },
    ]);
  };

  const openShareMenu = () => {
    if (!start) return;
    showMenu('Share meal plan', [
      { label: 'Share as text', run: () => void guard(() => sharePlanText(start, nights)) },
      { label: 'Share as PDF', run: () => void guard(() => sharePlanPdf(start, nights)) },
      { label: 'Print', run: () => void guard(() => printPlan(start, nights)) },
    ]);
  };

  const openStartMenu = () => {
    const now = todayISO();
    const thisSunday = addDays(nextSunday(now), now === nextSunday(now) ? 0 : -7);
    showMenu('Start the two weeks on…', [
      { label: `Today (${formatDay(now)})`, run: () => void moveWindow(now) },
      { label: `This past Sunday (${formatDay(thisSunday)})`, run: () => void moveWindow(thisSunday) },
      { label: `Next Sunday (${formatDay(nextSunday(addDays(now, 1)))})`, run: () => void moveWindow(nextSunday(addDays(now, 1))) },
    ]);
  };

  if (!start) return <View style={{ flex: 1, backgroundColor: colors.background }} />;

  const dates = windowDates(start, PLAN_DAYS);
  const planned = dates.filter((d) => nights.has(d)).length;

  const renderNight = (date: string, index: number) => {
    const n = nights.get(date);
    const past = date < today;
    const isToday = date === today;
    const deleted = n ? isRecipeDeleted(n) : false;
    return (
      <View key={date}>
        {index % 7 === 0 ? (
          <Text style={[styles.week, { color: colors.textMuted }]}>WEEK {index / 7 + 1}</Text>
        ) : null}
        <Pressable
          onPress={() => setEditing(date)}
          style={({ pressed }) => [
            styles.night,
            {
              backgroundColor: colors.surface,
              borderColor: isToday ? colors.primary : colors.border,
              borderWidth: isToday ? 2 : StyleSheet.hairlineWidth,
              opacity: pressed ? 0.8 : past && n?.status !== 'made' ? 0.65 : 1,
            },
          ]}
        >
          {n && n.kind === 'recipe' ? (
            <RecipePhoto file={n.recipeImage} style={styles.thumb} iconSize={22} />
          ) : null}
          <View style={styles.nightText}>
            <Text style={[styles.day, { color: colors.textMuted }]}>{formatDay(date)}</Text>
            {n ? (
              <>
                <Text
                  style={[
                    styles.meal,
                    { color: deleted ? colors.textMuted : colors.text },
                    n.status === 'skipped' && styles.struck,
                  ]}
                  numberOfLines={2}
                >
                  {n.status === 'made' ? '✓ ' : ''}
                  {nightTitle(n)}
                  {n.locked ? '  🔒' : ''}
                </Text>
                {n.side ? <Text style={[styles.sub, { color: colors.textMuted }]}>with {n.side}</Text> : null}
                {deleted ? <Text style={[styles.sub, { color: colors.danger }]}>Recipe deleted — tap to pick another</Text> : null}
                {n.status === 'skipped' ? <Text style={[styles.sub, { color: colors.textMuted }]}>Didn't make it</Text> : null}
              </>
            ) : (
              <Text style={[styles.empty, { color: colors.textMuted }]}>Tap to plan</Text>
            )}
          </View>
        </Pressable>
      </View>
    );
  };

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      <FlatList
        data={dates}
        keyExtractor={(d) => d}
        renderItem={({ item, index }) => renderNight(item, index)}
        contentContainerStyle={styles.list}
        ListHeaderComponent={
          <View>
            <View style={styles.nav}>
              <Pressable onPress={() => void moveWindow(addDays(start, -PLAN_DAYS))} hitSlop={12} accessibilityLabel="Previous two weeks">
                <Text style={[styles.arrow, { color: colors.primary }]}>◀</Text>
              </Pressable>
              <Pressable onPress={openStartMenu} style={styles.rangeBox}>
                <Text style={[styles.range, { color: colors.text }]}>{formatRange(start, addDays(start, PLAN_DAYS - 1))}</Text>
                <Text style={[styles.rangeHint, { color: colors.textMuted }]}>
                  {planned} of {PLAN_DAYS} nights planned · tap to change start
                </Text>
              </Pressable>
              <Pressable onPress={() => void moveWindow(addDays(start, PLAN_DAYS))} hitSlop={12} accessibilityLabel="Next two weeks">
                <Text style={[styles.arrow, { color: colors.primary }]}>▶</Text>
              </Pressable>
            </View>
            <View style={styles.buttons}>
              <AppButton label="Suggest dinners" onPress={openSuggestMenu} style={{ flex: 1 }} />
              <AppButton variant="secondary" label="Share" onPress={openShareMenu} style={{ flex: 1 }} />
            </View>
          </View>
        }
      />
      <NightEditor
        date={editing}
        night={editing ? nights.get(editing) : undefined}
        categoryId={categoryId}
        onClose={() => setEditing(null)}
        onChanged={() => void load(start)}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  list: { padding: 16, paddingBottom: 40 },
  nav: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12 },
  arrow: { fontSize: 22, paddingHorizontal: 8 },
  rangeBox: { flex: 1, alignItems: 'center' },
  range: { fontSize: 20, fontWeight: '700' },
  rangeHint: { fontSize: 12, marginTop: 2 },
  buttons: { flexDirection: 'row', gap: 10, marginBottom: 4 },
  week: { fontSize: 12, fontWeight: '600', marginTop: 18, marginBottom: 8, marginLeft: 4 },
  night: { borderRadius: 12, padding: 14, marginBottom: 8, flexDirection: 'row', alignItems: 'center', gap: 12 },
  nightText: { flex: 1 },
  thumb: { width: 52, height: 52, borderRadius: 10 },
  day: { fontSize: 13, fontWeight: '600' },
  meal: { fontSize: 17, fontWeight: '600', marginTop: 2 },
  struck: { textDecorationLine: 'line-through' },
  sub: { fontSize: 14, marginTop: 2 },
  empty: { fontSize: 15, marginTop: 2 },
});
