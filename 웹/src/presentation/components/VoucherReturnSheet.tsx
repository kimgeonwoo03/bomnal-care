import { Alert } from "../alert";
import { useState } from "react";
import { Text } from "react-native";
import type { Customer, VoucherReturn } from "../../domain/models";
import type { VoucherLot } from "../../application/voucherLots";
import { useSalon } from "../AppProvider";
import { methodLabel, won, dayLabel } from "../format";
import { colors as c } from "../theme";
import { Button, Card, Chips, Field, Sheet, s, useAction } from "./ui";

export function VoucherReturnSheet({
  customer,
  lot,
  onClose,
}: {
  customer: Customer;
  lot: VoucherLot;
  onClose: () => void;
}) {
  const { service } = useSalon();
  const { busy, run, closeWhenIdle } = useAction();
  const [kind, setKind] = useState<VoucherReturn["kind"]>(
    lot.canVoid ? "TOP_UP_VOID" : "TOP_UP_REFUND",
  );
  const [amount, setAmount] = useState(String(lot.remaining));
  const [method, setMethod] = useState<VoucherReturn["refund_payment_method"]>(
    lot.topUp.top_up_payment_method as VoucherReturn["refund_payment_method"],
  );
  const [reason, setReason] = useState("");
  const value = kind === "TOP_UP_VOID" ? lot.topUp.amount : Number(amount);
  const refundMethod =
    kind === "TOP_UP_VOID"
      ? (lot.topUp
          .top_up_payment_method as VoucherReturn["refund_payment_method"])
      : method;
  const title = kind === "TOP_UP_VOID" ? "충전 취소" : "금액권 잔액 환불";
  const confirm = () => {
    if (
      !reason.trim() ||
      !amount.trim() ||
      !Number.isSafeInteger(value) ||
      value <= 0 ||
      value > lot.remaining
    ) {
      Alert.alert(
        "입력 확인",
        "처리 사유와 환불 가능한 범위의 금액을 입력해 주세요.",
      );
      return;
    }
    Alert.alert(
      title,
      `${customer.name} 고객님께 ${methodLabel[refundMethod]} ${won(value)} 반환을 기록합니다. 처리 후 총 금액권 잔액은 ${won(customer.voucher_balance - value)}입니다.`,
      [
        { text: "돌아가기", style: "cancel" },
        {
          text: "확인 후 처리",
          style: "destructive",
          onPress: () =>
            run(
              () =>
                service.returnVoucher(
                  customer.id,
                  lot.topUp.id,
                  kind,
                  value,
                  refundMethod,
                  reason,
                  lot.remaining,
                ),
              onClose,
            ),
        },
      ],
    );
  };
  return (
    <Sheet
      title="금액권 충전 취소·환불"
      busy={busy}
      onClose={() => closeWhenIdle(onClose)}
    >
      <Text style={s.heading}>{customer.name} 고객님</Text>
      <Card style={{ backgroundColor: c.sage }}>
        <Text style={s.text}>
          {dayLabel(lot.topUp.occurred_at)} 충전 {won(lot.topUp.amount)}
        </Text>
        <Text style={s.amount}>환불 가능 {won(lot.remaining)}</Text>
        <Text style={s.muted}>기존 취소·환불 누적 {won(lot.returned)}</Text>
      </Card>
      {lot.canVoid ? (
        <Chips
          options={[
            { value: "TOP_UP_VOID", label: "미사용 충전 취소" },
            { value: "TOP_UP_REFUND", label: "일부·전액 환불" },
          ]}
          value={kind}
          onChange={setKind}
        />
      ) : (
        <Text style={s.muted}>
          사용·반환 이력이 있는 충전은 남은 잔액을 환불할 수 있습니다.
        </Text>
      )}
      {kind === "TOP_UP_REFUND" ? (
        <>
          <Field
            label="환불 금액 (원)"
            keyboardType="number-pad"
            value={amount}
            onChangeText={setAmount}
          />
          <Text style={s.label}>반환 수단</Text>
          <Chips
            options={(["CARD", "CASH", "TRANSFER"] as const).map((value) => ({
              value,
              label: methodLabel[value],
            }))}
            value={method}
            onChange={setMethod}
          />
        </>
      ) : (
        <Text style={s.text}>
          원 결제수단 {methodLabel[refundMethod]}로 충전액 전액 {won(value)}을
          취소합니다.
        </Text>
      )}
      <Field
        label="처리 사유 *"
        multiline
        value={reason}
        onChangeText={setReason}
        placeholder="예: 충전 금액 입력 오류, 고객 요청"
      />
      <Text style={s.muted}>
        먼저 충전한 금액부터 사용한 것으로 계산합니다. 잔액은 입력한 금액만큼
        차감되고 원 거래·반환 이력이 남습니다. 실제 카드 취소·환불 송금은 별도로
        진행해 주세요.
      </Text>
      <Button
        label={busy ? "처리 중…" : `${title} 확인`}
        danger
        disabled={busy}
        onPress={confirm}
      />
    </Sheet>
  );
}
