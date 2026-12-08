import { useCallback, useState } from "react";
import { Text, View } from "react-native";
import { useSalon } from "../AppProvider";
import { useResource } from "../useResource";
import { Button, Card, Header, Loading, Screen, s } from "../components/ui";
import { CustomerDetailSheet } from "../components/CustomerDetailSheet";
import { methodLabel, won } from "../format";
import { colors as c } from "../theme";

export default function ReportsScreen() {
  const { service } = useSalon();
  const [month, setMonth] = useState(
    () => new Date(new Date().getFullYear(), new Date().getMonth(), 1),
  );
  const [customerId, setCustomerId] = useState("");
  const year = month.getFullYear();
  const number = month.getMonth() + 1;
  const load = useCallback(
    () => service.monthlyReport(year, number),
    [service, year, number],
  );
  const { data, error } = useResource(load);
  const shift = (delta: number) =>
    setMonth((d) => new Date(d.getFullYear(), d.getMonth() + delta, 1));
  const max = Math.max(
    ...(data?.weeks.map((w) => Math.abs(w.amount)) ?? [0]),
    1,
  );
  return (
    <Screen>
      <Header title="월매출" subtitle="매일의 정성이 쌓여 만드는 기록" />
      <View style={s.between}>
        <Button
          label="‹ 이전"
          secondary
          disabled={year === 2000 && number === 1}
          onPress={() => shift(-1)}
        />
        <Text style={s.heading}>
          {year}년 {number}월
        </Text>
        <Button
          label="다음 ›"
          secondary
          disabled={year === 2100 && number === 12}
          onPress={() => shift(1)}
        />
      </View>
      {error && <Text style={{ color: c.redText }}>{error}</Text>}
      {!data ? (
        <Loading error={error} />
      ) : (
        <>
          <Card>
            <Text style={s.heading}>{number}월 총 확정 매출</Text>
            <Text style={[s.amount, { fontSize: 34 }]}>{won(data.total)}</Text>
            <View style={s.between}>
              <Text style={s.muted}>정산 확정 예약 {data.count}건</Text>
              <Text style={s.muted}>
                취소·환불·정정 차감 {won(data.deductions)}
              </Text>
            </View>
          </Card>
          <Text style={s.muted}>
            전액 결제가 완료된 날짜 기준입니다. 미수금을 다음 달에 전액 결제하면
            그 달의 확정 매출에 포함됩니다. 금액권 충전액은 제외됩니다. 확정
            매출의 취소·환불은 처리한 달에 차감합니다. 과거 매출보다 반환액이
            크면 음수로 표시될 수 있습니다.
          </Text>
          <View style={{ gap: 10 }}>
            {(["CARD", "CASH", "TRANSFER", "VOUCHER"] as const).map(
              (method) => (
                <Card
                  key={method}
                  style={{
                    padding: 16,
                  }}
                >
                  <View style={s.between}>
                    <Text style={s.text}>{methodLabel[method]}</Text>
                    <Text style={[s.amount, { fontSize: 20 }]}>
                      {won(
                        data.methods.find((m) => m.method === method)?.amount ??
                          0,
                      )}
                    </Text>
                  </View>
                </Card>
              ),
            )}
          </View>
          <Card style={{ backgroundColor: c.rose }}>
            <Text style={{ color: c.redText, fontWeight: "700" }}>
              당월 발생 미수금
            </Text>
            <Text style={[s.amount, { color: c.redText }]}>
              {won(data.incurred)}
            </Text>
            <Text style={s.muted}>
              이후 회수한 금액도 당월 발생 기록에는 유지됩니다. 전체 취소된
              정산의 발생액은 제외합니다.
            </Text>
          </Card>
          <Card>
            <Text style={s.heading}>주차별 확정 매출</Text>
            <Text style={s.muted}>
              1~7일 · 8~14일 · 15~21일 · 22~28일 · 29일~말일
            </Text>
            <View
              style={{
                height: 190,
                flexDirection: "row",
                alignItems: "flex-end",
                gap: 12,
              }}
            >
              {data.weeks.map((w) => (
                <View
                  key={w.week}
                  style={{ flex: 1, alignItems: "center", gap: 7 }}
                >
                  <Text
                    style={{
                      fontSize: 10,
                      color: c.muted,
                      fontVariant: ["tabular-nums"],
                    }}
                  >
                    {w.amount >= 10000
                      ? `${Math.round(w.amount / 1000) / 10}만`
                      : w.amount.toLocaleString()}
                  </Text>
                  <View
                    style={{
                      width: "80%",
                      height: Math.max((Math.abs(w.amount) / max) * 126, 3),
                      backgroundColor:
                        w.amount < 0 ? c.red : w.amount ? c.coral : c.border,
                      borderTopLeftRadius: 8,
                      borderTopRightRadius: 8,
                    }}
                  />
                  <Text style={s.muted}>{w.week}주</Text>
                </View>
              ))}
            </View>
          </Card>
          <Text style={s.heading}>
            현재 미수금 보유 고객 · {data.debtors.length}명
          </Text>
          <Text style={s.muted}>
            조회 월과 관계없이 아직 남아 있는 모든 미수금입니다.
          </Text>
          {data.debtors.length ? (
            data.debtors.map((customer) => (
              <Card key={customer.id} style={{ backgroundColor: c.rose }}>
                <View style={s.between}>
                  <View style={{ flex: 1, gap: 6 }}>
                    <Text style={s.heading}>{customer.name}</Text>
                    <Text style={{ color: c.redText, fontWeight: "700" }}>
                      {won(customer.unpaid_balance)}
                    </Text>
                  </View>
                  <Button
                    label="미수금 결제"
                    secondary
                    onPress={() => setCustomerId(customer.id)}
                  />
                </View>
              </Card>
            ))
          ) : (
            <Card>
              <Text style={s.muted}>남아 있는 미수금이 없습니다.</Text>
            </Card>
          )}
        </>
      )}
      {!!customerId && (
        <CustomerDetailSheet
          id={customerId}
          onClose={() => setCustomerId("")}
        />
      )}
    </Screen>
  );
}
