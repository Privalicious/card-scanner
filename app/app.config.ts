import type { ExpoConfig, ConfigContext } from "expo/config";

// CI sets APP_BUILD to the workflow run number so every APK can install over the last one.
export default ({ config }: ConfigContext): ExpoConfig => {
  const build = Number(process.env.APP_BUILD ?? 1);
  return {
    ...(config as ExpoConfig),
    version: `0.1.${build}`,
    android: { ...config.android, versionCode: build },
  };
};
