import { Pressable, Text, View } from "react-native";
import Ionicons from "@expo/vector-icons/Ionicons";
import type { Booking } from "../../domain/models";
import { calendarCells } from "../calendar";
import { dateKey, dayLabel, timeLabel, won } from "../format";
import { bookingTimeRange, remainingBookingTotal } from "../bookingCalendar";
import { colors as c } from "../theme";
import { Badge, Button, Loading, s } from "./ui";

interface Props {
  day: string;
  today: string;
  expandedDay: string | null;
  byDay: Map<string, Booking[]>;
  loading: boolean;
  error: string;
  onSelect: (day: string) => void;
  onClose: () => void;
  onCreate: () => void;
  onSettle: (booking: Booking) => void;
  onViewBooking: (booking: Booking) => void;
}

export function MonthCalendar({
  day,
  today,
  expandedDay,
  byDay,
  loading,
  error,
  onSelect,
  onClose,
  onCreate,
  onSettle,
  onViewBooking,
}: Props) {
  const cells = calendarCells(day);
  const weeks = Array.from({ length: cells.length / 7 }, (_, i) =>
    cells.slice(i * 7, i * 7 + 7),
  );
  return (
    <View>
      <View style={[s.row, { gap: 0, paddingBottom: 10 }]}>
        {["일", "월", "화", "수", "목", "금", "토"].map((label, i) => (
          <Text
            key={label}
            style={{
              width: "14.2857%",
              textAlign: "center",
              fontSize: 12,
              fontWeight: "700",
              color: i === 0 ? c.redText : i === 6 ? c.amberText : c.muted,
            }}
          >
            {label}
          </Text>
        ))}
      </View>
      {weeks.map((week) => {
        const expanded = expandedDay !== null && week.includes(expandedDay);
        const items = expandedDay ? (byDay.get(expandedDay) ?? []) : [];
        const activeItems = items.filter((b) => b.booking_state === "BOOKED");
        return (
          <View key={week[0]}>
            <View style={{ flexDirection: "row" }}>
              {week.map((key) => {
                const bookings = (byDay.get(key) ?? []).filter(
                  (b) => b.booking_state === "BOOKED",
                );
                const active = key === day;
                const inMonth = key.startsWith(day.slice(0, 7));
                return (
                  <Pressable
                    key={key}
                    accessibilityRole="button"
                    accessibilityLabel={`${key} 예약 ${bookings.length}건`}
                    accessibilityState={{
                      selected: active,
                      expanded: expandedDay === key,
                    }}
                    onPress={() => onSelect(key)}
                    style={{ width: "14.2857%", padding: 2 }}
                  >
                    <View
                      style={{
                        minHeight: 100,
                        paddingHorizontal: 4,
                        paddingVertical: 7,
                        borderRadius: 12,
                        borderWidth: 1,
                        borderColor: active ? c.coral : c.border,
                        backgroundColor: active
                          ? c.peach
                          : inMonth
                            ? c.card
                            : c.surface,
                        gap: 5,
                      }}
                    >
                      <Text
                        style={{
                          color: !inMonth ? c.muted : active ? c.coral : c.text,
                          fontWeight: key === today ? "800" : "600",
                          fontSize: 13,
                        }}
                      >
                        {new Date(`${key}T00:00:00`).getDate()}
                        {key === today ? "·" : ""}
                      </Text>
                      {bookings.slice(0, 2).map((b) => (
                        <View
                          key={b.id}
                          style={{
                            borderLeftWidth: 2,
                            borderColor:
                              b.status === "PAID"
                                ? c.green
                                : b.status === "UNPAID"
                                  ? c.red
                                  : c.amber,
                            paddingLeft: 2,
                          }}
                        >
                          <Text
                            numberOfLines={1}
                            style={{
                              fontSize: 9,
                              color: c.text,
                              fontVariant: ["tabular-nums"],
                            }}
                          >
                            {dateKey(new Date(b.starts_at)) < key
                              ? "이전 날부터"
                              : timeLabel(b.starts_at)}
                          </Text>
                          <Text
                            numberOfLines={1}
                            style={{ fontSize: 9, color: c.muted }}
                          >
                            {b.customer_name}
                          </Text>
                        </View>
                      ))}
                      {bookings.length > 2 && (
                        <Text
                          style={{
                            fontSize: 9,
                            color: c.coral,
                            fontWeight: "700",
                          }}
                        >
                          +{bookings.length - 2}건
                        </Text>
                      )}
                    </View>
                  </Pressable>
                );
              })}
            </View>
            {expanded && expandedDay && (
              <View
                key={expandedDay}
                style={{ marginTop: 11, marginBottom: 14 }}
              >
                <View
                  pointerEvents="none"
                  style={{
                    position: "absolute",
                    top: -9,
                    left: `${((week.indexOf(expandedDay) + 0.5) / 7) * 100}%`,
                    marginLeft: -9,
                    width: 18,
                    height: 18,
                    backgroundColor: c.peach,
                    borderLeftWidth: 1,
                    borderTopWidth: 1,
                    borderColor: c.border,
                    transform: [{ rotate: "45deg" }],
                    zIndex: 1,
                  }}
                />
                <View
                  style={{
                    backgroundColor: c.peach,
                    borderWidth: 1,
                    borderColor: c.border,
                    borderRadius: 18,
                    padding: 15,
                    gap: 12,
                  }}
                >
                  <View style={s.between}>
                    <View style={{ flex: 1, gap: 4 }}>
                      <Text style={s.heading}>
                        {dayLabel(`${expandedDay}T00:00:00`)} 예약
                      </Text>
                      <Text style={s.muted}>
                        {loading
                          ? "불러오는 중…"
                          : `예약 ${activeItems.length}건 · 남은 수납 ${won(remainingBookingTotal(activeItems))}${items.length > activeItems.length ? " · 취소·노쇼 기록 포함" : ""}`}
                      </Text>
                    </View>
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel="날짜 예약 목록 접기"
                      onPress={onClose}
                      hitSlop={10}
                      style={{ padding: 7 }}
                    >
                      <Ionicons name="chevron-up" size={22} color={c.coral} />
                    </Pressable>
                  </View>
                  {error && <Text style={{ color: c.redText }}>{error}</Text>}
                  {loading ? (
                    <Loading error={error} />
                  ) : items.length ? (
                    items.map((b) => (
                      <View
                        key={b.id}
                        style={{
                          backgroundColor: c.card,
                          borderRadius: 13,
                          padding: 12,
                          gap: 8,
                        }}
                      >
                        <Pressable
                          accessibilityRole="button"
                          accessibilityLabel={`${b.customer_name}, ${dayLabel(b.starts_at)} ${timeLabel(b.starts_at)}, 예약 상세 보기`}
                          onPress={() => onViewBooking(b)}
                          style={{ gap: 8 }}
                        >
                          <View style={s.between}>
                            <Text
                              style={[s.heading, { fontSize: 16, flex: 1 }]}
                            >
                              {b.customer_name}
                            </Text>
                            <Badge
                              status={b.status}
                              bookingState={b.booking_state}
                            />
                          </View>
                          <Text
                            style={[s.muted, { fontVariant: ["tabular-nums"] }]}
                          >
                            {bookingTimeRange(b)}
                          </Text>
                          <Text style={s.text} numberOfLines={2}>
                            {b.treatment_names}
                          </Text>
                          <View style={s.between}>
                            <Text style={[s.amount, { fontSize: 18 }]}>
                              {won(
                                b.status === "UNPAID"
                                  ? b.outstanding
                                  : b.total_amount,
                              )}
                            </Text>
                            <View style={[s.row, { gap: 4 }]}>
                              <Text
                                style={{
                                  color: c.coral,
                                  fontSize: 12,
                                  fontWeight: "600",
                                }}
                              >
                                예약 상세
                              </Text>
                              <Ionicons
                                name="chevron-forward"
                                size={16}
                                color={c.coral}
                              />
                            </View>
                          </View>
                          {!!(b.treatment_memo || b.memo) && (
                            <Text style={s.muted} numberOfLines={2}>
                              {b.treatment_memo || b.memo}
                            </Text>
                          )}
                        </Pressable>
                        {b.status !== "PAID" &&
                          b.booking_state === "BOOKED" && (
                            <Button
                              label={
                                b.status === "UNPAID"
                                  ? "미수금 결제"
                                  : "정산하기"
                              }
                              secondary
                              onPress={() => onSettle(b)}
                            />
                          )}
                      </View>
                    ))
                  ) : (
                    <Text style={[s.muted, { paddingVertical: 10 }]}>
                      아직 등록된 예약이 없어요.
                    </Text>
                  )}
                  <Button
                    label="이 날짜에 예약 추가"
                    icon="add"
                    secondary
                    onPress={onCreate}
                  />
                </View>
              </View>
            )}
          </View>
        );
      })}
      {!expandedDay && (
        <Text style={[s.muted, { textAlign: "center", paddingTop: 12 }]}>
          날짜를 누르면 해당 주 아래에 예약이 펼쳐집니다.
        </Text>
      )}
    </View>
  );
}
