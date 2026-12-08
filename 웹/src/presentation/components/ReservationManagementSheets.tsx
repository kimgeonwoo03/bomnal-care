import { Alert } from "../alert";
import { useCallback, useState } from "react";
import { Pressable, Text } from "react-native";
import type {
  BookingState,
  PaymentMethod,
  PaymentRecord,
  RemainderMethod,
} from "../../domain/models";
import type { SalonService } from "../../application/SalonService";
import { useSalon } from "../AppProvider";
import { useResource } from "../useResource";
import {
  dateKey,
  methodLabel,
  parseLocalDateTime,
  timeLabel,
  won,
} from "../format";
import { colors as c } from "../theme";
import { Button, Card, Chips, Field, Loading, Sheet, s, useAction } from "./ui";
import { TimeSpinnerField } from "./TimeSpinnerField";
import { matchesCustomer } from "../../domain/customerContact";
export type ReservationDetail = Awaited<
  ReturnType<SalonService["settlementDetail"]>
>;
export type ManagementAction =
  | { type: "lifecycle"; state: BookingState }
  | { type: "void-settlement" }
  | { type: "payment"; kind: "REFUND" | "PAYMENT_VOID"; payment: PaymentRecord }
  | { type: "correct" };

export function ReservationEditSheet({
  detail,
  onClose,
}: {
  detail: ReservationDetail;
  onClose: () => void;
}) {
  const { service } = useSalon();
  const load = useCallback(
    async () => ({
      customers: await service.customers(),
      menus: await service.menus(),
    }),
    [service],
  );
  const { data, error } = useResource(load);
  const { busy, run, closeWhenIdle } = useAction();
  const initial = detail.reservation;
  const locked = !!detail.settlement;
  const [startDay, setStartDay] = useState(
    dateKey(new Date(initial.starts_at)),
  );
  const [endDay, setEndDay] = useState(dateKey(new Date(initial.ends_at)));
  const [startTime, setStartTime] = useState(timeLabel(initial.starts_at));
  const [endTime, setEndTime] = useState(timeLabel(initial.ends_at));
  const [customerId, setCustomerId] = useState(initial.customer_id);
  const [query, setQuery] = useState("");
  const [ids, setIds] = useState([
    ...new Set(detail.items.map((i) => i.treatment_menu_id)),
  ]);
  const [memo, setMemo] = useState(initial.memo);
  const [reason, setReason] = useState("");
  const options = new Map(
    (data?.menus ?? []).map((m) => [
      m.id,
      { id: m.id, name: m.name, price: m.price },
    ]),
  );
  for (const i of detail.items)
    options.set(i.treatment_menu_id, {
      id: i.treatment_menu_id,
      name: i.treatment_name_snapshot,
      price: i.unit_price_snapshot,
    });
  return (
    <Sheet
      title="예약 수정·시간 변경"
      busy={busy}
      onClose={() => closeWhenIdle(onClose)}
    >
      <Field
        label="시작 날짜 (YYYY-MM-DD)"
        value={startDay}
        onChangeText={setStartDay}
      />
      <TimeSpinnerField
        label="시작 시간"
        value={startTime}
        onChange={setStartTime}
        disabled={busy}
      />
      <Field
        label="종료 날짜 (YYYY-MM-DD)"
        value={endDay}
        onChangeText={setEndDay}
      />
      <TimeSpinnerField
        label="종료 시간"
        value={endTime}
        onChange={setEndTime}
        disabled={busy}
      />
      {locked && (
        <Card style={{ backgroundColor: c.butter }}>
          <Text style={s.text}>
            정산된 예약은 일시와 예약 메모를 수정할 수 있습니다.
          </Text>
          <Text style={s.muted}>
            고객·시술 변경은 정산 전체 취소 후 진행해 주세요.
          </Text>
        </Card>
      )}
      <Text style={s.heading}>
        고객 ·{" "}
        {data?.customers.find((v) => v.id === customerId)?.name ??
          detail.customer.name}
      </Text>
      {!locked && (
        <>
          <Field
            label="다른 고객 검색"
            value={query}
            onChangeText={setQuery}
            placeholder="이름·연락처"
          />
          {data?.customers
            .filter((v) => matchesCustomer(v, query, false))
            .slice(0, 8)
            .map((v) => (
              <Pressable
                key={v.id}
                accessibilityRole="radio"
                accessibilityState={{ selected: v.id === customerId }}
                onPress={() => setCustomerId(v.id)}
                style={[
                  s.chip,
                  { backgroundColor: v.id === customerId ? c.peach : c.card },
                ]}
              >
                <Text style={s.text}>
                  {v.id === customerId ? "✓ " : ""}
                  {v.name} · {v.phone}
                </Text>
              </Pressable>
            ))}
        </>
      )}
      <Text style={s.heading}>시술·옵션</Text>
      {error && <Text style={{ color: c.redText }}>{error}</Text>}
      {!data ? (
        <Loading error={error} />
      ) : (
        Array.from(options.values())
          .filter((m) => !locked || ids.includes(m.id))
          .map((m) => (
            <Pressable
              key={m.id}
              disabled={locked}
              accessibilityRole="checkbox"
              accessibilityState={{
                checked: ids.includes(m.id),
                disabled: locked,
              }}
              onPress={() =>
                setIds((v) =>
                  v.includes(m.id)
                    ? v.filter((id) => id !== m.id)
                    : [...v, m.id],
                )
              }
              style={[
                s.card,
                {
                  padding: 14,
                  backgroundColor: ids.includes(m.id) ? c.peach : c.card,
                },
              ]}
            >
              <Text style={s.text}>
                {ids.includes(m.id) ? "✓ " : ""}
                {m.name}
              </Text>
              <Text style={s.muted}>{won(m.price)}</Text>
            </Pressable>
          ))
      )}
      <Text style={s.muted}>
        기존 시술을 유지하면 예약 당시 가격이 유지됩니다. 새로 추가하는 시술은
        현재 메뉴 가격으로 저장합니다.
      </Text>
      <Field label="예약 메모" multiline value={memo} onChangeText={setMemo} />
      <Field
        label="변경 사유 *"
        multiline
        value={reason}
        onChangeText={setReason}
      />
      <Button
        label={busy ? "저장 중…" : "변경사항 저장"}
        disabled={busy || !data}
        onPress={() =>
          run(
            () =>
              service.updateReservation(initial.id, {
                customerId,
                menuIds: ids,
                startsAt: parseLocalDateTime(startDay, startTime),
                endsAt: parseLocalDateTime(endDay, endTime),
                memo,
                reason,
                expectedVersion: initial.version,
              }),
            onClose,
          )
        }
      />
    </Sheet>
  );
}

export function FinancialActionSheet({
  detail,
  action,
  onClose,
}: {
  detail: ReservationDetail;
  action: ManagementAction;
  onClose: () => void;
}) {
  const { service } = useSalon();
  const { busy, run, closeWhenIdle } = useAction();
  const [reason, setReason] = useState("");
  const [amount, setAmount] = useState(
    String(
      action.type === "payment"
        ? action.payment.refundable_amount
        : detail.chargeAmount,
    ),
  );
  const [memo, setMemo] = useState(detail.settlement?.treatment_memo ?? "");
  const [payment, setPayment] = useState<PaymentMethod | "UNPAID" | "">("");
  const [remainder, setRemainder] = useState<RemainderMethod | "">("");
  const title =
    action.type === "lifecycle"
      ? action.state === "BOOKED"
        ? "예약 복구"
        : action.state === "NO_SHOW"
          ? "노쇼 처리"
          : "예약 취소"
      : action.type === "correct"
        ? "정산 정정"
        : action.type === "void-settlement"
          ? "정산 전체 취소"
          : action.kind === "REFUND"
            ? "부분·전액 환불"
            : "개별 결제 취소";
  const cashReturn = detail.payments
    .filter((p) => p.payment_method !== "VOUCHER")
    .reduce((n, p) => n + p.refundable_amount, 0);
  const voucherReturn = detail.payments
    .filter((p) => p.payment_method === "VOUCHER")
    .reduce((n, p) => n + p.refundable_amount, 0);
  const value = Number(amount);
  const available = detail.customer.voucher_balance + voucherReturn;
  const voucher = Math.min(available, Number.isFinite(value) ? value : 0);
  async function apply() {
    const id = detail.reservation.id;
    const sid = detail.settlement?.id;
    if (action.type === "lifecycle")
      await service.setReservationState(
        id,
        action.state,
        reason,
        detail.reservation.version,
      );
    else if (!sid) throw new Error("현재 정산을 다시 확인해 주세요.");
    else if (action.type === "void-settlement")
      await service.voidSettlement(id, sid, reason);
    else if (action.type === "payment")
      await service.reversePayment(
        id,
        action.payment.id,
        action.kind,
        action.kind === "PAYMENT_VOID"
          ? action.payment.refundable_amount
          : value,
        reason,
        sid,
      );
    else {
      if (!payment || (payment === "VOUCHER" && value > voucher && !remainder))
        throw new Error("정정 후 사용할 결제수단을 선택해 주세요.");
      await service.correctSettlement(id, sid, {
        amount: value,
        method: payment,
        memo,
        reason,
        split:
          payment === "VOUCHER" && remainder
            ? { remainderMethod: remainder }
            : undefined,
      });
    }
  }
  const confirm = () => {
    if (!reason.trim()) {
      Alert.alert("사유 입력", "처리 사유를 입력해 주세요.");
      return;
    }
    if (
      (action.type === "correct" ||
        (action.type === "payment" && action.kind === "REFUND")) &&
      (!amount.trim() || !Number.isSafeInteger(value) || value < 0)
    ) {
      Alert.alert("금액 확인", "처리할 금액을 원 단위 정수로 입력해 주세요.");
      return;
    }
    Alert.alert(
      title,
      `${detail.customer.name} 고객님의 예약에 ${title} 기록을 남깁니다. 아래 표시된 금액과 사유를 확인하셨나요?`,
      [
        { text: "돌아가기", style: "cancel" },
        {
          text: "확인 후 처리",
          style: "destructive",
          onPress: () => run(apply, onClose),
        },
      ],
    );
  };
  return (
    <Sheet title={title} busy={busy} onClose={() => closeWhenIdle(onClose)}>
      <Text style={s.heading}>{detail.customer.name} 고객님</Text>
      <Text style={s.muted}>
        {dateKey(new Date(detail.reservation.starts_at))} ·{" "}
        {timeLabel(detail.reservation.starts_at)} 예약
      </Text>
      {action.type === "payment" ? (
        <Card style={{ backgroundColor: c.rose }}>
          <Text style={s.text}>
            원 결제 · {methodLabel[action.payment.payment_method]}{" "}
            {won(action.payment.amount)}
          </Text>
          <Text style={s.text}>
            취소·환불 가능액 {won(action.payment.refundable_amount)}
          </Text>
          {action.kind === "REFUND" ? (
            <>
              <Field
                label="환불 금액 (원) *"
                value={amount}
                onChangeText={setAmount}
                keyboardType="number-pad"
              />
              <Text style={s.muted}>
                환불액만큼 청구 금액을 감액합니다. 기존 미수금은 유지합니다.
              </Text>
            </>
          ) : (
            <Text style={s.muted}>
              이 결제의 남은 전액을 취소하고 같은 금액을 미수로 전환합니다.
              금액권 결제라면 잔액도 복원됩니다.
            </Text>
          )}
        </Card>
      ) : action.type === "correct" ? (
        <>
          <Field
            label="정정 후 최종 청구 금액 (원) *"
            value={amount}
            onChangeText={setAmount}
            keyboardType="number-pad"
          />
          <Text style={s.heading}>정정 후 결제수단 선택</Text>
          <Chips
            options={(
              ["CARD", "CASH", "TRANSFER", "VOUCHER", "UNPAID"] as const
            ).map((value) => ({ value, label: methodLabel[value] }))}
            value={payment}
            onChange={setPayment}
          />
          {payment === "VOUCHER" && (
            <Card style={{ backgroundColor: c.sage }}>
              <Text style={s.text}>
                기존 차감 복원 후 사용 가능액 {won(available)}
              </Text>
              <Text style={s.text}>
                새 금액권 차감 {won(voucher)} · 차액{" "}
                {won(Math.max(0, value - voucher))}
              </Text>
              {value > voucher && (
                <Text style={s.text}>차액 결제수단 선택</Text>
              )}
              {value > voucher && (
                <Chips
                  options={(
                    ["CARD", "CASH", "TRANSFER", "UNPAID"] as const
                  ).map((value) => ({ value, label: methodLabel[value] }))}
                  value={remainder}
                  onChange={setRemainder}
                />
              )}
            </Card>
          )}
          <Field
            label="정정 후 시술 메모"
            multiline
            value={memo}
            onChangeText={setMemo}
          />
          <Text style={s.muted}>
            기존 정산을 전액 되돌리고 새 금액·수단으로 다시 정산합니다. 어느
            단계든 실패하면 기존 정산이 유지됩니다.
          </Text>
        </>
      ) : action.type === "lifecycle" && action.state === "BOOKED" ? (
        <Card>
          <Text style={s.text}>
            원래 시간으로 예약을 복구합니다. 다른 예약과 겹치면 복구되지
            않습니다.
          </Text>
        </Card>
      ) : (
        <Card style={{ backgroundColor: c.rose }}>
          <Text style={s.text}>
            반환할 카드·현금·이체 기록 {won(cashReturn)}
          </Text>
          <Text style={s.text}>복원할 금액권 {won(voucherReturn)}</Text>
          <Text style={s.text}>해제할 미수금 {won(detail.outstanding)}</Text>
          <Text style={s.muted}>
            {action.type === "void-settlement"
              ? "예약은 유지되고 정산대기로 돌아갑니다."
              : "결제된 예약은 정산도 전액 되돌립니다. 해당 시간은 새 예약에 사용할 수 있습니다."}
          </Text>
        </Card>
      )}
      <Field
        label="처리 사유 *"
        multiline
        value={reason}
        onChangeText={setReason}
        placeholder="예: 고객 요청, 결제수단 입력 오류"
      />
      <Text style={s.muted}>
        앱 내부 수납 기록을 처리합니다. 실제 카드 단말기 취소·환불 송금은 별도로
        진행해 주세요.
      </Text>
      <Button
        label={busy ? "처리 중…" : `${title} 확인`}
        danger
        disabled={
          busy ||
          (action.type === "correct" &&
            (!payment ||
              (payment === "VOUCHER" && value > voucher && !remainder)))
        }
        onPress={confirm}
      />
    </Sheet>
  );
}
