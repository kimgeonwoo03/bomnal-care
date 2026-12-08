import { Alert } from "../alert";
import { useCallback, useState } from "react";
import { LayoutAnimation, Pressable, Text, View } from "react-native";
import Ionicons from "@expo/vector-icons/Ionicons";
import type { Booking } from "../../domain/models";
import { useSalon } from "../AppProvider";
import { useResource } from "../useResource";
import {
  Button,
  Card,
  Chips,
  Empty,
  Field,
  Header,
  Loading,
  Screen,
  s,
} from "../components/ui";
import { BookingCard } from "../components/BookingCard";
import { ReservationForm, SettlementForm } from "../components/forms";
import { dateKey, won } from "../format";
import {
  bookingsByDay,
  dayScheduleRange,
  remainingBookingTotal,
} from "../bookingCalendar";
import { calendarWindow, shiftMonth } from "../calendar";
import { MonthCalendar } from "../components/MonthCalendar";
import { ReservationDetailSheet } from "../components/ReservationDetailSheet";
import { colors as c } from "../theme";

export default function CalendarScreen() {
  const { service } = useSalon();
  const [day, setDay] = useState(dateKey(new Date()));
  const [view, setView] = useState<"day" | "month">("day");
  const [create, setCreate] = useState(false);
  const [settle, setSettle] = useState<Booking>();
  const [detailId, setDetailId] = useState<string | null>(null);
  const [jump, setJump] = useState(false);
  const [expandedDay, setExpandedDay] = useState<string | null>(null);
  const animateExpansion = () =>
    LayoutAnimation.configureNext({
      ...LayoutAnimation.Presets.easeInEaseOut,
      duration: 240,
    });
  const toggleDay = (key: string) => {
    animateExpansion();
    setDay(key);
    setExpandedDay((current) => (current === key ? null : key));
  };
  const closeExpansion = () => {
    animateExpansion();
    setExpandedDay(null);
  };
  const month = day.slice(0, 7);
  const selected = new Date(`${day}T00:00:00`);
  const today = dateKey(new Date());
  const load = useCallback(() => {
    const range = calendarWindow(month);
    return service.bookings(range.from, range.until);
  }, [service, month]);
  const { data, error } = useResource(load);
  const range = calendarWindow(month);
  const byDay = bookingsByDay(data ?? [], range.from, range.until);
  const bookings = byDay.get(day) ?? [];
  const monthStart = new Date(
    selected.getFullYear(),
    selected.getMonth(),
    1,
  ).toISOString();
  const monthEnd = new Date(
    selected.getFullYear(),
    selected.getMonth() + 1,
    1,
  ).toISOString();
  const monthly = (data ?? []).filter(
    (b) => b.starts_at < monthEnd && b.ends_at > monthStart,
  );
  const summary = (view === "month" ? monthly : bookings).filter(
    (b) => b.booking_state === "BOOKED",
  );
  const unsettledTotal = remainingBookingTotal(summary);
  const scheduleRange = dayScheduleRange(bookings, day);
  const monday = new Date(
    selected.getFullYear(),
    selected.getMonth(),
    selected.getDate() - ((selected.getDay() + 6) % 7),
  );
  const week = Array.from({ length: 7 }, (_, i) =>
    dateKey(
      new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() + i),
    ),
  );
  const move = (delta: number) => {
    setExpandedDay(null);
    if (view === "month") setDay(shiftMonth(day, delta));
    else
      setDay(
        dateKey(
          new Date(
            selected.getFullYear(),
            selected.getMonth(),
            selected.getDate() + delta * 7,
          ),
        ),
      );
  };
  const selectDate = (value: string) => {
    if (
      /^\d{4}-\d{2}-\d{2}$/.test(value) &&
      Number.isFinite(new Date(`${value}T00:00:00`).getTime()) &&
      dateKey(new Date(`${value}T00:00:00`)) === value
    ) {
      setDay(value);
      setExpandedDay(view === "month" ? value : null);
      setJump(false);
    } else
      Alert.alert(
        "날짜 확인",
        "YYYY-MM-DD 형식의 유효한 날짜를 입력해 주세요.",
      );
  };
  return (
    <Screen>
      <Header title="캘린더" subtitle="하루의 흐름도, 한 달의 일정도 한눈에" />
      <View style={s.between}>
        <Pressable
          accessibilityRole="button"
          onPress={() => setJump((v) => !v)}
        >
          <Text style={s.heading}>
            {selected.getFullYear()}년 {selected.getMonth() + 1}월⌄
          </Text>
        </Pressable>
        <View style={s.row}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={view === "month" ? "이전 달" : "이전 주"}
            onPress={() => move(-1)}
            style={{ padding: 10 }}
          >
            <Ionicons name="chevron-back" size={22} color={c.text} />
          </Pressable>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={view === "month" ? "다음 달" : "다음 주"}
            onPress={() => move(1)}
            style={{ padding: 10 }}
          >
            <Ionicons name="chevron-forward" size={22} color={c.text} />
          </Pressable>
          <Button
            label="오늘"
            secondary
            onPress={() => {
              setDay(today);
              if (view === "month") {
                animateExpansion();
                setExpandedDay(today);
              }
            }}
          />
        </View>
      </View>
      <Chips
        options={[
          { value: "day", label: "일간" },
          { value: "month", label: "월간" },
        ]}
        value={view}
        onChange={(value) => {
          setView(value);
          setExpandedDay(null);
        }}
      />
      {jump && (
        <Field
          label="날짜 이동 (YYYY-MM-DD 입력 후 완료)"
          defaultValue={day}
          onSubmitEditing={(e) => selectDate(e.nativeEvent.text)}
        />
      )}
      <Card style={{ backgroundColor: c.surface }}>
        <View style={s.between}>
          <Text style={s.text}>
            {view === "month" ? "이번 달" : "선택일"} 예약{" "}
            <Text style={{ fontWeight: "800" }}>{summary.length}건</Text>
          </Text>
          <Text style={{ color: c.redText, fontWeight: "600" }}>
            미수 {summary.filter((b) => b.status === "UNPAID").length}건
          </Text>
        </View>
        <View style={s.between}>
          <Text style={s.muted}>남은 수납 예정액</Text>
          <Text style={s.amount}>{won(unsettledTotal)}</Text>
        </View>
      </Card>
      {view === "month" ? (
        <MonthCalendar
          day={day}
          today={today}
          expandedDay={expandedDay}
          byDay={byDay}
          loading={!data}
          error={error}
          onSelect={toggleDay}
          onClose={closeExpansion}
          onCreate={() => setCreate(true)}
          onSettle={setSettle}
          onViewBooking={(booking) => setDetailId(booking.id)}
        />
      ) : (
        <View style={[s.row, { gap: 5 }]}>
          {week.map((key, i) => {
            const active = key === day;
            return (
              <Pressable
                key={key}
                accessibilityRole="button"
                accessibilityState={{ selected: active }}
                onPress={() => setDay(key)}
                style={{
                  flex: 1,
                  alignItems: "center",
                  paddingVertical: 15,
                  borderRadius: 20,
                  gap: 8,
                  backgroundColor: active ? c.coral : c.surface,
                }}
              >
                <Text
                  style={{
                    fontSize: 12,
                    color: active ? c.card : i > 4 ? c.redText : c.muted,
                  }}
                >
                  {["월", "화", "수", "목", "금", "토", "일"][i]}
                </Text>
                <Text
                  style={{
                    fontSize: 20,
                    fontWeight: "700",
                    color: active ? c.card : c.text,
                    fontVariant: ["tabular-nums"],
                  }}
                >
                  {new Date(`${key}T00:00:00`).getDate()}
                </Text>
                <View
                  style={{
                    width: 4,
                    height: 4,
                    borderRadius: 2,
                    backgroundColor: active
                      ? c.card
                      : byDay.has(key)
                        ? c.green
                        : "transparent",
                  }}
                />
              </Pressable>
            );
          })}
        </View>
      )}
      {view === "day" && (
        <>
          <View style={s.between}>
            <Text style={[s.heading, { flex: 1 }]}>
              {selected.getMonth() + 1}월 {selected.getDate()}일{" "}
              {day === today ? "(오늘) " : ""}예약
            </Text>
            <Button
              label="예약 추가"
              icon="add"
              onPress={() => setCreate(true)}
            />
          </View>
          {bookings.length > 0 && (
            <Text style={s.muted}>
              {scheduleRange ? `${scheduleRange} · ` : ""}기록 {bookings.length}
              건
            </Text>
          )}
          {error && <Text style={{ color: c.redText }}>{error}</Text>}
          {!data ? (
            <Loading error={error} />
          ) : bookings.length ? (
            bookings.map((b) => (
              <BookingCard
                key={b.id}
                booking={b}
                onSettle={() => setSettle(b)}
                onView={() => setDetailId(b.id)}
                displayDay={day}
              />
            ))
          ) : (
            <Empty
              title="아직 예약이 없어요"
              description="날짜를 선택하고 새 예약을 등록해 보세요."
            />
          )}
        </>
      )}
      {create && (
        <ReservationForm date={day} onClose={() => setCreate(false)} />
      )}
      {settle && (
        <SettlementForm booking={settle} onClose={() => setSettle(undefined)} />
      )}
      {detailId && (
        <ReservationDetailSheet
          id={detailId}
          onClose={() => setDetailId(null)}
        />
      )}
    </Screen>
  );
}
