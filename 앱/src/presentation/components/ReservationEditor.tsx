import { useCallback, useState } from "react";
import { Switch, Text, View } from "react-native";
import type { RemainderMethod } from "../../domain/models";
import { useSalon } from "../AppProvider";
import { useResource } from "../useResource";
import { methodLabel, parseLocalDateTime, won } from "../format";
import { Button, Card, Chips, Field, Loading, Sheet, s, useAction } from "./ui";
import { CustomerPickerSheet } from "./CustomerPickerSheet";
import { colors as c } from "../theme";
import { reservationTiming } from "../reservationTiming";
import { spinnerTimeLabel } from "../timeSpinner";
import { TimeSpinnerField } from "./TimeSpinnerField";

export function ReservationForm({
  date,
  onClose,
}: {
  date: string;
  onClose: () => void;
}) {
  const { service } = useSalon();
  const load = useCallback(() => service.customers(), [service]);
  const { data, error } = useResource(load);
  const { busy, run, closeWhenIdle } = useAction();
  const [customerId, setCustomerId] = useState("");
  const [choosingCustomer, setChoosingCustomer] = useState(false);
  const [day, setDay] = useState(date);
  const [start, setStart] = useState("10:00");
  const [endOverride, setEndOverride] = useState<string | null>(null);
  const [memo, setMemo] = useState("");
  const [voucherFirst, setVoucherFirst] = useState(false);
  const [remainder, setRemainder] = useState<RemainderMethod>("CARD");
  const customer = data?.find((c) => c.id === customerId);
  const [hour, minute] = start.split(":").map(Number);
  const recommendedEnd = Math.min(hour * 60 + minute + 90, 23 * 60 + 55);
  const endTime =
    endOverride ??
    spinnerTimeLabel(Math.floor(recommendedEnd / 60), recommendedEnd % 60);
  const { startAt, endAt, end, duration } = reservationTiming(
    day,
    start,
    90,
    endTime,
    false,
  );
  const check = useCallback(
    () =>
      startAt && endAt && duration > 0
        ? service.availability(startAt, endAt)
        : Promise.resolve(false),
    [service, startAt, endAt, duration],
  );
  const availability = useResource(check);
  return (
    <Sheet
      title="새 예약 등록"
      busy={busy}
      onClose={() => closeWhenIdle(onClose)}
    >
      {!data ? (
        <Loading error={error} />
      ) : (
        <>
          <Field
            label="예약 날짜 *"
            value={day}
            onChangeText={setDay}
            placeholder="YYYY-MM-DD"
          />
          <Text style={s.heading}>고객</Text>
          <Button
            secondary
            label={customer ? "고객 변경" : "고객 선택하기"}
            disabled={busy}
            onPress={() => setChoosingCustomer(true)}
          />
          {customer && (
            <Card>
              <Text style={s.heading}>{customer.name} 고객님</Text>
              <Text style={s.muted}>{customer.phone || "연락처 미등록"}</Text>
              <Text style={s.muted}>
                보유 금액권 {won(customer.voucher_balance)}
              </Text>
            </Card>
          )}
          <Text style={s.heading}>시작·종료 시간 선택</Text>
          <View style={s.row}>
            <View style={{ flex: 1 }}>
              <TimeSpinnerField
                label="시작 시간"
                value={start}
                onChange={setStart}
                disabled={busy}
              />
            </View>
            <View style={{ flex: 1 }}>
              <TimeSpinnerField
                label="종료 시간"
                value={end}
                onChange={setEndOverride}
                disabled={busy}
              />
            </View>
          </View>
          <Card
            style={{ backgroundColor: availability.data ? c.sage : c.butter }}
          >
            <Text style={s.text}>
              {start} ~ {end}
            </Text>
            <Text style={s.muted}>
              {duration <= 0
                ? "종료 시간은 시작 시간보다 늦게 선택해 주세요."
                : availability.error
                  ? "시간 중복을 확인하지 못했습니다."
                  : availability.data === undefined
                    ? "시간 중복 확인 중…"
                    : availability.data
                      ? "다른 예약과 겹치지 않습니다."
                      : "예약 날짜와 다른 예약의 시간을 확인해 주세요."}
            </Text>
          </Card>
          <Text style={s.heading}>결제 예정 수단</Text>
          <Card>
            <View style={s.between}>
              <Text style={[s.text, { flex: 1 }]}>보유 금액권 우선 사용</Text>
              <Switch
                accessibilityLabel="보유 금액권 우선 사용"
                value={voucherFirst}
                onValueChange={setVoucherFirst}
                trackColor={{ true: c.green, false: c.border }}
              />
            </View>
            <Chips
              options={(["CARD", "CASH", "TRANSFER", "UNPAID"] as const).map(
                (value) => ({ value, label: methodLabel[value] }),
              )}
              value={remainder}
              onChange={setRemainder}
            />
          </Card>
          <Field
            label="특이사항·고객 요청 메모"
            value={memo}
            onChangeText={setMemo}
            multiline
          />
          <Button
            label={busy ? "등록 중…" : "예약 등록 완료"}
            disabled={busy || !customerId}
            onPress={() =>
              run(
                () =>
                  service.createReservation({
                    customerId,
                    menuIds: [],
                    startsAt: parseLocalDateTime(day, start),
                    endsAt: endAt || "invalid",
                    memo,
                    voucherFirst,
                    remainderMethod: remainder,
                  }),
                onClose,
              )
            }
          />
        </>
      )}
      {choosingCustomer && (
        <CustomerPickerSheet
          selectedId={customerId}
          onSelect={(id) => {
            setCustomerId(id);
            setChoosingCustomer(false);
          }}
          onClose={() => setChoosingCustomer(false)}
        />
      )}
    </Sheet>
  );
}
