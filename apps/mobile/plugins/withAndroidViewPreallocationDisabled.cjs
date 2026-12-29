const { withMainApplication } = require("expo/config-plugins");

// React Native 0.88 can preallocate a view under a parent it has already flattened, which throws
// "Unable to find parentView" and leaves a blank screen (react/react-native#60018). Preallocation
// is only an optimization. Remove this plugin with the React Native 0.89 upgrade.
// load() already used the one allowed override(), so this replaces it with the same stable defaults.
const ANCHOR = "    loadReactNative(this)\n";
const OVERRIDE = `    com.facebook.react.internal.featureflags.ReactNativeFeatureFlags.dangerouslyForceOverride(
      object : com.facebook.react.internal.featureflags.ReactNativeNewArchitectureFeatureFlagsDefaults() {
        override fun disableViewPreallocationAndroid(): Boolean = true
      },
    )
`;

module.exports = function withAndroidViewPreallocationDisabled(config) {
  return withMainApplication(config, (nextConfig) => {
    const { contents } = nextConfig.modResults;
    if (contents.includes(OVERRIDE)) return nextConfig;
    if (!contents.includes(ANCHOR)) {
      throw new Error(
        "withAndroidViewPreallocationDisabled: could not find loadReactNative in MainApplication; update the plugin anchor.",
      );
    }
    nextConfig.modResults.contents = contents.replace(ANCHOR, ANCHOR + OVERRIDE);
    return nextConfig;
  });
};
