import { useCallback, useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import type { Booking } from "../../domain/models";
import { useSalon } from "../AppProvider";
import { useResource } from "../useResource";
import { methodLabel, timeLabel, won } from "../format";
import { colors as c } from "../theme";
import { Badge, Button, Card, Loading, Sheet, s } from "./ui";
import { SettlementForm } from "./SettlementEditor";
import {
  FinancialActionSheet,
  ReservationEditSheet,
  type ManagementAction,
} from "./ReservationManagementSheets";

function fullDate(value: string) {
  return new Date(value).toLocaleDateString("ko-KR", {
    year: "numeric",
    month: "long",
    day: "numeric",
    weekday: "short",
  });
}

function ScheduleEndpoint({ label, value }: { label: string; value: string }) {
  const date = new Date(value);
  return (
    <View style={scheduleStyles.column}>
      <Text style={scheduleStyles.label}>{label}</Text>
      <Text style={s.muted}>{date.getFullYear()}년</Text>
      <Text style={scheduleStyles.date}>
        {date.toLocaleDateString("ko-KR", { month: "long", day: "numeric" })}
      </Text>
      <Text style={s.muted}>
        {date.toLocaleDateString("ko-KR", { weekday: "long" })}
      </Text>
      <Text style={scheduleStyles.time}>{timeLabel(value)}</Text>
    </View>
  );
}

const scheduleStyles = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "stretch", gap: 12 },
  column: { flex: 1, minWidth: 0, gap: 6 },
  divider: { width: 1, backgroundColor: c.border },
  label: { color: c.text, fontSize: 16, fontWeight: "700", marginBottom: 4 },
  date: {
    color: c.text,
    fontSize: 24,
    lineHeight: 34,
    fontWeight: "800",
    fontVariant: ["tabular-nums"],
  },
  time: {
    color: c.text,
    fontSize: 36,
    lineHeight: 46,
    fontWeight: "800",
    fontVariant: ["tabular-nums"],
    marginTop: 4,
  },
});

export function ReservationDetailSheet({
  id,
  onClose,
}: {
  id: string;
  onClose: () => void;
}) {
  const { service } = useSalon();
  const load = useCallback(() => service.settlementDetail(id), [service, id]);
  const { data, error } = useResource(load);
  const [settling, setSettling] = useState(false);
  const [editing, setEditing] = useState(false);
  const [action, setAction] = useState<ManagementAction | null>(null);
  const booking: Booking | undefined = data
    ? {
        ...data.reservation,
        customer_name: data.customer.name,
        customer_phone: data.customer.phone,
        voucher_balance: data.customer.voucher_balance,
        total_amount: data.chargeAmount,
        treatment_names: data.items
          .map((item) => item.treatment_name_snapshot)
          .join(" · "),
        outstanding: data.outstanding,
        treatment_memo: data.settlement?.treatment_memo ?? null,
      }
    : undefined;
  return (
    <Sheet title="예약 상세" onClose={onClose}>
      {error && <Text style={{ color: c.redText }}>{error}</Text>}
      {!data || !booking ? (
        <Loading error={error} />
      ) : (
        <>
          <View style={s.between}>
            <View style={{ flex: 1, gap: 5 }}>
              <Text style={s.title}>{data.customer.name} 고객님</Text>
              <Text style={s.muted}>
                {data.customer.phone || "연락처 미등록"}
              </Text>
            </View>
            <Badge
              status={data.reservation.status}
              bookingState={data.reservation.booking_state}
            />
          </View>
          <Card style={{ backgroundColor: c.card }}>
            <Text style={s.heading}>예약 일정</Text>
            <View style={scheduleStyles.row}>
              <ScheduleEndpoint
                label="시작"
                value={data.reservation.starts_at}
              />
              <View style={scheduleStyles.divider} />
              <ScheduleEndpoint label="종료" value={data.reservation.ends_at} />
            </View>
          </Card>
          <Card>
            <Text style={s.heading}>예약 관리</Text>
            {data.reservation.booking_state === "BOOKED" ? (
              <>
                <Button
                  secondary
                  label="예약 수정·시간 변경"
                  onPress={() => setEditing(true)}
                />
                <View style={s.row}>
                  <View style={{ flex: 1 }}>
                    <Button
                      danger
                      label="예약 취소"
                      onPress={() =>
                        setAction({ type: "lifecycle", state: "CANCELLED" })
                      }
                    />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Button
                      danger
                      label="노쇼 처리"
                      onPress={() =>
                        setAction({ type: "lifecycle", state: "NO_SHOW" })
                      }
                    />
                  </View>
                </View>
              </>
            ) : (
              <>
                <Text style={s.text}>
                  {data.reservation.booking_state === "CANCELLED"
                    ? "취소된 예약입니다."
                    : "노쇼로 기록된 예약입니다."}
                </Text>
                <Text style={s.muted}>{data.reservation.state_reason}</Text>
                <Button
                  secondary
                  label="예약 복구"
                  onPress={() =>
                    setAction({ type: "lifecycle", state: "BOOKED" })
                  }
                />
              </>
            )}
          </Card>
          <Card>
            <Text style={s.heading}>예약 시술·옵션</Text>
            {!data.items.length && (
              <Text style={s.muted}>
                시술 미지정 · 예약 수정 또는 정산에서 시술을 추가해 주세요.
              </Text>
            )}
            {data.items.map((item) => (
              <View key={item.id} style={s.between}>
                <View style={{ flex: 1, gap: 4 }}>
                  <Text style={s.text}>{item.treatment_name_snapshot}</Text>
                  <Text style={s.muted}>
                    {item.quantity}개 · 개당 {won(item.unit_price_snapshot)}
                  </Text>
                </View>
                <Text style={[s.text, { fontVariant: ["tabular-nums"] }]}>
                  {won(item.unit_price_snapshot * item.quantity)}
                </Text>
              </View>
            ))}
            <View
              style={[
                s.between,
                { borderTopWidth: 1, borderColor: c.border, paddingTop: 14 },
              ]}
            >
              <Text style={s.text}>예약 시술 합계</Text>
              <Text style={s.amount}>
                {data.items.length ? won(data.subtotal) : "금액 미정"}
              </Text>
            </View>
          </Card>
          <Card>
            <Text style={s.heading}>결제 정보</Text>
            {data.settlement ? (
              <>
                <Text style={s.text}>
                  최초 정산 방식 ·{" "}
                  {data.settlement.initial_payment_method === "MIXED"
                    ? "금액권 복합 정산"
                    : methodLabel[data.settlement.initial_payment_method]}
                </Text>
                <View style={s.between}>
                  <Text style={s.muted}>결제 기록 합계</Text>
                  <Text style={s.text}>{won(data.receivedAmount)}</Text>
                </View>
                {data.settlement.price_adjustment_amount !== 0 && (
                  <Text style={s.muted}>
                    정산 금액 조정{" "}
                    {won(data.settlement.price_adjustment_amount)}
                  </Text>
                )}
                {data.settlement.refund_adjustment_amount > 0 && (
                  <Text style={{ color: c.redText }}>
                    환불로 감액한 금액{" "}
                    {won(data.settlement.refund_adjustment_amount)}
                  </Text>
                )}
                <View style={s.between}>
                  <Text style={s.text}>현재 청구 금액</Text>
                  <Text style={s.amount}>{won(booking.total_amount)}</Text>
                </View>
                <Button
                  secondary
                  label="금액·결제수단 정산 정정"
                  onPress={() => setAction({ type: "correct" })}
                />
                <Button
                  danger
                  label="정산 전체 취소"
                  onPress={() => setAction({ type: "void-settlement" })}
                />
                <View style={s.between}>
                  <Text style={s.muted}>남은 미수금</Text>
                  <Text
                    style={[
                      s.amount,
                      { color: data.outstanding ? c.redText : c.text },
                    ]}
                  >
                    {won(data.outstanding)}
                  </Text>
                </View>
              </>
            ) : data.reservation.booking_state !== "BOOKED" ? (
              <Text style={s.muted}>
                취소·노쇼 처리로 유효한 정산이 없는 예약입니다.
              </Text>
            ) : (
              <>
                <Text style={s.text}>
                  {data.reservation.voucher_first
                    ? "금액권 우선 사용 예정"
                    : "시술 후 정산 예정"}
                </Text>
                {data.reservation.remainder_payment_method && (
                  <Text style={s.muted}>
                    {data.reservation.voucher_first ? "차액 " : ""}
                    {
                      methodLabel[data.reservation.remainder_payment_method]
                    }{" "}
                    예정
                  </Text>
                )}
                <Text style={s.muted}>
                  아직 결제 내역이 기록되지 않았습니다.
                </Text>
              </>
            )}
          </Card>
          <Card>
            <Text style={s.heading}>예약 메모</Text>
            <Text style={data.reservation.memo ? s.text : s.muted}>
              {data.reservation.memo || "등록된 예약 메모가 없습니다."}
            </Text>
          </Card>
          {!!data.settlement?.treatment_memo && (
            <Card>
              <Text style={s.heading}>시술 메모·홈케어 가이드</Text>
              <Text style={s.text}>{data.settlement.treatment_memo}</Text>
            </Card>
          )}
          {data.reservation.status !== "PAID" &&
            data.reservation.booking_state === "BOOKED" && (
              <Button
                label={
                  data.reservation.status === "UNPAID"
                    ? "미수금 결제"
                    : "이 예약 정산하기"
                }
                onPress={() => setSettling(true)}
              />
            )}
          {data.settlementHistory.length > 0 && (
            <Card>
              <Text style={s.heading}>결제·취소·환불 이력</Text>
              {data.settlementHistory.map((history) => (
                <View
                  key={history.settlement.id}
                  style={{
                    gap: 12,
                    borderTopWidth: 1,
                    borderColor: c.border,
                    paddingTop: 12,
                  }}
                >
                  <Text style={s.text}>
                    {history.settlement.state === "ACTIVE"
                      ? "현재 정산"
                      : "취소된 정산"}{" "}
                    · {won(history.settlement.total_amount)}
                  </Text>
                  {history.settlement.state === "VOIDED" && (
                    <Text style={s.muted}>
                      {history.settlement.void_reason}
                    </Text>
                  )}
                  {history.payments.map((p) => (
                    <View
                      key={p.id}
                      style={{
                        gap: 8,
                        backgroundColor: c.surface,
                        padding: 12,
                        borderRadius: 12,
                      }}
                    >
                      <Text style={s.text}>
                        {methodLabel[p.payment_method]} {won(p.amount)}
                      </Text>
                      <Text style={s.muted}>
                        {fullDate(p.paid_at)} {timeLabel(p.paid_at)} · 취소/환불
                        누적 {won(p.reversed_amount)}
                      </Text>
                      {history.settlement.state === "ACTIVE" &&
                        p.refundable_amount > 0 && (
                          <View style={s.row}>
                            <Button
                              secondary
                              label="결제 취소"
                              onPress={() =>
                                setAction({
                                  type: "payment",
                                  kind: "PAYMENT_VOID",
                                  payment: p,
                                })
                              }
                            />
                            <Button
                              danger
                              label="부분·전액 환불"
                              onPress={() =>
                                setAction({
                                  type: "payment",
                                  kind: "REFUND",
                                  payment: p,
                                })
                              }
                            />
                          </View>
                        )}
                    </View>
                  ))}
                  {history.reversals.map((v) => (
                    <Text
                      key={v.id}
                      style={{ color: c.redText, fontSize: 13, lineHeight: 20 }}
                    >
                      {fullDate(v.occurred_at)} {timeLabel(v.occurred_at)} ·{" "}
                      {v.kind === "REFUND" ? "환불" : "취소·정정 반환"}{" "}
                      {won(v.amount)} · {v.reason}
                    </Text>
                  ))}
                </View>
              ))}
            </Card>
          )}
          {data.events.length > 0 && (
            <Card>
              <Text style={s.heading}>예약·정산 변경 기록</Text>
              {data.events.map((event) => (
                <View
                  key={event.id}
                  style={{
                    gap: 4,
                    borderTopWidth: 1,
                    borderColor: c.border,
                    paddingTop: 10,
                  }}
                >
                  <Text style={s.text}>
                    {(
                      {
                        CREATED: "예약 등록",
                        UPDATED: "예약 수정",
                        RESTORED: "예약 복구",
                        CANCELLED: "예약 취소",
                        NO_SHOW: "노쇼",
                        SETTLED: "정산",
                        RECEIVABLE_PAID: "미수금 결제",
                        PAYMENT_VOID: "개별 결제 취소",
                        REFUND: "환불",
                        SETTLEMENT_VOIDED: "정산 전체 취소",
                        SETTLEMENT_CORRECTED: "정산 정정",
                      } as Record<string, string>
                    )[event.event_type] ?? event.event_type}
                  </Text>
                  <Text style={s.muted}>
                    {fullDate(event.created_at)} {timeLabel(event.created_at)}
                  </Text>
                  <Text style={s.muted}>{event.reason}</Text>
                </View>
              ))}
            </Card>
          )}
          <Button secondary label="닫기" onPress={onClose} />
          {settling && (
            <SettlementForm
              booking={booking}
              onClose={() => setSettling(false)}
            />
          )}
          {editing && (
            <ReservationEditSheet
              detail={data}
              onClose={() => setEditing(false)}
            />
          )}
          {action && (
            <FinancialActionSheet
              detail={data}
              action={action}
              onClose={() => setAction(null)}
            />
          )}
        </>
      )}
    </Sheet>
  );
}
