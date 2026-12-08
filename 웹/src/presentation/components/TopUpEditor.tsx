import { useState } from "react";
import { randomUUID } from "expo-crypto";
import { Text } from "react-native";
import type { Customer, PaymentMethod } from "../../domain/models";
import { useSalon } from "../AppProvider";
import { Button, Card, Chips, Field, Sheet, s, useAction } from "./ui";
import { won, methodLabel } from "../format";
import { colors as c } from "../theme";
const paymentOptions: { value: PaymentMethod; label: string }[] =
  Object.entries(methodLabel)
    .filter(([v]) => v !== "UNPAID")
    .map(([value, label]) => ({ value: value as PaymentMethod, label }));
export function TopUpForm({
  customer,
  onClose,
}: {
  customer: Customer;
  onClose: () => void;
}) {
  const { service } = useSalon();
  const { busy, run, closeWhenIdle } = useAction();
  const [requestId] = useState(() => randomUUID());
  const [amount, setAmount] = useState("");
  const [payment, setPayment] = useState<PaymentMethod>("CARD");
  return (
    <Sheet
      title={`${customer.name} · 금액권 충전`}
      busy={busy}
      onClose={() => closeWhenIdle(onClose)}
    >
      <Card style={{ backgroundColor: c.sage }}>
        <Text style={s.muted}>현재 잔액</Text>
        <Text style={s.amount}>{won(customer.voucher_balance)}</Text>
      </Card>
      <Field
        label="충전 금액 (원)"
        value={amount}
        onChangeText={setAmount}
        keyboardType="number-pad"
        placeholder="100000"
      />
      <Text style={s.label}>충전 결제수단</Text>
      <Chips
        options={paymentOptions.filter((p) => p.value !== "VOUCHER")}
        value={payment}
        onChange={setPayment}
      />
      <Text style={s.muted}>충전액은 시술 매출과 분리해 기록합니다.</Text>
      <Button
        label={busy ? "충전 중…" : "금액권 충전"}
        disabled={busy}
        onPress={() =>
          run(
            () =>
              service.topUp(customer.id, Number(amount), payment, requestId),
            onClose,
          )
        }
      />
    </Sheet>
  );
}
