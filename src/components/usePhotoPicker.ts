import { useCallback, useState } from 'react';
import { ActionSheetIOS, Alert, Platform } from 'react-native';

import {
  CameraDeniedError,
  choosePhotoFromLibrary,
  fetchPhotoFromPage,
  takePhotoWithCamera,
} from '@/services/photos';

// The "add / change photo" menu shared by the recipe screen and the edit form.
// onChange gets the new photo file name, or null when the photo is removed.
export function usePhotoPicker({
  sourceUrl,
  onChange,
}: {
  sourceUrl: string | null;
  onChange: (file: string | null) => void | Promise<void>;
}) {
  const [busy, setBusy] = useState(false);

  const run = useCallback(
    async (work: () => Promise<string | null>, notFound?: string) => {
      setBusy(true);
      try {
        const file = await work();
        if (file) await onChange(file);
        else if (notFound) Alert.alert('No photo found', notFound);
      } catch (e) {
        Alert.alert(
          e instanceof CameraDeniedError ? 'Camera is off' : 'Could not add the photo',
          e instanceof Error ? e.message : 'Please try again.',
        );
      } finally {
        setBusy(false);
      }
    },
    [onChange],
  );

  const openMenu = useCallback(
    (hasPhoto: boolean) => {
      const link = sourceUrl?.trim() ? sourceUrl.trim() : null;
      const actions: { label: string; destructive?: boolean; go: () => void }[] = [
        { label: 'Choose from photos', go: () => void run(choosePhotoFromLibrary) },
        { label: 'Take a photo', go: () => void run(takePhotoWithCamera) },
      ];
      if (link) {
        actions.push({
          label: 'Get photo from recipe link',
          go: () =>
            void run(
              () => fetchPhotoFromPage(link),
              "That page doesn't have a photo the app can use. Try choosing one from your photos.",
            ),
        });
      }
      if (hasPhoto) actions.push({ label: 'Remove photo', destructive: true, go: () => void onChange(null) });

      if (Platform.OS === 'ios') {
        ActionSheetIOS.showActionSheetWithOptions(
          {
            title: 'Recipe photo',
            options: [...actions.map((a) => a.label), 'Cancel'],
            cancelButtonIndex: actions.length,
            destructiveButtonIndex: actions.findIndex((a) => a.destructive) >= 0 ? actions.findIndex((a) => a.destructive) : undefined,
          },
          (index) => actions[index]?.go(),
        );
      } else {
        Alert.alert('Recipe photo', undefined, [
          ...actions.map((a) => ({ text: a.label, onPress: a.go })),
          { text: 'Cancel', style: 'cancel' as const },
        ]);
      }
    },
    [onChange, run, sourceUrl],
  );

  return { busy, openMenu };
}
