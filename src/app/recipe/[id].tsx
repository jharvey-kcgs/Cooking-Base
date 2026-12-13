import { useCallback, useState } from 'react';
import {
  ActionSheetIOS,
  Alert,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { Stack, router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';

import { AppButton } from '@/components/AppButton';
import { FindPhotoButton } from '@/components/FindPhotoButton';
import { RecipePhoto } from '@/components/RecipePhoto';
import { usePhotoPicker } from '@/components/usePhotoPicker';
import { getCategory } from '@/db/categories';
import { createRecipe, deleteRecipe, getRecipe, setFavorite, setRecipeImage } from '@/db/recipes';
import { recordRecipeViewed } from '@/db/recent';
import { getRecipeTags } from '@/db/tags';
import { getLastMade } from '@/db/mealPlan';
import { getUnits } from '@/db/settings';
import { formatMadeDate } from '@/services/dates';
import {
  MAX_SERVINGS,
  MIN_SERVINGS,
  displayIngredient,
  scaleIngredients,
  scaleRatio,
} from '@/services/scale';
import { photoDataUri } from '@/services/photos';
import { prepareShareable } from '@/services/recipeText';
import { printRecipe, shareRecipePdf, shareRecipeText } from '@/services/shareRecipe';
import { convertTemperatures, type UnitSystem } from '@/services/units';
import { useTheme } from '@/theme/ThemeProvider';
import type { Recipe } from '@/types/recipe';

export default function RecipeScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const recipeId = Number(id);
  const { colors } = useTheme();
  const db = useSQLiteContext();
  const [recipe, setRecipe] = useState<Recipe | null>(null);
  const [categoryName, setCategoryName] = useState('');
  const [loaded, setLoaded] = useState(false);
  const [tags, setTags] = useState<string[]>([]);
  const [lastMade, setLastMade] = useState<string | null>(null);
  const [units, setUnits] = useState<UnitSystem>('standard');
  const [servings, setServings] = useState(4);
  const [saving, setSaving] = useState(false);

  // Reload on focus so edits made on the edit screen show up when you come back.
  useFocusEffect(
    useCallback(() => {
      let active = true;
      (async () => {
        const found = await getRecipe(db, recipeId);
        const category = found ? await getCategory(db, found.categoryId) : null;
        const savedUnits = await getUnits(db);
        const savedTags = found ? await getRecipeTags(db, found.id) : [];
        const made = found ? await getLastMade(db, found.id) : null;
        if (found) await recordRecipeViewed(db, found.id);
        if (!active) return;
        setRecipe(found);
        setUnits(savedUnits);
        setTags(savedTags);
        setLastMade(made);
        // Reset the temporary scale whenever the saved recipe (re)loads.
        setServings(found?.servings ?? 4);
        setCategoryName(category?.name ?? '');
        setLoaded(true);
      })();
      return () => {
        active = false;
      };
    }, [db, recipeId]),
  );

  // Add / change / remove the photo; saved straight away (no need to press Edit).
  const { busy: photoBusy, openMenu: openPhotoMenu } = usePhotoPicker({
    sourceUrl: recipe?.sourceUrl ?? null,
    onChange: async (file) => {
      if (!recipe) return;
      await setRecipeImage(db, recipe.id, file);
      setRecipe({ ...recipe, imageFile: file });
    },
  });

  const confirmDelete = () => {
    if (!recipe) return;
    Alert.alert('Delete recipe?', `"${recipe.title}" will be permanently deleted.`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: async () => {
          await deleteRecipe(db, recipe.id);
          router.back();
        },
      },
    ]);
  };

  const toggleFavorite = () => {
    if (!recipe) return;
    const next = !recipe.isFavorite;
    setRecipe({ ...recipe, isFavorite: next });
    void setFavorite(db, recipe.id, next);
  };

  const saveScaledCopy = async () => {
    if (!recipe) return;
    setSaving(true);
    try {
      const baseTitle = recipe.title.replace(/\s*\(TEMP\)\s*$/, '');
      const newId = await createRecipe(
        db,
        {
          categoryId: recipe.categoryId,
          title: `${baseTitle} (TEMP)`,
          servings,
          ingredients: scaleIngredients(recipe.ingredients, ratio),
          instructions: recipe.instructions,
          notes: recipe.notes,
          sourceUrl: recipe.sourceUrl,
          imageFile: recipe.imageFile, // the copy shares the same photo file
        },
        { isTemp: true, parentId: recipe.parentId ?? recipe.id },
      );
      Alert.alert('Saved', `"${baseTitle} (TEMP)" for ${servings} servings was saved.`, [
        { text: 'OK' },
        { text: 'View copy', onPress: () => router.push({ pathname: '/recipe/[id]', params: { id: String(newId) } }) },
      ]);
    } catch (e) {
      Alert.alert('Could not save', e instanceof Error ? e.message : String(e));
    } finally {
      setSaving(false);
    }
  };

  // Shares what is on screen: the current (possibly scaled) servings and units.
  const openShareMenu = () => {
    if (!recipe) return;
    const shareable = prepareShareable(recipe, categoryName, servings, units);
    const run = async (action: () => Promise<unknown>) => {
      try {
        const result = await action();
        if (result === false) Alert.alert('Not available', 'Sharing files is not available on this device.');
      } catch (e) {
        Alert.alert('Could not share', e instanceof Error ? e.message : String(e));
      }
    };
    // The photo goes into the PDF and the printout (not the plain text).
    const withPhoto = async () => ({ ...shareable, photoDataUri: await photoDataUri(recipe.imageFile) });
    const actions = [
      { label: 'Share as text', run: () => run(() => shareRecipeText(shareable)) },
      { label: 'Share as PDF', run: () => run(async () => shareRecipePdf(await withPhoto())) },
      { label: 'Print', run: () => run(async () => printRecipe(await withPhoto())) },
    ];
    if (Platform.OS === 'ios') {
      ActionSheetIOS.showActionSheetWithOptions(
        { title: 'Share recipe', options: [...actions.map((a) => a.label), 'Cancel'], cancelButtonIndex: actions.length },
        (index) => actions[index]?.run(),
      );
    } else {
      Alert.alert('Share recipe', undefined, [
        ...actions.map((a) => ({ text: a.label, onPress: a.run })),
        { text: 'Cancel', style: 'cancel' as const },
      ]);
    }
  };

  if (!loaded) return <View style={{ flex: 1, backgroundColor: colors.background }} />;

  if (!recipe) {
    return (
      <View style={[styles.missing, { backgroundColor: colors.background }]}>
        <Text style={{ color: colors.textMuted, fontSize: 16 }}>This recipe no longer exists.</Text>
      </View>
    );
  }

  const ratio = scaleRatio(recipe.servings, servings);
  const scaled = servings !== recipe.servings;

  const heading = (text: string) => (
    <Text style={[styles.heading, { color: colors.textMuted }]}>{text}</Text>
  );

  return (
    <ScrollView style={{ backgroundColor: colors.background }} contentContainerStyle={styles.container}>
      <Stack.Screen
        options={{
          title: '',
          headerRight: () => (
            <View style={styles.headerButtons}>
              <Pressable
                onPress={toggleFavorite}
                hitSlop={10}
                accessibilityLabel={recipe.isFavorite ? 'Remove from favorites' : 'Add to favorites'}
              >
                <Text style={{ color: colors.primary, fontSize: 24 }}>{recipe.isFavorite ? '♥' : '♡'}</Text>
              </Pressable>
              <Pressable
                onPress={() => router.push({ pathname: '/recipe/edit', params: { id: String(recipe.id) } })}
                hitSlop={10}
              >
                <Text style={{ color: colors.primary, fontSize: 17, fontWeight: '600' }}>Edit</Text>
              </Pressable>
            </View>
          ),
        }}
      />

      <Pressable
        onPress={() => openPhotoMenu(!!recipe.imageFile)}
        disabled={photoBusy}
        accessibilityRole="button"
        accessibilityLabel={recipe.imageFile ? 'Change recipe photo' : 'Add recipe photo'}
        style={styles.photoWrap}
      >
        <RecipePhoto file={recipe.imageFile} style={styles.photo} iconSize={44} />
        <View style={[styles.photoBadge, { backgroundColor: colors.surface, borderColor: colors.border }]}>
          <Text style={{ color: colors.primary, fontSize: 13, fontWeight: '600' }}>
            {photoBusy ? 'Working…' : recipe.imageFile ? 'Change photo' : '+ Add photo'}
          </Text>
        </View>
      </Pressable>
      {!recipe.imageFile ? <FindPhotoButton title={recipe.title} /> : null}

      <Text style={[styles.title, { color: colors.text }]}>{recipe.title}</Text>
      <Text style={[styles.meta, { color: colors.textMuted }]}>
        {[categoryName, recipe.isTemp ? 'TEMP copy' : ''].filter(Boolean).join(' · ')}
      </Text>
      {lastMade ? (
        <Text style={[styles.meta, { color: colors.textMuted }]}>Last made {formatMadeDate(lastMade)}</Text>
      ) : null}

      {tags.length > 0 ? (
        <View style={styles.tagRow}>
          {tags.map((t) => (
            <View key={t} style={[styles.tag, { borderColor: colors.border, backgroundColor: colors.surface }]}>
              <Text style={{ color: colors.textMuted, fontSize: 13 }}>{t}</Text>
            </View>
          ))}
        </View>
      ) : null}

      <View style={[styles.stepper, { backgroundColor: colors.surface, borderColor: colors.border }]}>
        <Text style={[styles.stepperLabel, { color: colors.text }]}>Servings</Text>
        <Pressable
          onPress={() => setServings((n) => Math.max(MIN_SERVINGS, n - 1))}
          disabled={servings <= MIN_SERVINGS}
          hitSlop={8}
          accessibilityLabel="Fewer servings"
          style={[styles.stepButton, { borderColor: colors.border, opacity: servings <= MIN_SERVINGS ? 0.4 : 1 }]}
        >
          <Text style={[styles.stepButtonText, { color: colors.primary }]}>−</Text>
        </Pressable>
        <Text style={[styles.stepperValue, { color: colors.text }]}>{servings}</Text>
        <Pressable
          onPress={() => setServings((n) => Math.min(MAX_SERVINGS, n + 1))}
          disabled={servings >= MAX_SERVINGS}
          hitSlop={8}
          accessibilityLabel="More servings"
          style={[styles.stepButton, { borderColor: colors.border, opacity: servings >= MAX_SERVINGS ? 0.4 : 1 }]}
        >
          <Text style={[styles.stepButtonText, { color: colors.primary }]}>+</Text>
        </Pressable>
      </View>
      {scaled ? (
        <View style={styles.scaledRow}>
          <Text style={[styles.scaledNote, { color: colors.textMuted }]}>
            Scaled from {recipe.servings} servings. Not saved.
          </Text>
          <Text style={{ color: colors.primary, fontSize: 14, fontWeight: '600' }} onPress={() => setServings(recipe.servings)}>
            Reset
          </Text>
        </View>
      ) : null}

      <View style={styles.actionRow}>
        {recipe.instructions.length > 0 || recipe.ingredients.length > 0 ? (
          <AppButton
            label="Start cooking"
            onPress={() =>
              router.push({ pathname: '/recipe/cook/[id]', params: { id: String(recipe.id), servings: String(servings) } })
            }
            style={styles.actionMain}
          />
        ) : null}
        <AppButton variant="secondary" label="Share" onPress={openShareMenu} style={styles.actionShare} />
      </View>

      {heading('INGREDIENTS')}
      {recipe.ingredients.length === 0 ? (
        <Text style={[styles.body, { color: colors.textMuted }]}>No ingredients added.</Text>
      ) : (
        recipe.ingredients.map((ing, i) => (
          <Text key={i} style={[styles.body, { color: colors.text }]}>
            •  {displayIngredient(ing, ratio, units)}
          </Text>
        ))
      )}

      {heading('INSTRUCTIONS')}
      {recipe.instructions.length === 0 ? (
        <Text style={[styles.body, { color: colors.textMuted }]}>No instructions added.</Text>
      ) : (
        recipe.instructions.map((step, i) => (
          <View key={i} style={styles.step}>
            <Text style={[styles.stepNumber, { color: colors.primary }]}>{i + 1}</Text>
            <Text style={[styles.body, styles.stepText, { color: colors.text }]}>
              {convertTemperatures(step, units)}
            </Text>
          </View>
        ))
      )}

      {recipe.notes ? (
        <>
          {heading('NOTES')}
          <Text style={[styles.body, { color: colors.text }]}>{recipe.notes}</Text>
        </>
      ) : null}


      {scaled ? (
        <AppButton label={`Save scaled copy (${servings} servings)`} onPress={saveScaledCopy} loading={saving} style={styles.delete} />
      ) : null}

      <AppButton variant="danger" label="Delete recipe" onPress={confirmDelete} style={scaled ? styles.deleteGap : styles.delete} />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { padding: 20, paddingBottom: 60 },
  missing: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  photoWrap: { marginBottom: 6 },
  photo: { width: '100%', aspectRatio: 1.6, borderRadius: 14 },
  photoBadge: { position: 'absolute', right: 10, bottom: 10, paddingHorizontal: 12, paddingVertical: 6, borderRadius: 16, borderWidth: StyleSheet.hairlineWidth },
  title: { fontSize: 28, fontWeight: '700', marginTop: 8 },
  meta: { marginTop: 4, fontSize: 15 },
  heading: { fontSize: 12, fontWeight: '600', marginTop: 24, marginBottom: 8 },
  body: { fontSize: 16, lineHeight: 24, marginBottom: 4 },
  step: { flexDirection: 'row', gap: 12, marginBottom: 8 },
  stepNumber: { fontSize: 16, fontWeight: '700', width: 18, lineHeight: 24 },
  stepText: { flex: 1 },
  delete: { marginTop: 36 },
  headerButtons: { flexDirection: 'row', alignItems: 'center', gap: 18 },
  tagRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 10 },
  tag: { paddingHorizontal: 10, paddingVertical: 4, borderRadius: 14, borderWidth: StyleSheet.hairlineWidth },
  actionRow: { flexDirection: 'row', gap: 10, marginTop: 16 },
  actionMain: { flex: 1 },
  actionShare: { flex: 1 },
  deleteGap: { marginTop: 12 },
  stepper: { flexDirection: 'row', alignItems: 'center', borderWidth: StyleSheet.hairlineWidth, borderRadius: 12, paddingVertical: 10, paddingHorizontal: 14, marginTop: 16 },
  stepperLabel: { flex: 1, fontSize: 16, fontWeight: '600' },
  stepButton: { width: 40, height: 40, borderRadius: 20, borderWidth: StyleSheet.hairlineWidth, alignItems: 'center', justifyContent: 'center' },
  stepButtonText: { fontSize: 24, fontWeight: '600', lineHeight: 28 },
  stepperValue: { minWidth: 48, textAlign: 'center', fontSize: 20, fontWeight: '700' },
  scaledRow: { flexDirection: 'row', justifyContent: 'space-between', marginTop: 8, marginHorizontal: 4 },
  scaledNote: { fontSize: 14 },
});
