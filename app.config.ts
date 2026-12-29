import type { ExpoConfig } from "expo/config";

/** Local public-source development package. It does not impersonate or replace
 * the independently signed official release, and uses separate local storage. */
const config: ExpoConfig = {
  name: "Citrus (Dev)",
  slug: "citrus-dev",
  version: "1.1.1",
  orientation: "portrait",
  icon: "./assets/images/icon.png",
  scheme: "citrus-dev",
  userInterfaceStyle: "light",
  android: {
    package: "com.example.citrusdev",
    adaptiveIcon: {
      backgroundColor: "#FFF4D6",
      foregroundImage: "./assets/images/android-icon-foreground.png",
      backgroundImage: "./assets/images/android-icon-background.png",
      monochromeImage: "./assets/images/android-icon-monochrome.png",
    },
    allowBackup: false,
  },
  plugins: [
    "expo-asset",
    "expo-router",
    ["expo-splash-screen", {
      image: "./assets/images/splash-icon.png",
      imageWidth: 200,
      resizeMode: "contain",
      backgroundColor: "#FFF4D6",
    }],
    ["expo-build-properties", {
      android: { minSdkVersion: 24, buildArchs: ["armeabi-v7a", "arm64-v8a"] },
    }],
  ],
  experiments: { typedRoutes: true },
};

export default config;
