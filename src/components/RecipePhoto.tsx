import { useEffect, useMemo, useState } from 'react';
import { Image, StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';

import { photoUri } from '@/services/photos';
import { useTheme } from '@/theme/ThemeProvider';

// A recipe's photo, or a neutral plate when it has none (or the file is missing).
export function RecipePhoto({
  file,
  style,
  iconSize = 28,
}: {
  file: string | null | undefined;
  style?: StyleProp<ViewStyle>;
  iconSize?: number;
}) {
  const { colors } = useTheme();
  const uri = useMemo(() => photoUri(file), [file]);
  const [failed, setFailed] = useState(false);

  useEffect(() => setFailed(false), [file]);

  return (
    <View style={[styles.box, { backgroundColor: colors.border }, style]}>
      {uri && !failed ? (
        <Image source={{ uri }} style={styles.image} resizeMode="cover" onError={() => setFailed(true)} />
      ) : (
        <Text style={{ fontSize: iconSize }} accessibilityElementsHidden>
          🍽
        </Text>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  box: { overflow: 'hidden', alignItems: 'center', justifyContent: 'center' },
  image: { width: '100%', height: '100%' },
});
