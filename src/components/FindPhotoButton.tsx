import { Alert, Linking, Pressable, StyleSheet, Text } from 'react-native';

import { photoSearchUrl } from '@/services/photoSearch';
import { useTheme } from '@/theme/ThemeProvider';

// Shown only on recipes that have no photo. Opens an image search for the recipe in the
// browser: long-press a picture, Save to Photos, then come back and choose it.
export function FindPhotoButton({ title }: { title: string }) {
  const { colors } = useTheme();

  const open = async () => {
    try {
      await Linking.openURL(photoSearchUrl(title));
    } catch {
      Alert.alert('Could not open the browser', 'Try again, or search for the photo yourself.');
    }
  };

  return (
    <Pressable
      onPress={open}
      accessibilityRole="link"
      style={({ pressed }) => [
        styles.button,
        { borderColor: colors.border, backgroundColor: colors.surface, opacity: pressed ? 0.7 : 1 },
      ]}
    >
      <Text style={{ color: colors.primary, fontSize: 15, fontWeight: '600' }}>Find a photo online</Text>
      <Text style={{ color: colors.textMuted, fontSize: 13, marginTop: 2 }}>
        Opens an image search. Save a picture, then tap the photo area to choose it.
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  button: { borderWidth: StyleSheet.hairlineWidth, borderRadius: 12, paddingVertical: 10, paddingHorizontal: 14, marginTop: 8 },
});
