import { useState } from "react";
import { Text } from "react-native";
import type { Customer } from "../../domain/models";
import { DuplicatePhoneError, formatPhone } from "../../domain/customerContact";
import { useSalon } from "../AppProvider";
import { Button, Card, Field, Sheet, s, useAction } from "./ui";
export function CustomerForm({
  customer,
  onClose,
  onSaved,
}: {
  customer?: Customer;
  onClose: () => void;
  onSaved?: (id: string) => void;
}) {
  const { service } = useSalon();
  const { busy, run, closeWhenIdle } = useAction();
  const [name, setName] = useState(customer?.name ?? "");
  const [phone, setPhone] = useState(customer?.phone ?? "");
  const [memo, setMemo] = useState(customer?.memo ?? "");
  const [duplicates, setDuplicates] = useState<Customer[]>([]);
  const [tags, setTags] = useState(
    customer ? JSON.parse(customer.tags_json).join(", ") : "",
  );
  const save = (allowDuplicatePhone = false) =>
    run(
      async () => {
        const id = await service.saveCustomer({
          id: customer?.id,
          name,
          phone,
          memo,
          tags: tags.split(","),
          allowDuplicatePhone,
        });
        onSaved?.(id);
      },
      onClose,
      (error) => {
        if (error instanceof DuplicatePhoneError) {
          setDuplicates(error.customers);
          return true;
        }
        return false;
      },
    );
  return (
    <Sheet
      title={customer ? "고객 정보 수정" : "새 고객 등록"}
      busy={busy}
      onClose={() => closeWhenIdle(onClose)}
    >
      <Field
        label="고객명 *"
        value={name}
        onChangeText={setName}
        placeholder="이름을 입력해 주세요"
      />
      <Field
        label="연락처"
        keyboardType="phone-pad"
        value={phone}
        onBlur={() => setPhone(formatPhone(phone))}
        onChangeText={(value) => {
          setPhone(value);
          setDuplicates([]);
        }}
        placeholder="010-0000-0000"
      />
      {customer && (
        <Field
          label="태그 (쉼표로 구분)"
          value={tags}
          onChangeText={setTags}
          placeholder="단골, 민감성 피부"
        />
      )}
      <Field
        label="고객 메모"
        multiline
        value={memo}
        onChangeText={setMemo}
        placeholder="기억해 둘 취향이나 주의사항"
      />
      {!!duplicates.length && (
        <Card>
          <Text style={s.heading}>같은 연락처의 고객이 있어요</Text>
          {duplicates.map((match) => (
            <Text key={match.id} style={s.text}>
              {match.name} · {match.phone}
            </Text>
          ))}
          <Text style={s.muted}>
            기존 고객인지 확인해 주세요. 가족처럼 연락처를 공유하는 경우 별도
            고객으로 저장할 수 있습니다.
          </Text>
          {!customer &&
            onSaved &&
            duplicates.map((match) => (
              <Button
                key={match.id}
                label={`${match.name} 고객 선택`}
                secondary
                disabled={busy}
                onPress={() => {
                  onSaved(match.id);
                  onClose();
                }}
              />
            ))}
          <Button
            label="같은 연락처로 별도 저장"
            secondary
            disabled={busy}
            onPress={() => save(true)}
          />
        </Card>
      )}
      <Button
        label={busy ? "저장 중…" : "고객 저장"}
        disabled={busy}
        onPress={() => save()}
      />
    </Sheet>
  );
}
