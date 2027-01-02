const fs = require("node:fs");
const path = require("node:path");
const { AndroidConfig, withAndroidManifest, withDangerousMod } = require("expo/config-plugins");

// Lets the share sheet offer the shortcut ShareTarget.kt publishes, by the same category.
const shareTargets = (packageName) => `<?xml version="1.0" encoding="utf-8"?>
<shortcuts xmlns:android="http://schemas.android.com/apk/res/android">
  <share-target android:targetClass="${packageName}.MainActivity">
    <data android:mimeType="*/*" />
    <category android:name="com.t3tools.t3code.SHARE_TARGET" />
  </share-target>
</shortcuts>
`;

function withShareTargetManifest(config) {
  return withAndroidManifest(config, (nextConfig) => {
    // MainActivity is also the launcher activity, the only one Android reads shortcuts from.
    AndroidConfig.Manifest.addMetaDataItemToMainApplication(
      AndroidConfig.Manifest.getMainActivityOrThrow(nextConfig.modResults),
      "android.app.shortcuts",
      "@xml/share_targets",
      "resource",
    );
    return nextConfig;
  });
}

module.exports = function withAndroidShareTarget(config) {
  return withDangerousMod(withShareTargetManifest(config), [
    "android",
    async (nextConfig) => {
      const xmlDir = path.join(nextConfig.modRequest.platformProjectRoot, "app/src/main/res/xml");
      fs.mkdirSync(xmlDir, { recursive: true });
      fs.writeFileSync(
        path.join(xmlDir, "share_targets.xml"),
        shareTargets(nextConfig.android.package),
      );
      return nextConfig;
    },
  ]);
};
