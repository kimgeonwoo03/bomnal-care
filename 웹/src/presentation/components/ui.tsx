import { Alert } from "../alert";
import { useRef, useState, type ReactNode } from "react";
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  type TextInputProps,
  type ViewStyle,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import Ionicons from "@expo/vector-icons/Ionicons";
import { colors as c } from "../theme";
import { useSalon } from "../AppProvider";
import type { Status, BookingState } from "../../domain/models";

export const s = StyleSheet.create({
  page: { flex: 1, backgroundColor: c.background },
  content: {
    padding: 20,
    paddingBottom: 32,
    gap: 18,
    ...(Platform.OS === "web"
      ? { width: "100%" as const, maxWidth: 1000, alignSelf: "center" as const }
      : {}),
  },
  row: { flexDirection: "row", alignItems: "center", gap: 10 },
  between: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 12,
  },
  title: {
    fontSize: 27,
    fontWeight: "800",
    color: c.text,
    letterSpacing: -0.8,
  },
  heading: { fontSize: 18, fontWeight: "700", color: c.text },
  text: { fontSize: 15, lineHeight: 23, color: c.text },
  muted: { fontSize: 13, lineHeight: 20, color: c.muted },
  amount: {
    flexShrink: 1,
    fontSize: 23,
    fontWeight: "800",
    color: c.text,
    fontVariant: ["tabular-nums"],
  },
  card: {
    backgroundColor: c.card,
    borderWidth: 1,
    borderColor: c.border,
    borderRadius: 20,
    padding: 20,
    gap: 14,
  },
  input: {
    borderWidth: 1,
    borderColor: c.border,
    borderRadius: 14,
    padding: 14,
    fontSize: 16,
    color: c.text,
    backgroundColor: c.card,
    minHeight: 50,
  },
  label: { fontSize: 13, fontWeight: "600", color: c.muted, marginBottom: 7 },
  chip: {
    borderRadius: 999,
    paddingHorizontal: 15,
    paddingVertical: 10,
    borderWidth: 1,
    borderColor: c.border,
    backgroundColor: c.card,
  },
});
export function Screen({ children }: { children: ReactNode }) {
  return (
    <SafeAreaView edges={["top", "left", "right"]} style={s.page}>
      <ScrollView
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={s.content}
      >
        {Platform.OS === "web" && (
          <Text style={s.muted}>
            이 브라우저에 저장됩니다 · 기기 이동은 백업·복원을 이용해 주세요
          </Text>
        )}
        {children}
      </ScrollView>
    </SafeAreaView>
  );
}
export function Header({
  title,
  subtitle,
  action,
}: {
  title: string;
  subtitle: string;
  action?: ReactNode;
}) {
  return (
    <View style={s.between}>
      <View style={{ flex: 1, gap: 5 }}>
        <Text
          style={{
            color: c.coral,
            fontSize: 11,
            fontWeight: "800",
            letterSpacing: 2,
          }}
        >
          MY LITTLE ATELIER
        </Text>
        <Text style={s.title}>{title}</Text>
        <Text style={s.muted}>{subtitle}</Text>
      </View>
      {action}
    </View>
  );
}
export function Card({
  children,
  style,
}: {
  children: ReactNode;
  style?: ViewStyle;
}) {
  return <View style={[s.card, style]}>{children}</View>;
}
export function Button({
  label,
  onPress,
  secondary = false,
  danger = false,
  disabled = false,
  icon,
}: {
  label: string;
  onPress: () => void;
  secondary?: boolean;
  danger?: boolean;
  disabled?: boolean;
  icon?: keyof typeof Ionicons.glyphMap;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => ({
        backgroundColor: danger ? c.rose : secondary ? c.peach : c.coral,
        borderRadius: 14,
        minHeight: 50,
        paddingHorizontal: 17,
        paddingVertical: 13,
        alignItems: "center",
        justifyContent: "center",
        flexDirection: "row",
        gap: 7,
        opacity: disabled ? 0.45 : pressed ? 0.75 : 1,
      })}
    >
      {icon && (
        <Ionicons
          name={icon}
          size={20}
          color={danger ? c.redText : secondary ? c.coral : c.card}
        />
      )}
      <Text
        style={{
          fontSize: 15,
          fontWeight: "700",
          color: danger ? c.redText : secondary ? c.coral : c.card,
          flexShrink: 1,
          textAlign: "center",
        }}
      >
        {label}
      </Text>
    </Pressable>
  );
}
export function Field({ label, ...props }: TextInputProps & { label: string }) {
  return (
    <View>
      <Text style={s.label}>{label}</Text>
      <TextInput
        placeholderTextColor={c.muted}
        style={[
          s.input,
          props.multiline && { minHeight: 94, textAlignVertical: "top" },
        ]}
        {...props}
      />
    </View>
  );
}
export function Chips<T extends string>({
  options,
  value,
  onChange,
}: {
  options: { value: T; label: string }[];
  value: T;
  onChange: (value: T) => void;
}) {
  return (
    <View style={[s.row, { flexWrap: "wrap" }]}>
      {options.map((o) => (
        <Pressable
          key={o.value}
          accessibilityRole="button"
          accessibilityState={{ selected: value === o.value }}
          onPress={() => onChange(o.value)}
          style={[
            s.chip,
            {
              backgroundColor: value === o.value ? c.peach : c.card,
              borderColor: value === o.value ? c.coral : c.border,
            },
          ]}
        >
          <Text
            style={{
              fontSize: 13,
              fontWeight: "600",
              color: value === o.value ? c.coral : c.muted,
            }}
          >
            {o.label}
          </Text>
        </Pressable>
      ))}
    </View>
  );
}
export function Badge({
  status,
  bookingState = "BOOKED",
}: {
  status: Status;
  bookingState?: BookingState;
}) {
  const styles = {
    PENDING: [c.butter, c.amberText, "정산대기"],
    PAID: [c.sage, c.greenText, "결제완료"],
    UNPAID: [c.rose, c.redText, "미수"],
  };
  const [backgroundColor, color, label] =
    bookingState === "CANCELLED"
      ? [c.surface, c.muted, "예약취소"]
      : bookingState === "NO_SHOW"
        ? [c.rose, c.redText, "노쇼"]
        : styles[status];
  return (
    <View
      style={{
        backgroundColor,
        paddingHorizontal: 11,
        paddingVertical: 6,
        borderRadius: 999,
      }}
    >
      <Text style={{ color, fontWeight: "700", fontSize: 12 }}>{label}</Text>
    </View>
  );
}
export function Empty({
  title,
  description,
}: {
  title: string;
  description: string;
}) {
  return (
    <Card style={{ alignItems: "center", paddingVertical: 32 }}>
      <Ionicons name="leaf-outline" size={32} color={c.coral} />
      <Text style={[s.heading, { textAlign: "center" }]}>{title}</Text>
      <Text style={[s.muted, { textAlign: "center" }]}>{description}</Text>
    </Card>
  );
}
export function Sheet({
  title,
  children,
  onClose,
  busy = false,
}: {
  title: string;
  children: ReactNode;
  onClose: () => void;
  busy?: boolean;
}) {
  const requestClose = () => {
    if (!busy) onClose();
  };
  return (
    <Modal
      animationType="slide"
      presentationStyle="pageSheet"
      onRequestClose={requestClose}
      allowSwipeDismissal={false}
    >
      <SafeAreaView style={s.page}>
        <KeyboardAvoidingView
          style={{ flex: 1 }}
          behavior={Platform.OS === "ios" ? "padding" : "height"}
        >
          <View
            style={[
              s.between,
              { padding: 20, borderBottomWidth: 1, borderColor: c.border },
            ]}
          >
            <Text style={[s.heading, { flex: 1 }]}>{title}</Text>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="닫기"
              accessibilityState={{ disabled: busy }}
              disabled={busy}
              hitSlop={12}
              onPress={requestClose}
            >
              <Ionicons
                name="close"
                size={26}
                color={busy ? c.border : c.text}
              />
            </Pressable>
          </View>
          <ScrollView
            keyboardShouldPersistTaps="handled"
            contentContainerStyle={s.content}
          >
            {children}
          </ScrollView>
        </KeyboardAvoidingView>
      </SafeAreaView>
    </Modal>
  );
}
export function Loading({ error }: { error?: string }) {
  const { refresh } = useSalon();
  return error ? (
    <Button label="다시 불러오기" secondary onPress={refresh} />
  ) : (
    <ActivityIndicator style={{ margin: 30 }} color={c.coral} />
  );
}
export function useAction() {
  const { refresh } = useSalon();
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  return {
    busy,
    closeWhenIdle: (close: () => void) => {
      if (!lock.current) close();
    },
    run: async (
      work: () => Promise<unknown>,
      success?: () => void,
      onError?: (error: unknown) => boolean,
    ) => {
      if (lock.current) return;
      lock.current = true;
      setBusy(true);
      try {
        await work();
        refresh();
        success?.();
      } catch (e) {
        if (!onError?.(e))
          Alert.alert(
            "확인해 주세요",
            e instanceof Error ? e.message : "처리 중 문제가 생겼습니다.",
          );
      } finally {
        lock.current = false;
        setBusy(false);
      }
    },
  };
}
