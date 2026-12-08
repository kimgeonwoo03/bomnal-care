import { Stack } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { AppProvider } from "../presentation/AppProvider";
import * as SplashScreen from "expo-splash-screen";

// Keep the native logo visible until the local animated screen has rendered.
void SplashScreen.preventAutoHideAsync().catch(() => {});

export default function RootLayout() {
  return (
    <>
      <StatusBar style="dark" />
      <AppProvider>
        <Stack screenOptions={{ headerShown: false }}>
          <Stack.Screen name="(tabs)" />
        </Stack>
      </AppProvider>
    </>
  );
}
