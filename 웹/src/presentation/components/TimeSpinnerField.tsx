import { useEffect, useRef, useState } from "react";
import {
  Keyboard,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
  type ScrollViewInstance,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import Ionicons from "@expo/vector-icons/Ionicons";
import { colors as c } from "../theme";
import {
  SPINNER_HOURS,
  SPINNER_MINUTES,
  spinnerTime,
  spinnerTimeLabel,
  TimeSpinnerDraft,
} from "../timeSpinner";
import { Button, s } from "./ui";

const ROW_HEIGHT = 48;
function Wheel({
  values,
  initialValue,
  unit,
  compact,
  onChange,
  onMovingChange,
}: {
  values: number[];
  initialValue: number;
  unit: string;
  compact: boolean;
  onChange: (value: number) => void;
  onMovingChange: (moving: boolean) => void;
}) {
  const padding = ROW_HEIGHT * (compact ? 1 : 2);
  const initialIndex = values.indexOf(initialValue);
  const [index, setIndex] = useState(initialIndex);
  const position = useRef(initialIndex);
  const scroll = useRef<ScrollViewInstance>(null);
  const [offset] = useState(() => ({ x: 0, y: initialIndex * ROW_HEIGHT }));
  const lastOffset = useRef(offset.y);
  const dragging = useRef(false);
  const moving = useRef(false);
  const settleTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(
    () => () => {
      if (settleTimer.current) clearTimeout(settleTimer.current);
    },
    [],
  );
  const cancelTimer = () => {
    if (settleTimer.current) clearTimeout(settleTimer.current);
    settleTimer.current = null;
  };
  const markMoving = (value: boolean) => {
    if (moving.current === value) return;
    moving.current = value;
    onMovingChange(value);
  };
  const select = (value: number) => {
    const next = Math.max(0, Math.min(values.length - 1, value));
    if (position.current === next) return;
    position.current = next;
    setIndex(next);
    onChange(values[next]);
  };
  const moveTo = (next: number) => {
    const clamped = Math.max(0, Math.min(values.length - 1, next));
    markMoving(true);
    cancelTimer();
    scroll.current?.scrollTo({ y: clamped * ROW_HEIGHT, animated: true });
    scheduleSettle();
  };
  const finish = () => {
    cancelTimer();
    if (dragging.current) return;
    const snapped = Math.max(
      0,
      Math.min(values.length - 1, Math.round(lastOffset.current / ROW_HEIGHT)),
    );
    scroll.current?.scrollTo({ y: snapped * ROW_HEIGHT, animated: false });
    lastOffset.current = snapped * ROW_HEIGHT;
    select(snapped);
    markMoving(false);
  };
  const scheduleSettle = () => {
    cancelTimer();
    // Some devices omit momentum-end after a short drag or animated tap.
    // After a quiet interval, stop at the nearest row before enabling confirm.
    settleTimer.current = setTimeout(finish, 180);
  };
  return (
    <View style={styles.wheelColumn}>
      <Text style={styles.unit}>{unit}</Text>
      <View
        accessible
        accessibilityRole="adjustable"
        accessibilityLabel={`${unit} 선택`}
        accessibilityHint={
          unit === "시" ? "1시간 단위로 조절합니다" : "5분 단위로 조절합니다"
        }
        accessibilityValue={{
          min: values[0],
          max: values[values.length - 1],
          now: values[index],
          text: `${values[index]}${unit}`,
        }}
        accessibilityActions={[
          { name: "increment", label: "다음 값" },
          { name: "decrement", label: "이전 값" },
        ]}
        onAccessibilityAction={(event) => {
          if (event.nativeEvent.actionName === "increment")
            moveTo(position.current + 1);
          if (event.nativeEvent.actionName === "decrement")
            moveTo(position.current - 1);
        }}
        style={[styles.wheel, { height: ROW_HEIGHT * (compact ? 3 : 5) }]}
      >
        <View
          pointerEvents="none"
          style={[styles.selection, { top: padding }]}
        />
        <ScrollView
          ref={scroll}
          contentOffset={offset}
          contentContainerStyle={{ paddingVertical: padding }}
          snapToInterval={ROW_HEIGHT}
          snapToAlignment="start"
          decelerationRate="fast"
          bounces={false}
          overScrollMode="never"
          showsVerticalScrollIndicator={false}
          scrollEventThrottle={16}
          onScroll={(event) => {
            lastOffset.current = event.nativeEvent.contentOffset.y;
            select(Math.round(lastOffset.current / ROW_HEIGHT));
            if (moving.current && !dragging.current) scheduleSettle();
          }}
          onScrollBeginDrag={() => {
            cancelTimer();
            dragging.current = true;
            markMoving(true);
          }}
          onScrollEndDrag={(event) => {
            lastOffset.current = event.nativeEvent.contentOffset.y;
            dragging.current = false;
            scheduleSettle();
          }}
          onMomentumScrollBegin={() => {
            cancelTimer();
            markMoving(true);
            scheduleSettle();
          }}
          onMomentumScrollEnd={(event) => {
            lastOffset.current = event.nativeEvent.contentOffset.y;
            finish();
          }}
          accessible={false}
          importantForAccessibility="no-hide-descendants"
        >
          {values.map((value, i) => (
            <Pressable
              key={value}
              accessible={false}
              onPress={() => moveTo(i)}
              style={styles.wheelRow}
            >
              <Text
                style={[
                  styles.number,
                  {
                    color: i === index ? c.text : c.muted,
                    opacity:
                      i === index ? 1 : Math.abs(i - index) === 1 ? 0.65 : 0.3,
                    fontSize: i === index ? 32 : 25,
                    fontWeight: i === index ? "800" : "500",
                  },
                ]}
              >
                {String(value).padStart(2, "0")}
              </Text>
            </Pressable>
          ))}
        </ScrollView>
      </View>
    </View>
  );
}

function TimeSpinner({
  label,
  value,
  onClose,
  onConfirm,
}: {
  label: string;
  value: string;
  onClose: () => void;
  onConfirm: (value: string) => void;
}) {
  const { height } = useWindowDimensions();
  const compact = height < 720;
  const initial = spinnerTime(value);
  const [hour, setHour] = useState(initial.hour);
  const [minute, setMinute] = useState(initial.minute);
  const draft = useRef(new TimeSpinnerDraft(value));
  const [moving, setMoving] = useState({ hour: false, minute: false });
  const legacy =
    value && spinnerTimeLabel(initial.hour, initial.minute) !== value;
  return (
    <Modal
      visible
      transparent
      animationType="fade"
      presentationStyle="overFullScreen"
      onRequestClose={onClose}
    >
      <View style={styles.modal}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="시간 선택 닫기"
          onPress={onClose}
          style={styles.backdrop}
        />
        <SafeAreaView
          edges={["bottom", "left", "right"]}
          style={styles.panel}
          accessibilityViewIsModal
        >
          <View style={styles.panelContent}>
            <View style={s.between}>
              <Text style={s.heading}>{label} 선택</Text>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="시간 선택 취소"
                onPress={onClose}
                hitSlop={10}
                style={{ padding: 6 }}
              >
                <Ionicons name="close" size={24} color={c.text} />
              </Pressable>
            </View>
            <Text style={styles.preview}>{spinnerTimeLabel(hour, minute)}</Text>
            <Text style={[s.muted, { textAlign: "center" }]}>
              {legacy
                ? `기존 ${value} · 확인하면 선택한 5분 단위 시간으로 변경됩니다`
                : "24시간제 · 시와 분을 위아래로 돌려 선택하세요"}
            </Text>
            <View style={styles.wheels}>
              <Wheel
                values={SPINNER_HOURS}
                initialValue={initial.hour}
                unit="시"
                compact={compact}
                onChange={(value) => {
                  draft.current.update("hour", value);
                  setHour(value);
                }}
                onMovingChange={(value) => {
                  draft.current.setMoving("hour", value);
                  setMoving((old) => ({ ...old, hour: value }));
                }}
              />
              <Text style={styles.colon}>:</Text>
              <Wheel
                values={SPINNER_MINUTES}
                initialValue={initial.minute}
                unit="분"
                compact={compact}
                onChange={(value) => {
                  draft.current.update("minute", value);
                  setMinute(value);
                }}
                onMovingChange={(value) => {
                  draft.current.setMoving("minute", value);
                  setMoving((old) => ({ ...old, minute: value }));
                }}
              />
            </View>
            <View style={s.row}>
              <View style={{ flex: 1 }}>
                <Button label="취소" secondary onPress={onClose} />
              </View>
              <View style={{ flex: 1 }}>
                <Button
                  label={
                    moving.hour || moving.minute ? "시간 선택 중…" : "시간 확인"
                  }
                  disabled={moving.hour || moving.minute}
                  onPress={() => {
                    const next = draft.current.confirm();
                    if (next !== null) onConfirm(next);
                  }}
                />
              </View>
            </View>
          </View>
        </SafeAreaView>
      </View>
    </Modal>
  );
}

export function TimeSpinnerField({
  label,
  value,
  onChange,
  disabled = false,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  disabled?: boolean;
}) {
  const [open, setOpen] = useState(false);
  return (
    <View style={{ gap: 7 }}>
      <Text style={s.label}>{label}</Text>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${label} ${value || "미선택"}, 스피너로 선택`}
        accessibilityState={{ disabled, expanded: open }}
        disabled={disabled}
        onPress={() => {
          Keyboard.dismiss();
          setOpen(true);
        }}
        style={[styles.field, { opacity: disabled ? 0.5 : 1 }]}
      >
        <Text style={styles.fieldValue}>{value || "시간 선택"}</Text>
        <Ionicons name="chevron-expand-outline" size={20} color={c.coral} />
      </Pressable>
      {open && (
        <TimeSpinner
          label={label}
          value={value}
          onClose={() => setOpen(false)}
          onConfirm={(next) => {
            onChange(next);
            setOpen(false);
          }}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  field: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
    borderWidth: 1,
    borderColor: c.border,
    borderRadius: 14,
    backgroundColor: c.card,
    padding: 14,
    minHeight: 58,
  },
  fieldValue: {
    color: c.text,
    fontSize: 24,
    fontWeight: "700",
    fontVariant: ["tabular-nums"],
    flexShrink: 1,
  },
  modal: { flex: 1, justifyContent: "flex-end" },
  backdrop: {
    position: "absolute",
    top: 0,
    bottom: 0,
    left: 0,
    right: 0,
    backgroundColor: "rgba(59,47,47,0.35)",
  },
  panel: {
    backgroundColor: c.card,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    maxHeight: "95%",
  },
  panelContent: { padding: 18, gap: 10 },
  preview: {
    color: c.text,
    fontSize: 36,
    fontWeight: "800",
    textAlign: "center",
    fontVariant: ["tabular-nums"],
  },
  wheels: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 12,
  },
  wheelColumn: { flex: 1, maxWidth: 150, gap: 4 },
  unit: {
    color: c.muted,
    fontSize: 14,
    fontWeight: "600",
    textAlign: "center",
  },
  wheel: { overflow: "hidden" },
  wheelRow: {
    height: ROW_HEIGHT,
    alignItems: "center",
    justifyContent: "center",
  },
  number: { fontVariant: ["tabular-nums"] },
  selection: {
    position: "absolute",
    left: 0,
    right: 0,
    height: ROW_HEIGHT,
    borderRadius: 12,
    backgroundColor: c.peach,
    borderWidth: 1,
    borderColor: c.border,
  },
  colon: { color: c.text, fontSize: 28, fontWeight: "700", marginTop: 22 },
});
