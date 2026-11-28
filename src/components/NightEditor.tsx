import { useEffect, useMemo, useState } from 'react';
import {
  FlatList,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { router } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { SafeAreaView } from 'react-native-safe-area-context';

import { AppButton } from '@/components/AppButton';
import { ThemedInput } from '@/components/ThemedInput';
import {
  clearNight,
  forgetEasyMeal,
  getLastMadeMap,
  listEasyMeals,
  listPlanCandidates,
  setLocked,
  setNight,
  setSide,
  setStatus,
  type NightChoice,
} from '@/db/mealPlan';
import { formatDay, formatMadeDate } from '@/services/dates';
import { isRecipeDeleted, nightTitle } from '@/services/planText';
import { useTheme } from '@/theme/ThemeProvider';
import type { NightStatus, PlanNight } from '@/types/plan';

type Props = {
  date: string | null; // null = closed
  night: PlanNight | undefined;
  categoryId: number | null; // planning category (null = all)
  onClose: () => void;
  onChanged: () => void;
};

type View_ = 'menu' | 'pick' | 'side';

export function NightEditor({ date, night, categoryId, onClose, onChanged }: Props) {
  const { colors } = useTheme();
  const db = useSQLiteContext();
  const [view, setView] = useState<View_>('menu');
  const [search, setSearch] = useState('');
  const [allCategories, setAllCategories] = useState(false);
  const [recipes, setRecipes] = useState<{ id: number; title: string; lastMade: string | null }[]>([]);
  const [easy, setEasy] = useState<string[]>([]);
  const [easyText, setEasyText] = useState('');
  const [side, setSideText] = useState('');

  // Reset whenever a different night is opened.
  useEffect(() => {
    if (date === null) return;
    setView(night ? 'menu' : 'pick');
    setSearch('');
    setAllCategories(false);
    setEasyText('');
    setSideText(night?.side ?? '');
  }, [date]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (date === null || view !== 'pick') return;
    let active = true;
    (async () => {
      const [cands, made, easyList] = await Promise.all([
        listPlanCandidates(db, { categoryId: allCategories ? null : categoryId }),
        getLastMadeMap(db),
        listEasyMeals(db),
      ]);
      if (!active) return;
      setRecipes(
        cands
          .map((c) => ({ id: c.id, title: c.title.replace(/\s*\(TEMP\)\s*$/, ''), lastMade: made.get(c.id) ?? null }))
          .sort((a, b) => a.title.localeCompare(b.title)),
      );
      setEasy(easyList);
    })();
    return () => {
      active = false;
    };
  }, [db, date, view, allCategories, categoryId]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return q ? recipes.filter((r) => r.title.toLowerCase().includes(q)) : recipes;
  }, [recipes, search]);

  if (date === null) return null;

  const done = () => {
    onChanged();
    onClose();
  };
  const choose = async (choice: NightChoice) => {
    await setNight(db, date, choice);
    done();
  };
  const mark = async (status: NightStatus) => {
    await setStatus(db, date, status);
    done();
  };

  const row = (label: string, onPress: () => void, opts?: { danger?: boolean; hint?: string }) => (
    <Pressable
      key={label}
      onPress={onPress}
      style={({ pressed }) => [styles.row, { borderColor: colors.border, opacity: pressed ? 0.7 : 1 }]}
    >
      <Text style={[styles.rowText, { color: opts?.danger ? colors.danger : colors.text }]}>{label}</Text>
      {opts?.hint ? <Text style={[styles.hint, { color: colors.textMuted }]}>{opts.hint}</Text> : null}
    </Pressable>
  );

  const hasRecipe = night?.kind === 'recipe' && night.recipeId !== null;

  const menu = night ? (
    <View style={styles.body}>
      {night.kind === 'recipe' && isRecipeDeleted(night) ? (
        <Text style={[styles.note, { color: colors.textMuted }]}>This recipe was deleted. Pick another meal for this night.</Text>
      ) : null}
      {hasRecipe ? row('Open recipe', () => { onClose(); router.push(`/recipe/${night.recipeId}`); }) : null}
      {hasRecipe ? row('Start cooking', () => { onClose(); router.push(`/recipe/cook/${night.recipeId}`); }) : null}
      {night.status !== 'made' ? row('✓ Mark as made', () => mark('made')) : null}
      {night.status !== 'skipped' ? row("✗ Didn't make it", () => mark('skipped'), { hint: 'Stays eligible for suggestions' }) : null}
      {night.status !== 'planned' ? row('Back to planned', () => mark('planned')) : null}
      {row('Change meal', () => setView('pick'))}
      {row(night.side ? 'Edit side dish' : 'Add side dish', () => setView('side'))}
      {row(night.locked ? 'Unlock night' : 'Lock night', async () => { await setLocked(db, date, !night.locked); done(); }, {
        hint: night.locked ? undefined : 'Suggestions will leave it alone',
      })}
      {row('Clear night', async () => { await clearNight(db, date); done(); }, { danger: true })}
    </View>
  ) : null;

  const pick = (
    <FlatList
      data={filtered}
      keyExtractor={(r) => String(r.id)}
      keyboardShouldPersistTaps="handled"
      contentContainerStyle={styles.body}
      ListHeaderComponent={
        <View>
          <View style={styles.quickRow}>
            <AppButton variant="secondary" label="Leftovers" onPress={() => choose({ kind: 'leftovers' })} style={styles.quick} />
            <AppButton variant="secondary" label="Eating out" onPress={() => choose({ kind: 'out' })} style={styles.quick} />
          </View>
          <Text style={[styles.section, { color: colors.textMuted }]}>EASY DINNER</Text>
          <View style={styles.easyInput}>
            <ThemedInput
              value={easyText}
              onChangeText={setEasyText}
              placeholder="e.g. Frozen pizza"
              style={{ flex: 1 }}
              returnKeyType="done"
              onSubmitEditing={() => easyText.trim() && choose({ kind: 'easy', label: easyText })}
            />
            <AppButton label="Use" onPress={() => choose({ kind: 'easy', label: easyText })} disabled={!easyText.trim()} style={styles.useBtn} />
          </View>
          {easy.length > 0 ? (
            <View style={styles.chips}>
              {easy.map((m) => (
                <Pressable
                  key={m}
                  onPress={() => choose({ kind: 'easy', label: m })}
                  onLongPress={async () => { await forgetEasyMeal(db, m); setEasy((list) => list.filter((x) => x !== m)); }}
                  style={[styles.chip, { borderColor: colors.border, backgroundColor: colors.surface }]}
                >
                  <Text style={{ color: colors.text }}>{m}</Text>
                </Pressable>
              ))}
              <Text style={[styles.chipHint, { color: colors.textMuted }]}>Press and hold to forget one.</Text>
            </View>
          ) : null}
          <Text style={[styles.section, { color: colors.textMuted }]}>RECIPES</Text>
          <ThemedInput value={search} onChangeText={setSearch} placeholder="Search recipes" autoCorrect={false} />
          <Pressable onPress={() => setAllCategories((v) => !v)} style={styles.toggle}>
            <Text style={{ color: colors.primary, fontWeight: '600' }}>
              {allCategories ? 'Showing all categories — show planning category only' : 'Show all categories'}
            </Text>
          </Pressable>
        </View>
      }
      ListEmptyComponent={<Text style={[styles.note, { color: colors.textMuted }]}>No recipes found.</Text>}
      renderItem={({ item }) => (
        <Pressable
          onPress={() => choose({ kind: 'recipe', recipeId: item.id, title: item.title })}
          style={({ pressed }) => [styles.recipe, { backgroundColor: colors.surface, borderColor: colors.border, opacity: pressed ? 0.8 : 1 }]}
        >
          <Text style={[styles.recipeTitle, { color: colors.text }]} numberOfLines={2}>{item.title}</Text>
          <Text style={[styles.hint, { color: colors.textMuted }]}>
            {item.lastMade ? `Last made ${formatMadeDate(item.lastMade)}` : 'Not made yet'}
          </Text>
        </Pressable>
      )}
    />
  );

  const sideView = (
    <View style={styles.body}>
      <Text style={[styles.note, { color: colors.textMuted }]}>A side is optional and just for you — the app never suggests sides.</Text>
      <ThemedInput value={side} onChangeText={setSideText} placeholder="e.g. Green beans" autoFocus returnKeyType="done" />
      <View style={styles.sideButtons}>
        <AppButton label="Save" onPress={async () => { await setSide(db, date, side); done(); }} style={{ flex: 1 }} />
        {night?.side ? <AppButton variant="secondary" label="Remove" onPress={async () => { await setSide(db, date, ''); done(); }} style={{ flex: 1 }} /> : null}
      </View>
    </View>
  );

  return (
    <Modal visible animationType="slide" onRequestClose={onClose}>
      <SafeAreaView style={[styles.screen, { backgroundColor: colors.background }]}>
        <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
          <View style={[styles.header, { borderColor: colors.border }]}>
            <View style={{ flex: 1 }}>
              <Text style={[styles.headerDate, { color: colors.textMuted }]}>{formatDay(date)}</Text>
              <Text style={[styles.headerTitle, { color: colors.text }]} numberOfLines={2}>
                {night && view === 'menu' ? nightTitle(night) : view === 'side' ? 'Side dish' : 'Choose dinner'}
              </Text>
            </View>
            <Pressable
              onPress={view !== 'menu' && night ? () => setView('menu') : onClose}
              hitSlop={12}
              accessibilityRole="button"
            >
              <Text style={{ color: colors.primary, fontSize: 16, fontWeight: '600' }}>
                {view !== 'menu' && night ? 'Back' : 'Close'}
              </Text>
            </Pressable>
          </View>
          {view === 'menu' ? menu : view === 'pick' ? pick : sideView}
        </KeyboardAvoidingView>
      </SafeAreaView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  header: { flexDirection: 'row', alignItems: 'center', padding: 16, borderBottomWidth: StyleSheet.hairlineWidth },
  headerDate: { fontSize: 13, fontWeight: '600' },
  headerTitle: { fontSize: 22, fontWeight: '700', marginTop: 2 },
  body: { padding: 16, paddingBottom: 40 },
  row: { paddingVertical: 14, borderBottomWidth: StyleSheet.hairlineWidth },
  rowText: { fontSize: 17 },
  hint: { fontSize: 13, marginTop: 2 },
  note: { fontSize: 14, marginBottom: 12 },
  section: { fontSize: 12, fontWeight: '600', marginTop: 20, marginBottom: 8 },
  quickRow: { flexDirection: 'row', gap: 10 },
  quick: { flex: 1 },
  easyInput: { flexDirection: 'row', gap: 8, alignItems: 'center' },
  useBtn: { minHeight: 44 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 10, alignItems: 'center' },
  chip: { borderWidth: StyleSheet.hairlineWidth, borderRadius: 16, paddingVertical: 6, paddingHorizontal: 12 },
  chipHint: { fontSize: 12 },
  toggle: { paddingVertical: 10 },
  recipe: { borderWidth: StyleSheet.hairlineWidth, borderRadius: 12, padding: 14, marginBottom: 8 },
  recipeTitle: { fontSize: 16, fontWeight: '600' },
  sideButtons: { flexDirection: 'row', gap: 10, marginTop: 14 },
});
