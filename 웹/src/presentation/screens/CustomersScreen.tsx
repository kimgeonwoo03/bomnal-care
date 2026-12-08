import { useCallback, useState } from "react";
import { Pressable, Text, View } from "react-native";
import { useSalon } from "../AppProvider";
import { useResource } from "../useResource";
import {
  Button,
  Card,
  Chips,
  Empty,
  Field,
  Header,
  Loading,
  Screen,
  s,
} from "../components/ui";
import { CustomerForm } from "../components/forms";
import { CustomerDetailSheet } from "../components/CustomerDetailSheet";
import { BackupSheet } from "../components/BackupSheet";
import { won } from "../format";
import { colors as c } from "../theme";
import { matchesCustomer } from "../../domain/customerContact";

export default function CustomersScreen() {
  const { service } = useSalon();
  const load = useCallback(() => service.customers(), [service]);
  const { data, error } = useResource(load);
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<"all" | "unpaid" | "voucher">("all");
  const [create, setCreate] = useState(false);
  const [backup, setBackup] = useState(false);
  const [id, setId] = useState("");
  const filtered = data?.filter(
    (c) =>
      matchesCustomer(c, query) &&
      (filter === "all" ||
        (filter === "unpaid" ? c.unpaid_balance > 0 : c.voucher_balance > 0)),
  );
  return (
    <Screen>
      <Header
        title="고객·미수"
        subtitle={`우리 샵과 함께한 ${data?.length ?? 0}명의 고객`}
        action={
          <Button
            label="신규 등록"
            icon="add"
            onPress={() => setCreate(true)}
          />
        }
      />
      <Button
        label="데이터 백업·복원"
        secondary
        icon="save-outline"
        onPress={() => setBackup(true)}
      />
      <Field
        label="고객 검색"
        value={query}
        onChangeText={setQuery}
        placeholder="이름, 연락처, 메모, 태그"
      />
      <Chips
        options={[
          { value: "all", label: "전체" },
          { value: "unpaid", label: "미수금 보유" },
          { value: "voucher", label: "금액권 보유" },
        ]}
        value={filter}
        onChange={setFilter}
      />
      {error && <Text style={{ color: c.redText }}>{error}</Text>}
      {!data ? (
        <Loading error={error} />
      ) : !filtered?.length ? (
        <Empty
          title={
            data.length ? "검색된 고객이 없어요" : "첫 고객을 등록해 보세요"
          }
          description="고객별 시술 기록과 잔액을 한곳에서 관리해요."
        />
      ) : (
        filtered.map((customer) => (
          <Pressable
            key={customer.id}
            accessibilityRole="button"
            onPress={() => setId(customer.id)}
          >
            <Card>
              <View style={s.between}>
                <View style={{ flex: 1, gap: 5 }}>
                  <Text style={s.heading}>{customer.name}</Text>
                  <Text style={s.muted}>
                    {customer.phone || "연락처 미등록"}
                  </Text>
                </View>
                <Text style={{ color: c.coral, fontSize: 22 }}>›</Text>
              </View>
              {!!customer.memo && (
                <Text style={s.muted} numberOfLines={2}>
                  {customer.memo}
                </Text>
              )}
              <View style={[s.between, { flexWrap: "wrap" }]}>
                <Text style={{ color: c.greenText, fontSize: 14 }}>
                  금액권 {won(customer.voucher_balance)}
                </Text>
                <Text
                  style={{
                    color: customer.unpaid_balance ? c.redText : c.muted,
                    fontSize: 14,
                  }}
                >
                  미수 {won(customer.unpaid_balance)}
                </Text>
              </View>
            </Card>
          </Pressable>
        ))
      )}
      {create && <CustomerForm onClose={() => setCreate(false)} />}
      {!!id && <CustomerDetailSheet id={id} onClose={() => setId("")} />}
      {backup && <BackupSheet onClose={() => setBackup(false)} />}
    </Screen>
  );
}
