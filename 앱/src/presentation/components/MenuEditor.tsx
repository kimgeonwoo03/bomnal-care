import { useState } from "react";
import { View } from "react-native";
import type { TreatmentMenu } from "../../domain/models";
import { useSalon } from "../AppProvider";
import { Button, Field, Sheet, s, useAction } from "./ui";

export function MenuForm({
  menu,
  onClose,
}: {
  menu?: TreatmentMenu;
  onClose: () => void;
}) {
  const { service } = useSalon();
  const { busy, run, closeWhenIdle } = useAction();
  const [name, setName] = useState(menu?.name ?? "");
  const [price, setPrice] = useState(menu ? String(menu.price) : "");
  const [description, setDescription] = useState(menu?.description ?? "");
  const increment = (amount: number) =>
    setPrice(String(Math.max(0, (Number(price) || 0) + amount)));
  return (
    <Sheet
      title={menu ? "시술 메뉴 수정" : "시술 메뉴 등록"}
      busy={busy}
      onClose={() => closeWhenIdle(onClose)}
    >
      <Field
        label="시술명 *"
        value={name}
        onChangeText={setName}
        placeholder="시술명을 입력해 주세요"
      />
      <Field
        label="시술 가격 (원) *"
        value={price}
        onChangeText={setPrice}
        keyboardType="number-pad"
      />
      <View style={[s.row, { flexWrap: "wrap" }]}>
        {[10000, 30000, 50000].map((amount) => (
          <Button
            key={amount}
            secondary
            label={`+${amount / 10000}만`}
            onPress={() => increment(amount)}
          />
        ))}
        <Button secondary label="초기화" onPress={() => setPrice("0")} />
      </View>
      <Field
        label={`시술 메모 (선택) · ${description.length}/200`}
        multiline
        value={description}
        onChangeText={setDescription}
        maxLength={200}
      />
      <Button
        label={busy ? "저장 중…" : menu ? "변경사항 저장" : "시술 메뉴 등록"}
        disabled={busy}
        onPress={() =>
          run(async () => {
            if (!price.trim()) throw new Error("가격을 입력해 주세요.");
            await service.saveMenu({
              id: menu?.id,
              name,
              price: Number(price),
              description,
              category: menu?.category ?? "BASIC",
              duration_minutes: menu?.duration_minutes ?? 60,
            });
          }, onClose)
        }
      />
    </Sheet>
  );
}
