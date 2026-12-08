import { useEffect, useState } from "react";
import {
  AccessibilityInfo,
  Animated,
  Easing,
  Image,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import Constants from "expo-constants";
import * as SplashScreen from "expo-splash-screen";
import type { InitializationPhase } from "../../infrastructure/database/openDatabase";
import { colors as c } from "../theme";

const stages = {
  opening: { label: "기기에 저장된 기록을 열고 있어요", step: 1 },
  migrating: { label: "예약과 고객 기록을 준비하고 있어요", step: 2 },
  ready: { label: "준비가 끝났어요. 오늘도 반가워요", step: 3 },
} satisfies Record<InitializationPhase, { label: string; step: number }>;

export function StartupScreen({
  phase,
  ready,
  error,
  onRetry,
  onFinished,
}: {
  phase: InitializationPhase;
  ready: boolean;
  error: string;
  onRetry: () => void;
  onFinished: () => void;
}) {
  const [imageLoaded, setImageLoaded] = useState(false);
  const [laidOut, setLaidOut] = useState(false);
  const [reduceMotion, setReduceMotion] = useState<boolean | null>(null);
  const [introDone, setIntroDone] = useState(false);
  const [intro] = useState(() => new Animated.Value(0));
  const [breath] = useState(() => new Animated.Value(0));
  const [rotation] = useState(() => new Animated.Value(0));
  const [opacity] = useState(() => new Animated.Value(1));
  const [progress] = useState(() => new Animated.Value(0));
  const visible = laidOut && imageLoaded;
  const stage = stages[phase];

  useEffect(() => {
    let active = true;
    let changed = false;
    const subscription = AccessibilityInfo.addEventListener(
      "reduceMotionChanged",
      (value) => {
        changed = true;
        setReduceMotion(value);
      },
    );
    void AccessibilityInfo.isReduceMotionEnabled().then(
      (value) => {
        if (active && !changed) setReduceMotion(value);
      },
      () => {
        if (active && !changed) setReduceMotion(false);
      },
    );
    return () => {
      active = false;
      subscription.remove();
    };
  }, []);

  useEffect(() => {
    if (visible) SplashScreen.hide();
  }, [visible]);

  useEffect(() => {
    if (!visible || reduceMotion === null) return;
    const animation = Animated.timing(intro, {
      toValue: 1,
      duration: reduceMotion ? 0 : 650,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: true,
      isInteraction: false,
    });
    animation.start();
    // A short entrance, then leave as soon as the actual database is ready.
    const timer = setTimeout(() => setIntroDone(true), reduceMotion ? 0 : 1100);
    return () => {
      clearTimeout(timer);
      animation.stop();
    };
  }, [visible, reduceMotion, intro]);

  useEffect(() => {
    if (!visible || reduceMotion !== false || error) return;
    const pulse = Animated.loop(
      Animated.sequence([
        Animated.timing(breath, {
          toValue: 1,
          duration: 1800,
          easing: Easing.inOut(Easing.sin),
          useNativeDriver: true,
          isInteraction: false,
        }),
        Animated.timing(breath, {
          toValue: 0,
          duration: 1800,
          easing: Easing.inOut(Easing.sin),
          useNativeDriver: true,
          isInteraction: false,
        }),
      ]),
    );
    const spin = Animated.loop(
      Animated.timing(rotation, {
        toValue: 1,
        duration: 2400,
        easing: Easing.linear,
        useNativeDriver: true,
        isInteraction: false,
      }),
    );
    pulse.start();
    spin.start();
    return () => {
      pulse.stop();
      spin.stop();
      breath.setValue(0);
      rotation.setValue(0);
    };
  }, [visible, reduceMotion, error, breath, rotation]);

  useEffect(() => {
    const animation = Animated.timing(progress, {
      toValue: stage.step / 3,
      duration: reduceMotion ? 0 : 420,
      useNativeDriver: false,
      isInteraction: false,
    });
    animation.start();
    return () => animation.stop();
  }, [stage.step, reduceMotion, progress]);

  useEffect(() => {
    if (!ready || !introDone || error) return;
    const animation = Animated.timing(opacity, {
      toValue: 0,
      duration: reduceMotion ? 0 : 220,
      useNativeDriver: true,
    });
    animation.start(({ finished }) => {
      if (finished) onFinished();
    });
    return () => animation.stop();
  }, [ready, introDone, error, reduceMotion, opacity, onFinished]);

  return (
    <Animated.View
      style={[s.screen, { opacity }]}
      onLayout={() => setLaidOut(true)}
    >
      <View pointerEvents="none" style={StyleSheet.absoluteFill}>
        <Animated.View
          style={[
            s.glow,
            s.glowTop,
            {
              opacity: breath.interpolate({
                inputRange: [0, 1],
                outputRange: [0.5, 0.9],
              }),
              transform: [
                {
                  scale: breath.interpolate({
                    inputRange: [0, 1],
                    outputRange: [1, 1.14],
                  }),
                },
              ],
            },
          ]}
        />
        <View style={[s.glow, s.glowBottom]} />
      </View>
      <SafeAreaView style={s.safe}>
        <ScrollView contentContainerStyle={s.content} bounces={false}>
          <View style={s.topPill}>
            <Animated.View
              style={[
                s.dot,
                {
                  opacity: breath.interpolate({
                    inputRange: [0, 1],
                    outputRange: [0.5, 1],
                  }),
                },
              ]}
            />
            <Text style={s.pillText}>Bespoke Salon Workspace</Text>
          </View>

          <View style={s.center}>
            <Animated.View
              style={[
                s.brand,
                {
                  opacity: intro,
                  transform: [
                    {
                      translateY: intro.interpolate({
                        inputRange: [0, 1],
                        outputRange: [16, 0],
                      }),
                    },
                  ],
                },
              ]}
            >
              <Animated.View
                style={[
                  s.logoCard,
                  {
                    transform: [
                      {
                        translateY: breath.interpolate({
                          inputRange: [0, 1],
                          outputRange: [0, -5],
                        }),
                      },
                    ],
                  },
                ]}
              >
                <Image
                  source={require("../../../assets/brand/logo.png")}
                  style={s.logo}
                  resizeMode="contain"
                  accessibilityLabel="봄날 케어 앤 뷰티 로고"
                  onLoadEnd={() => setImageLoaded(true)}
                />
              </Animated.View>
              <Text style={s.eyebrow}>BOMNAL CARE & BEAUTY ATELIER</Text>
              <Text style={s.title}>봄날 케어 앤 뷰티</Text>
              <View style={s.divider} />
              <Text style={s.subtitle}>
                원장님의 온전한 손길과{`\n`}맞춤 케어가 머무는 공간
              </Text>
            </Animated.View>

            <View style={s.loading}>
              {error ? (
                <View style={s.errorCard} accessibilityLiveRegion="polite">
                  <Text style={s.errorTitle}>기록을 준비하지 못했어요</Text>
                  <Text style={s.errorText}>
                    다시 시도해 주세요. 문제가 계속되면 아래 내용을 확인해
                    주세요.
                  </Text>
                  <Text selectable style={s.errorDetail}>
                    {error}
                  </Text>
                  <Pressable
                    accessibilityRole="button"
                    onPress={onRetry}
                    style={({ pressed }) => [
                      s.retry,
                      { opacity: pressed ? 0.75 : 1 },
                    ]}
                  >
                    <Text style={s.retryText}>다시 시도</Text>
                  </Pressable>
                </View>
              ) : (
                <>
                  <View
                    style={s.track}
                    accessibilityRole="progressbar"
                    accessibilityLabel="앱 준비"
                    accessibilityValue={{
                      min: 0,
                      max: 3,
                      now: stage.step,
                      text: stage.label,
                    }}
                  >
                    <Animated.View
                      style={[
                        s.fill,
                        {
                          width: progress.interpolate({
                            inputRange: [0, 1],
                            outputRange: ["0%", "100%"],
                          }),
                        },
                      ]}
                    />
                  </View>
                  <View style={s.statusRow} accessibilityLiveRegion="polite">
                    <Animated.Text
                      importantForAccessibility="no"
                      style={[
                        s.spinner,
                        {
                          transform: [
                            {
                              rotate: rotation.interpolate({
                                inputRange: [0, 1],
                                outputRange: ["0deg", "360deg"],
                              }),
                            },
                          ],
                        },
                      ]}
                    >
                      ✳
                    </Animated.Text>
                    <Text style={s.status}>{stage.label}</Text>
                    <Text style={s.step}>{stage.step}/3</Text>
                  </View>
                </>
              )}
            </View>
          </View>

          <View style={s.footer}>
            <View style={s.offlinePill}>
              <View style={s.sageDot} />
              <Text style={s.offlineText}>기기 내 저장 · 오프라인 사용</Text>
            </View>
            <Text style={s.version}>
              VERSION {Constants.expoConfig?.version ?? "1.0.0"}
            </Text>
            <Text style={s.copyright}>© Bomnal Beauty Atelier</Text>
          </View>
        </ScrollView>
      </SafeAreaView>
    </Animated.View>
  );
}

const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: "#FFFCFA" },
  safe: { flex: 1 },
  content: {
    flexGrow: 1,
    paddingHorizontal: 28,
    paddingTop: 28,
    paddingBottom: 20,
    alignItems: "center",
  },
  glow: { position: "absolute", borderRadius: 999 },
  glowTop: {
    width: 390,
    height: 390,
    top: -190,
    right: -140,
    backgroundColor: "#FBECE6",
    borderWidth: 48,
    borderColor: "#FDF3EE",
  },
  glowBottom: {
    width: 350,
    height: 350,
    bottom: 40,
    left: -250,
    backgroundColor: "#FFF1E9",
    borderWidth: 52,
    borderColor: "#FFF8F3",
  },
  topPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderRadius: 99,
    borderWidth: 1,
    borderColor: "#F1E5DE",
    backgroundColor: "#FFFFFFCC",
  },
  dot: { width: 6, height: 6, borderRadius: 3, backgroundColor: c.coral },
  pillText: {
    color: c.muted,
    fontSize: 10,
    letterSpacing: 0.8,
    fontWeight: "500",
  },
  center: {
    flex: 1,
    width: "100%",
    maxWidth: 390,
    justifyContent: "center",
    alignItems: "center",
    paddingVertical: 48,
  },
  brand: { alignItems: "center", width: "100%" },
  logoCard: {
    width: 144,
    height: 144,
    borderRadius: 36,
    backgroundColor: "#FFFFFF",
    justifyContent: "center",
    alignItems: "center",
    boxShadow: "0px 12px 36px rgba(139, 79, 56, 0.09)",
    borderWidth: 1,
    borderColor: "#FFF0E8",
    marginBottom: 36,
  },
  logo: { width: 128, height: 128 },
  eyebrow: {
    color: c.coral,
    fontSize: 9,
    letterSpacing: 1.5,
    fontWeight: "600",
    textAlign: "center",
    marginBottom: 13,
  },
  title: {
    fontSize: 29,
    fontWeight: "600",
    color: c.text,
    letterSpacing: -1.2,
    textAlign: "center",
  },
  divider: {
    width: 30,
    height: 2,
    borderRadius: 2,
    backgroundColor: "#EDC9BB",
    marginVertical: 20,
  },
  subtitle: {
    fontSize: 13,
    lineHeight: 23,
    textAlign: "center",
    color: c.muted,
  },
  loading: { width: "100%", marginTop: 48 },
  track: {
    height: 4,
    borderRadius: 3,
    backgroundColor: "#F5E8E1",
    overflow: "hidden",
  },
  fill: { height: "100%", borderRadius: 3, backgroundColor: c.coral },
  statusRow: {
    flexDirection: "row",
    gap: 7,
    alignItems: "center",
    paddingTop: 13,
  },
  spinner: { color: c.coral, fontSize: 16, lineHeight: 20 },
  status: { color: c.muted, fontSize: 11, flex: 1, lineHeight: 18 },
  step: {
    color: c.coral,
    fontSize: 10,
    fontWeight: "600",
    fontVariant: ["tabular-nums"],
  },
  footer: { alignItems: "center", gap: 12 },
  offlinePill: {
    flexDirection: "row",
    gap: 7,
    alignItems: "center",
    backgroundColor: "#EEF5EE",
    paddingHorizontal: 13,
    paddingVertical: 8,
    borderRadius: 99,
  },
  sageDot: { width: 5, height: 5, borderRadius: 3, backgroundColor: c.green },
  offlineText: { color: "#54785D", fontSize: 10 },
  version: { color: c.muted, fontSize: 9, letterSpacing: 1.5 },
  copyright: { color: "#B7A59B", fontSize: 9, letterSpacing: 0.3 },
  errorCard: {
    backgroundColor: "#FFFFFF",
    padding: 18,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: "#F2D7D5",
    gap: 10,
  },
  errorTitle: { color: c.text, fontSize: 16, fontWeight: "600" },
  errorText: { color: c.muted, fontSize: 12, lineHeight: 19 },
  errorDetail: { color: c.redText, fontSize: 11, lineHeight: 17 },
  retry: {
    backgroundColor: c.coral,
    borderRadius: 14,
    paddingVertical: 14,
    alignItems: "center",
    marginTop: 4,
  },
  retryText: { color: "#FFFFFF", fontSize: 14, fontWeight: "600" },
});
