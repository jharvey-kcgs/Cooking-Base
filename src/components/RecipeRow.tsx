import { Pressable, StyleSheet, Text, View } from 'react-native';
import { router } from 'expo-router';

import { RecipePhoto } from '@/components/RecipePhoto';
import type { RecipeListItem } from '@/db/recipes';
import { useTheme } from '@/theme/ThemeProvider';

// One tappable recipe card: photo, title, "Category · Serves N", and a heart when favorited.
// Inside a single category the category name is left out ("Serves N" only).
export function RecipeRow({ item }: { item: Omit<RecipeListItem, 'categoryName'> & { categoryName?: string } }) {
  const { colors } = useTheme();
  const meta = [item.categoryName, `Serves ${item.servings}`].filter(Boolean).join(' · ');

  return (
    <Pressable
      onPress={() => router.push(`/recipe/${item.id}`)}
      style={({ pressed }) => [
        styles.row,
        { backgroundColor: colors.surface, borderColor: colors.border, opacity: pressed ? 0.8 : 1 },
      ]}
    >
      <RecipePhoto file={item.imageFile} style={styles.photo} />
      <View style={styles.text}>
        <Text style={[styles.title, { color: colors.text }]} numberOfLines={2}>
          {item.title}
        </Text>
        <Text style={[styles.meta, { color: colors.textMuted }]} numberOfLines={1}>
          {meta}
        </Text>
      </View>
      {item.isFavorite ? <Text style={[styles.heart, { color: colors.primary }]}>♥</Text> : null}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: 12,
    padding: 10,
    gap: 12,
  },
  photo: { width: 64, height: 64, borderRadius: 10 },
  text: { flex: 1 },
  title: { fontSize: 17, fontWeight: '600' },
  meta: { marginTop: 4, fontSize: 14 },
  heart: { fontSize: 20, marginLeft: 2 },
});
