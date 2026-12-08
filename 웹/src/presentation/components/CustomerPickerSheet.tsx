import { useCallback, useState } from "react";
import { Pressable, Text } from "react-native";
import { matchesCustomer } from "../../domain/customerContact";
import { useSalon } from "../AppProvider";
import { useResource } from "../useResource";
import { Button, Card, Field, Loading, Sheet, s } from "./ui";
import { CustomerForm } from "./CustomerEditor";

export function CustomerPickerSheet({
  selectedId,
  onSelect,
  onClose,
}: {
  selectedId: string;
  onSelect: (id: string) => void;
  onClose: () => void;
}) {
  const { service } = useSalon();
  const load = useCallback(() => service.customers(), [service]);
  const { data, error } = useResource(load);
  const [query, setQuery] = useState("");
  const [limit, setLimit] = useState(50);
  const [creating, setCreating] = useState(false);
  const filtered =
    data?.filter((customer) => matchesCustomer(customer, query, false)) ?? [];
  return (
    <Sheet title="고객 선택" onClose={onClose}>
      <Field
        label="고객 검색"
        placeholder="이름 또는 연락처"
        value={query}
        onChangeText={(value) => {
          setQuery(value);
          setLimit(50);
        }}
      />
      <Button
        secondary
        label="신규 고객 등록"
        onPress={() => setCreating(true)}
      />
      {!data ? (
        <Loading error={error} />
      ) : (
        <>
          <Text style={s.heading}>고객 목록 · {filtered.length}명</Text>
          {!filtered.length && (
            <Text style={s.muted}>
              {query.trim()
                ? "검색 결과가 없습니다."
                : "등록된 고객이 없습니다."}
            </Text>
          )}
          {filtered.slice(0, limit).map((customer) => (
            <Pressable
              key={customer.id}
              accessibilityRole="radio"
              accessibilityState={{ selected: selectedId === customer.id }}
              onPress={() => onSelect(customer.id)}
            >
              <Card>
                <Text style={s.heading}>
                  {selectedId === customer.id ? "✓ " : ""}
                  {customer.name}
                </Text>
                <Text style={s.muted}>{customer.phone || "연락처 미등록"}</Text>
              </Card>
            </Pressable>
          ))}
          {filtered.length > limit && (
            <Button
              secondary
              label="고객 더 보기"
              onPress={() => setLimit((value) => value + 50)}
            />
          )}
        </>
      )}
      {creating && (
        <CustomerForm onSaved={onSelect} onClose={() => setCreating(false)} />
      )}
    </Sheet>
  );
}
