import { Pressable, Text, View } from "react-native";
import type { Booking } from "../../domain/models";
import { Badge, Button, Card, s } from "./ui";
import { colors as c } from "../theme";
import { dateKey, dayLabel, won, methodLabel } from "../format";
import { bookingTimeRange } from "../bookingCalendar";
export function BookingCard({
  booking,
  onSettle,
  showDay = false,
  onView,
  displayDay,
}: {
  booking: Booking;
  onSettle: () => void;
  showDay?: boolean;
  onView?: () => void;
  displayDay?: string;
}) {
  const color =
    booking.status === "PAID"
      ? c.green
      : booking.status === "UNPAID"
        ? c.red
        : c.amber;
  return (
    <Card style={{ borderLeftWidth: 4, borderLeftColor: color }}>
      <Pressable
        accessibilityRole={onView ? "button" : undefined}
        disabled={!onView}
        onPress={onView}
        style={{ gap: 10 }}
      >
        <View style={s.between}>
          <Text style={[s.heading, { flex: 1 }]}>{booking.customer_name}</Text>
          <Badge status={booking.status} bookingState={booking.booking_state} />
        </View>
        <Text style={s.muted}>
          {showDay &&
          dateKey(new Date(booking.starts_at)) ===
            dateKey(new Date(booking.ends_at))
            ? `${dayLabel(booking.starts_at)} · `
            : ""}
          {bookingTimeRange(booking)}
          {" · "}
          {Math.round(
            (new Date(booking.ends_at).getTime() -
              new Date(booking.starts_at).getTime()) /
              60000,
          )}
          분
        </Text>
        {displayDay && dateKey(new Date(booking.starts_at)) < displayDay && (
          <Text style={{ color: c.coral, fontSize: 13 }}>
            이전 날부터 이어지는 예약
          </Text>
        )}
        <Text style={s.text}>{booking.treatment_names || "시술 미지정"}</Text>
        <Text style={s.amount}>
          {booking.treatment_names ? won(booking.total_amount) : "금액 미정"}
        </Text>
        {booking.status === "UNPAID" && (
          <Text style={{ color: c.redText, fontWeight: "600" }}>
            남은 미수 {won(booking.outstanding)}
          </Text>
        )}
        {!!booking.memo && <Text style={s.muted}>{booking.memo}</Text>}
        {!!booking.state_reason && booking.booking_state !== "BOOKED" && (
          <Text style={s.muted}>{booking.state_reason}</Text>
        )}
        {onView && (
          <Text style={{ color: c.coral, fontSize: 13, fontWeight: "600" }}>
            예약 상세 보기 ›
          </Text>
        )}
      </Pressable>
      {booking.status !== "PAID" && booking.booking_state === "BOOKED" && (
        <Button
          label={booking.status === "UNPAID" ? "미수금 결제" : "정산하기"}
          secondary
          onPress={onSettle}
        />
      )}
      {booking.status === "PENDING" &&
        booking.booking_state === "BOOKED" &&
        booking.voucher_first === 1 && (
          <Text style={{ color: c.greenText, fontSize: 13 }}>
            금액권 우선 · 차액{" "}
            {methodLabel[booking.remainder_payment_method ?? "CARD"]} 예정
          </Text>
        )}
      {!!booking.treatment_memo && (
        <Text style={s.muted}>시술 메모 · {booking.treatment_memo}</Text>
      )}
    </Card>
  );
}
