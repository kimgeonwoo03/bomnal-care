import { useCallback, useState } from "react";
import { randomUUID } from "expo-crypto";
import { Pressable, Text, View } from "react-native";
import type {
  Booking,
  PaymentMethod,
  RemainderMethod,
} from "../../domain/models";
import { useSalon } from "../AppProvider";
import { useResource } from "../useResource";
import { methodLabel, won } from "../format";
import { Button, Card, Chips, Field, Loading, Sheet, s, useAction } from "./ui";
import { colors as c } from "../theme";

export function SettlementForm({
  booking,
  onClose,
}: {
  booking: Booking;
  onClose: () => void;
}) {
  const { service } = useSalon();
  const load = useCallback(
    async () => ({
      menus: await service.menus(),
      detail: await service.settlementDetail(booking.id),
    }),
    [service, booking.id],
  );
  const { data, error } = useResource(load);
  const { busy, run, closeWhenIdle } = useAction();
  const [requestId] = useState(() => randomUUID());
  const collecting = booking.status === "UNPAID";
  const [payment, setPayment] = useState<PaymentMethod | "UNPAID">(
    collecting
      ? "CARD"
      : booking.voucher_first
        ? "VOUCHER"
        : (booking.remainder_payment_method ?? "CARD"),
  );
  const [remainder, setRemainder] = useState<RemainderMethod>(
    booking.remainder_payment_method ?? "CARD",
  );
  const [memo, setMemo] = useState("");
  const [extra, setExtra] = useState<string[]>([]);
  const [showExtra, setShowExtra] = useState(!booking.treatment_names);
  const [amount, setAmount] = useState(String(booking.outstanding));
  const balance =
    data?.detail.customer.voucher_balance ?? booking.voucher_balance;
  const total =
    (data?.detail.chargeAmount ?? booking.total_amount) +
    (data?.menus
      .filter((m) => extra.includes(m.id))
      .reduce((n, m) => n + m.price, 0) ?? 0);
  const outstanding = data?.detail.outstanding ?? booking.outstanding;
  const voucher =
    payment === "VOUCHER"
      ? collecting
        ? Number(amount)
        : Math.min(total, balance)
      : 0;
  const difference = total - voucher;
  const options = collecting
    ? (["CARD", "CASH", "TRANSFER", "VOUCHER"] as const)
    : (["CARD", "CASH", "TRANSFER", "VOUCHER", "UNPAID"] as const);
  return (
    <Sheet
      title={collecting ? "미수금 결제" : "시술 정산 및 결제"}
      busy={busy}
      onClose={() => closeWhenIdle(onClose)}
    >
      <View style={s.between}>
        <Text style={[s.heading, { flex: 1 }]}>
          {booking.customer_name} 고객님
        </Text>
        <Text style={s.muted}>금액권 {won(balance)}</Text>
      </View>
      {error && <Text style={{ color: c.redText }}>{error}</Text>}
      {!data ? (
        <Loading error={error} />
      ) : (
        <>
          <Card>
            {!data.detail.items.length && (
              <Text style={s.muted}>
                정산할 시술을 아래 목록에서 선택해 주세요.
              </Text>
            )}
            {data.detail.items.map((i) => (
              <View key={i.id} style={s.between}>
                <Text style={[s.text, { flex: 1 }]}>
                  {i.treatment_name_snapshot}
                </Text>
                <Text style={s.text}>
                  {won(i.unit_price_snapshot * i.quantity)}
                </Text>
              </View>
            ))}
            <Text style={s.amount}>
              {won(collecting ? outstanding : total)}
            </Text>
            <Text style={s.muted}>
              {collecting ? "남은 미수금" : "최종 시술 금액"}
            </Text>
          </Card>
          {collecting ? (
            <>
              <Field
                label="이번에 결제할 미수금 (원)"
                value={amount}
                onChangeText={setAmount}
                keyboardType="number-pad"
              />
              {!!data.detail.settlement?.treatment_memo && (
                <Text style={s.muted}>
                  시술 메모 · {data.detail.settlement.treatment_memo}
                </Text>
              )}
            </>
          ) : (
            <>
              <Button
                secondary
                label={showExtra ? "시술 목록 접기" : "시술·옵션 추가"}
                onPress={() => setShowExtra((v) => !v)}
              />
              {showExtra &&
                data.menus.map((m) => (
                  <Pressable
                    key={m.id}
                    accessibilityRole="checkbox"
                    accessibilityState={{ checked: extra.includes(m.id) }}
                    onPress={() =>
                      setExtra((v) =>
                        v.includes(m.id)
                          ? v.filter((id) => id !== m.id)
                          : [...v, m.id],
                      )
                    }
                  >
                    <Card
                      style={{
                        backgroundColor: extra.includes(m.id)
                          ? c.peach
                          : c.card,
                      }}
                    >
                      <Text style={s.text}>
                        {extra.includes(m.id) ? "✓ " : ""}
                        {m.name} · {won(m.price)}
                      </Text>
                    </Card>
                  </Pressable>
                ))}
              {showExtra && !data.menus.length && (
                <Text style={s.muted}>
                  시술메뉴 탭에서 메뉴를 등록한 후 정산해 주세요.
                </Text>
              )}
              <Field
                label="원장 시술 메모·홈케어 가이드"
                multiline
                value={memo}
                onChangeText={setMemo}
              />
            </>
          )}
          <Text style={s.heading}>결제수단 선택</Text>
          <Chips
            options={options.map((value) => ({
              value,
              label: methodLabel[value],
            }))}
            value={payment}
            onChange={setPayment}
          />
          {payment === "VOUCHER" && (
            <Card style={{ backgroundColor: c.sage }}>
              <View style={s.between}>
                <Text style={s.text}>
                  금액권 차감{collecting ? "" : " 예정"}
                </Text>
                <Text style={{ color: c.greenText, fontWeight: "700" }}>
                  {Number.isFinite(voucher) ? won(voucher) : "금액 확인 필요"}
                </Text>
              </View>
              <View style={s.between}>
                <Text style={s.muted}>차감 후 잔액</Text>
                <Text
                  style={[
                    s.amount,
                    { color: balance - voucher < 0 ? c.redText : c.greenText },
                  ]}
                >
                  {Number.isFinite(voucher) ? won(balance - voucher) : "—"}
                </Text>
              </View>
            </Card>
          )}
          {!collecting && payment === "VOUCHER" && difference > 0 && (
            <Card style={{ backgroundColor: c.peach }}>
              <Text style={s.heading}>
                금액권 초과 차액 · {won(difference)}
              </Text>
              <Text style={s.muted}>
                금액권 {won(voucher)}과 아래 차액을 한 번에 정산합니다.
              </Text>
              <Chips
                options={(["CARD", "CASH", "TRANSFER", "UNPAID"] as const).map(
                  (value) => ({ value, label: methodLabel[value] }),
                )}
                value={remainder}
                onChange={setRemainder}
              />
              {remainder === "UNPAID" && (
                <Text style={{ color: c.redText }}>
                  차액 {won(difference)}만 미수금으로 기록합니다.
                </Text>
              )}
            </Card>
          )}
          {payment === "UNPAID" && (
            <Text style={{ color: c.redText }}>
              전체 시술 금액이 고객의 미수금에 누적됩니다.
            </Text>
          )}
          <Text style={s.muted}>
            카드·현금·이체는 실제 수납한 결제수단을 기록합니다.
          </Text>
          <Button
            label={
              busy
                ? "처리 중…"
                : collecting
                  ? "미수금 결제 완료"
                  : payment === "VOUCHER" && difference > 0
                    ? "복합 정산 완료"
                    : payment === "UNPAID"
                      ? "미수로 기록"
                      : "정산 완료"
            }
            disabled={busy}
            onPress={() =>
              run(async () => {
                if (collecting) {
                  if (payment === "UNPAID")
                    throw new Error("결제수단을 선택해 주세요.");
                  await service.payReceivable(
                    booking.id,
                    Number(amount),
                    payment,
                    requestId,
                  );
                } else
                  await service.settle(
                    booking.id,
                    payment,
                    memo,
                    extra,
                    payment === "VOUCHER"
                      ? { remainderMethod: remainder }
                      : undefined,
                    requestId,
                  );
              }, onClose)
            }
          />
        </>
      )}
    </Sheet>
  );
}
