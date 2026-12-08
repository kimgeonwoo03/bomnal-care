import { useCallback, useState } from "react";
import { Text, View } from "react-native";
import type { Booking } from "../../domain/models";
import { useSalon } from "../AppProvider";
import { useResource } from "../useResource";
import { Button, Card, Chips, Loading, Sheet, s } from "./ui";
import { BookingCard } from "./BookingCard";
import { CustomerForm, SettlementForm, TopUpForm } from "./forms";
import { dayLabel, timeLabel, methodLabel, won } from "../format";
import { colors as c } from "../theme";
import { ReservationDetailSheet } from "./ReservationDetailSheet";
import { voucherLots, type VoucherLot } from "../../application/voucherLots";
import { VoucherReturnSheet } from "./VoucherReturnSheet";

export function CustomerDetailSheet({
  id,
  onClose,
}: {
  id: string;
  onClose: () => void;
}) {
  const { service } = useSalon();
  const load = useCallback(() => service.customerDetail(id), [service, id]);
  const { data, error } = useResource(load);
  const [edit, setEdit] = useState(false);
  const [topUp, setTopUp] = useState(false);
  const [returnLot, setReturnLot] = useState<VoucherLot | null>(null);
  const [booking, setBooking] = useState<Booking>();
  const [detailId, setDetailId] = useState<string | null>(null);
  const [tab, setTab] = useState<"history" | "ledger">("history");
  const lots = data ? voucherLots(data) : [];
  return (
    <Sheet title="고객 상세" onClose={onClose}>
      {error && <Text style={{ color: c.redText }}>{error}</Text>}
      {!data ? (
        <Loading error={error} />
      ) : (
        <>
          <View style={s.between}>
            <View style={{ flex: 1 }}>
              <Text style={s.title}>{data.customer.name}</Text>
              <Text style={s.muted}>
                {data.customer.phone || "연락처 미등록"}
              </Text>
            </View>
            <Button label="수정" secondary onPress={() => setEdit(true)} />
          </View>
          <View style={[s.row, { flexWrap: "wrap" }]}>
            {(JSON.parse(data.customer.tags_json) as string[]).map((t) => (
              <Text
                key={t}
                style={{
                  backgroundColor: c.peach,
                  color: c.muted,
                  paddingHorizontal: 12,
                  paddingVertical: 7,
                  borderRadius: 99,
                }}
              >
                #{t}
              </Text>
            ))}
          </View>
          {!!data.customer.memo && (
            <Card>
              <Text style={s.text}>{data.customer.memo}</Text>
            </Card>
          )}
          <View style={{ gap: 12 }}>
            <Card style={{ backgroundColor: c.sage }}>
              <Text style={s.muted}>보유 금액권</Text>
              <Text style={[s.amount, { color: c.greenText }]}>
                {won(data.customer.voucher_balance)}
              </Text>
              <Button
                label="금액권 충전"
                secondary
                onPress={() => setTopUp(true)}
              />
              <Button
                label="충전 취소·잔액 환불"
                secondary
                onPress={() => setTab("ledger")}
              />
            </Card>
            <Card style={{ backgroundColor: c.rose }}>
              <Text style={s.muted}>현재 남은 미수금</Text>
              <Text style={[s.amount, { color: c.redText }]}>
                {won(data.customer.unpaid_balance)}
              </Text>
              <Text style={s.muted}>
                아래 시술 이력에서 미수금 결제를 진행할 수 있어요.
              </Text>
            </Card>
          </View>
          <Chips
            options={[
              { value: "history", label: "예약·시술 이력" },
              { value: "ledger", label: "금액권 원장" },
            ]}
            value={tab}
            onChange={setTab}
          />
          {tab === "history" ? (
            data.bookings.length ? (
              data.bookings.map((b) => (
                <BookingCard
                  key={b.id}
                  booking={b}
                  showDay
                  onSettle={() => setBooking(b)}
                  onView={() => setDetailId(b.id)}
                />
              ))
            ) : (
              <Text style={s.muted}>등록된 예약이 없습니다.</Text>
            )
          ) : data.ledger.length ? (
            data.ledger.map((l) => {
              const lot = lots.find((v) => v.topUp.id === l.id);
              const returned = data.voucherReturns.find(
                (v) => v.id === l.return_id,
              );
              const origin = lots.find(
                (v) => v.topUp.id === returned?.original_ledger_id,
              );
              const positive =
                l.entry_type === "TOP_UP" || l.entry_type === "REFUND";
              return (
                <Card key={l.id}>
                  <View style={s.between}>
                    <Text style={s.heading}>
                      {l.entry_type === "TOP_UP"
                        ? "금액권 충전"
                        : l.entry_type === "REFUND"
                          ? "금액권 복원"
                          : l.entry_type === "TOP_UP_VOID"
                            ? "금액권 충전 취소"
                            : l.entry_type === "TOP_UP_REFUND"
                              ? "금액권 잔액 환불"
                              : "금액권 차감"}
                    </Text>
                    <Text
                      style={{
                        fontWeight: "700",
                        color: positive ? c.greenText : c.redText,
                        fontVariant: ["tabular-nums"],
                      }}
                    >
                      {positive ? "+" : "−"}
                      {won(l.amount)}
                    </Text>
                  </View>
                  <Text style={s.muted}>
                    {dayLabel(l.occurred_at)} {timeLabel(l.occurred_at)} ·{" "}
                    {l.top_up_payment_method
                      ? methodLabel[l.top_up_payment_method]
                      : l.memo}
                  </Text>
                  <Text style={s.text}>
                    거래 후 잔액 {won(l.balance_after)}
                  </Text>
                  {lot && (
                    <>
                      <Text style={s.muted}>
                        이 충전의 남은 금액 {won(lot.remaining)} · 반환 누적{" "}
                        {won(lot.returned)}
                      </Text>
                      {lot.remaining > 0 && (
                        <Button
                          label={
                            lot.canVoid ? "충전 취소·환불" : "남은 금액 환불"
                          }
                          secondary
                          onPress={() => setReturnLot(lot)}
                        />
                      )}
                    </>
                  )}
                  {returned && (
                    <Text style={s.muted}>
                      반환 수단 {methodLabel[returned.refund_payment_method]} ·
                      {origin && (
                        <>
                          원 충전 {dayLabel(origin.topUp.occurred_at)}{" "}
                          {timeLabel(origin.topUp.occurred_at)} ·{" "}
                          {won(origin.topUp.amount)}{" "}
                        </>
                      )}
                      · 사유: {returned.reason}
                    </Text>
                  )}
                </Card>
              );
            })
          ) : (
            <Text style={s.muted}>금액권 거래가 없습니다.</Text>
          )}
          {edit && (
            <CustomerForm
              customer={data.customer}
              onClose={() => setEdit(false)}
            />
          )}
          {topUp && (
            <TopUpForm
              customer={data.customer}
              onClose={() => setTopUp(false)}
            />
          )}
          {returnLot && (
            <VoucherReturnSheet
              customer={data.customer}
              lot={returnLot}
              onClose={() => setReturnLot(null)}
            />
          )}
        </>
      )}
      {booking && (
        <SettlementForm
          booking={booking}
          onClose={() => setBooking(undefined)}
        />
      )}
      {detailId && (
        <ReservationDetailSheet
          id={detailId}
          onClose={() => setDetailId(null)}
        />
      )}
    </Sheet>
  );
}
