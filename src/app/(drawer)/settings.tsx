import { useEffect, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { router } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';

import { listCategories, type Category } from '@/db/categories';
import { getOutPerWeek, getPlanCategoryId, setOutPerWeek, setPlanCategoryId } from '@/db/mealPlan';
import { getUnits, setUnits } from '@/db/settings';
import type { UnitSystem } from '@/services/units';

import { useTheme } from '@/theme/ThemeProvider';
import type { ThemeMode } from '@/theme/colors';

const MODES: { value: ThemeMode; label: string }[] = [
  { value: 'light', label: 'Light' },
  { value: 'dark', label: 'Dark' },
];

const UNIT_OPTIONS: { value: UnitSystem; label: string }[] = [
  { value: 'standard', label: 'Standard (cups, oz, °F)' },
  { value: 'metric', label: 'Metric (ml, g, °C)' },
];

export default function SettingsScreen() {
  const { colors, mode, setMode } = useTheme();
  const db = useSQLiteContext();
  const [units, setUnitsState] = useState<UnitSystem>('standard');
  const [cats, setCats] = useState<Category[]>([]);
  const [planCat, setPlanCat] = useState<number | null>(null);
  const [outCount, setOutCount] = useState(1);

  useEffect(() => {
    let active = true;
    getUnits(db).then((u) => active && setUnitsState(u));
    Promise.all([listCategories(db), getPlanCategoryId(db), getOutPerWeek(db)]).then(([c, p, o]) => {
      if (!active) return;
      setCats(c);
      setPlanCat(p);
      setOutCount(o);
    });
    return () => {
      active = false;
    };
  }, [db]);

  const chooseUnits = (next: UnitSystem) => {
    setUnitsState(next);
    void setUnits(db, next);
  };

  const choosePlanCat = (id: number | null) => {
    setPlanCat(id);
    void setPlanCategoryId(db, id);
  };
  const chooseOut = (n: number) => {
    setOutCount(n);
    void setOutPerWeek(db, n);
  };

  return (
    <ScrollView style={{ backgroundColor: colors.background }} contentContainerStyle={styles.container}>
      <Text style={[styles.sectionTitle, { color: colors.textMuted }]}>THEME</Text>
      <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }]}>
        {MODES.map(({ value, label }) => {
          const selected = mode === value;
          return (
            <Pressable
              key={value}
              onPress={() => setMode(value)}
              style={[styles.row, selected && { backgroundColor: colors.primary }]}
            >
              <Text
                style={[
                  styles.rowLabel,
                  { color: selected ? colors.onPrimary : colors.text },
                ]}
              >
                {label}
              </Text>
            </Pressable>
          );
        })}
      </View>
      <Text style={[styles.sectionTitle, styles.gap, { color: colors.textMuted }]}>CATEGORIES</Text>
      <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }]}>
        <Pressable onPress={() => router.navigate('/categories')} style={styles.linkRow}>
          <Text style={[styles.rowLabel, { color: colors.text }]}>Manage categories</Text>
          <Text style={{ color: colors.textMuted, fontSize: 22 }}>›</Text>
        </Pressable>
      </View>
      <Text style={[styles.hint, { color: colors.textMuted }]}>
        Add, rename, delete, and reorder the categories in the menu.
      </Text>

      <Text style={[styles.sectionTitle, styles.gap, { color: colors.textMuted }]}>UNITS</Text>
      <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }]}>
        {UNIT_OPTIONS.map(({ value, label }) => {
          const selected = units === value;
          return (
            <Pressable
              key={value}
              onPress={() => chooseUnits(value)}
              style={[styles.row, selected && { backgroundColor: colors.primary }]}
            >
              <Text style={[styles.rowLabel, { color: selected ? colors.onPrimary : colors.text }]}>
                {label}
              </Text>
            </Pressable>
          );
        })}
      </View>
      <Text style={[styles.hint, { color: colors.textMuted }]}>
        Recipes are shown in these units. Your saved recipes are never changed, and measures like
        eggs, cloves, or pinches are left as written.
      </Text>

      <Text style={[styles.sectionTitle, styles.gap, { color: colors.textMuted }]}>MEAL PLAN</Text>
      <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }]}>
        {[...cats.map((c) => ({ id: c.id as number | null, label: c.name })), { id: null, label: 'All categories' }].map(
          ({ id, label }) => {
            const selected = planCat === id;
            return (
              <Pressable
                key={label}
                onPress={() => choosePlanCat(id)}
                style={[styles.row, selected && { backgroundColor: colors.primary }]}
              >
                <Text style={[styles.rowLabel, { color: selected ? colors.onPrimary : colors.text }]}>{label}</Text>
              </Pressable>
            );
          },
        )}
      </View>
      <Text style={[styles.hint, { color: colors.textMuted }]}>
        Dinner suggestions come from this category.
      </Text>
      <View style={[styles.card, styles.cardGap, { backgroundColor: colors.surface, borderColor: colors.border }]}>
        {[0, 1, 2, 3].map((n) => {
          const selected = outCount === n;
          return (
            <Pressable
              key={n}
              onPress={() => chooseOut(n)}
              style={[styles.row, selected && { backgroundColor: colors.primary }]}
            >
              <Text style={[styles.rowLabel, { color: selected ? colors.onPrimary : colors.text }]}>
                {n === 0 ? 'No eating-out nights' : n === 1 ? '1 eating-out night per week' : `${n} eating-out nights per week`}
              </Text>
            </Pressable>
          );
        })}
      </View>
      <Text style={[styles.hint, { color: colors.textMuted }]}>
        Suggestions leave this many nights each week for eating out.
      </Text>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { padding: 16, paddingBottom: 40 },
  cardGap: { marginTop: 16 },
  gap: { marginTop: 28 },
  sectionTitle: { fontSize: 12, fontWeight: '600', marginBottom: 8, marginLeft: 4 },
  card: { borderWidth: StyleSheet.hairlineWidth, borderRadius: 12, overflow: 'hidden' },
  linkRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingVertical: 14, paddingHorizontal: 16 },
  row: { paddingVertical: 14, paddingHorizontal: 16 },
  rowLabel: { fontSize: 16 },
  hint: { marginTop: 16, marginLeft: 4, fontSize: 14 },
});
