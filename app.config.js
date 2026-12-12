// Dynamic Expo config. The user-facing version comes from version.json,
// which scripts/bump-version.js increments on every UAT/Store build.
// APP_VARIANT is set per build profile in eas.json:
//   uat   -> "Cooking Base (UAT)"  (all regular TestFlight builds)
//   store -> "My Cooking Base"     (only the real public App Store release)
const { version } = require('./version.json');

const IS_STORE = process.env.APP_VARIANT === 'store';

const BUNDLE_ID = IS_STORE
  ? 'com.JHarvey.CookingBaseStore'
  : 'com.JHarvey.CookingBase';

module.exports = ({ config }) => ({
  ...config,
  name: IS_STORE ? 'My Cooking Base' : 'Cooking Base (UAT)',
  slug: 'cooking-base',
  scheme: 'cookingbase',
  version,
  orientation: 'portrait',
  icon: './assets/icon.png',
  userInterfaceStyle: 'automatic',
  ios: {
    supportsTablet: false,
    bundleIdentifier: BUNDLE_ID,
    // Answers Apple's export-compliance question once: the app only uses
    // standard/exempt encryption (HTTPS). Set by hand because eas-cli can't
    // write to a dynamic config.
    infoPlist: {
      ITSAppUsesNonExemptEncryption: false,
      // Lets each screen set its own status bar style, so the clock and
      // battery follow the app's Light/Dark choice (react-native-screens).
      UIViewControllerBasedStatusBarAppearance: true,
    },
  },
  android: {
    package: BUNDLE_ID,
    adaptiveIcon: {
      backgroundColor: '#EEE3CD',
      foregroundImage: './assets/android-icon-foreground.png',
      backgroundImage: './assets/android-icon-background.png',
      monochromeImage: './assets/android-icon-monochrome.png',
    },
    predictiveBackGestureEnabled: false,
  },
  web: {
    favicon: './assets/favicon.png',
  },
  plugins: [
    'expo-router',
    "expo-sharing",
    "expo-status-bar",
    [
      'expo-share-intent',
      {
        // Shows up in the Share sheet for web pages and plain text.
        // The Store name must NOT match the app's own Xcode target name
        // ("MyCookingBase"), or EAS gives the app the extension's provisioning
        // profile and the build fails. That is why it is not just "My Cooking Base".
        iosShareExtensionName: IS_STORE ? 'Save to My Cooking Base' : 'Cooking Base',
        iosActivationRules: {
          NSExtensionActivationSupportsWebURLWithMaxCount: 1,
          NSExtensionActivationSupportsWebPageWithMaxCount: 1,
          NSExtensionActivationSupportsText: true,
        },
        androidIntentFilters: ['text/*'],
      },
    ],
    [
      'expo-image-picker',
      {
        // Shown by iOS the first time the person adds a recipe photo.
        photosPermission: 'Cooking Base reads the photo you choose so it can be shown with your recipe. Photos stay on this phone.',
        cameraPermission: 'Cooking Base uses the camera only when you tap "Take a photo" for a recipe. Photos stay on this phone.',
        microphonePermission: false,
      },
    ],
    [
      'expo-splash-screen',
      {
        image: './assets/splash-icon.png',
        imageWidth: 240,
        resizeMode: 'contain',
        // Matches the app's own light/dark backgrounds so the hand-off is seamless.
        backgroundColor: '#FFF8F0',
        dark: {
          image: './assets/splash-icon-dark.png',
          backgroundColor: '#1A1512',
        },
      },
    ],
  ],
  extra: {
    ...config.extra,
    variant: IS_STORE ? 'store' : 'uat',
    // Written by hand because eas-cli can't edit a dynamic app.config.js.
    eas: { projectId: 'ff92c210-b9af-4cef-9ccd-4e6ecd2f4d8c' },
  },
});