import { Alert } from "../alert";
import { useCallback, useState } from "react";
import { ScrollView, Text, View } from "react-native";
import type { TreatmentMenu } from "../../domain/models";
import type { ImportRow } from "../../application/menuImport";
import { pickMenuFile } from "../../infrastructure/import/pickMenuFile";
import { useSalon } from "../AppProvider";
import { useResource } from "../useResource";
import {
  Button,
  Card,
  Empty,
  Header,
  Loading,
  Screen,
  Sheet,
  s,
  useAction,
} from "../components/ui";
import { MenuForm } from "../components/forms";
import { won } from "../format";
import { colors as c } from "../theme";

export default function MenusScreen() {
  const { service } = useSalon();
  const load = useCallback(() => service.menus(), [service]);
  const { data, error } = useResource(load);
  const { busy, run, closeWhenIdle } = useAction();
  const [form, setForm] = useState<TreatmentMenu | "new">();
  const [preview, setPreview] = useState<{ name: string; rows: ImportRow[] }>();
  const [visible, setVisible] = useState(100);
  const errors = preview?.rows.filter((r) => r.errors.length).length ?? 0;
  const pick = () =>
    run(
      async () => {
        const current = await service.menus();
        const file = await pickMenuFile(current.map((m) => m.name));
        if (file) {
          setPreview(file);
          setVisible(100);
        }
      },
      undefined,
      () => {
        setPreview(undefined);
        return false;
      },
    );
  return (
    <Screen>
      <Header
        title="시술메뉴"
        subtitle={`등록된 시술 · ${data?.length ?? 0}개`}
      />
      <View style={s.row}>
        <View style={{ flex: 1 }}>
          <Button
            label={busy ? "처리 중…" : "엑셀 일괄 등록"}
            icon="document-text-outline"
            secondary
            disabled={busy}
            onPress={pick}
          />
        </View>
        <View style={{ flex: 1 }}>
          <Button label="직접 등록" icon="add" onPress={() => setForm("new")} />
        </View>
      </View>
      {error && <Text style={{ color: c.redText }}>{error}</Text>}
      {!data ? (
        <Loading error={error} />
      ) : !data.length ? (
        <Empty
          title="시술 메뉴를 준비해 볼까요?"
          description="직접 등록하거나 엑셀·CSV 파일에서 가져올 수 있어요."
        />
      ) : (
        data.map((menu) => (
          <Card key={menu.id}>
            <Text style={s.heading}>{menu.name}</Text>
            <Text style={s.amount}>{won(menu.price)}</Text>
            {!!menu.description && (
              <Text style={s.muted}>{menu.description}</Text>
            )}
            <View style={s.row}>
              <Button label="수정" secondary onPress={() => setForm(menu)} />
              <Button
                label="삭제"
                danger
                disabled={busy}
                onPress={() =>
                  Alert.alert(
                    "시술 메뉴 삭제",
                    "기존 예약과 매출 기록은 유지됩니다.",
                    [
                      { text: "취소", style: "cancel" },
                      {
                        text: "삭제",
                        style: "destructive",
                        onPress: () => run(() => service.archiveMenu(menu.id)),
                      },
                    ],
                  )
                }
              />
            </View>
          </Card>
        ))
      )}
      <Card>
        <Text style={s.heading}>엑셀·CSV 작성 안내</Text>
        <Text style={s.muted}>
          필수 열: 시술명 / 가격(원){"\n"}첫 번째 시트 · 최대 1,000행 · 5MB
          {"\n"}
          미리보기 오류를 모두 해결한 뒤 일괄 등록합니다.
        </Text>
      </Card>
      {form && (
        <MenuForm
          menu={form === "new" ? undefined : form}
          onClose={() => setForm(undefined)}
        />
      )}
      {preview && (
        <Sheet
          title="시술 메뉴 가져오기 · 미리보기"
          busy={busy}
          onClose={() => closeWhenIdle(() => setPreview(undefined))}
        >
          <Text style={s.heading}>{preview.name}</Text>
          <Text style={s.muted}>
            전체 {preview.rows.length}행 · 오류 {errors}행
          </Text>
          <ScrollView horizontal>
            <View>
              <View
                style={[
                  s.row,
                  { gap: 0, backgroundColor: c.peach, paddingVertical: 12 },
                ]}
              >
                {["행", "시술명", "가격"].map((v, i) => (
                  <Text
                    key={v}
                    style={{
                      width: [40, 180, 120][i],
                      fontWeight: "700",
                      color: c.text,
                      paddingHorizontal: 5,
                    }}
                  >
                    {v}
                  </Text>
                ))}
              </View>
              {preview.rows.slice(0, visible).map((row) => (
                <View
                  key={row.row}
                  style={{
                    backgroundColor: row.errors.length ? c.rose : c.card,
                    borderBottomWidth: 1,
                    borderColor: c.border,
                    paddingVertical: 12,
                  }}
                >
                  <View style={[s.row, { gap: 0 }]}>
                    {[
                      row.row,
                      row.name,
                      Number.isFinite(row.price) ? won(row.price) : "오류",
                    ].map((v, i) => (
                      <Text
                        key={i}
                        style={{
                          width: [40, 180, 120][i],
                          paddingHorizontal: 5,
                          color: c.text,
                          fontSize: 13,
                        }}
                      >
                        {v}
                      </Text>
                    ))}
                  </View>
                  {row.errors.length > 0 && (
                    <Text
                      style={{
                        color: c.redText,
                        fontSize: 12,
                        paddingTop: 8,
                        paddingHorizontal: 5,
                      }}
                    >
                      {row.errors.join(" · ")}
                    </Text>
                  )}
                </View>
              ))}
            </View>
          </ScrollView>
          {preview.rows.length > visible && (
            <Button
              label="다음 100행 보기"
              secondary
              onPress={() => setVisible((v) => v + 100)}
            />
          )}
          {errors > 0 && (
            <Text style={{ color: c.redText }}>
              파일을 수정하고 다시 선택해 주세요. 오류가 있는 동안은 등록되지
              않습니다.
            </Text>
          )}
          <Button
            label={
              busy ? "등록 중…" : `${preview.rows.length}개 시술 일괄 등록`
            }
            disabled={busy || errors > 0 || !preview.rows.length}
            onPress={() =>
              run(
                () => service.importMenus(preview.rows),
                () => setPreview(undefined),
              )
            }
          />
          <Button
            label="다른 파일 선택"
            secondary
            disabled={busy}
            onPress={pick}
          />
        </Sheet>
      )}
    </Screen>
  );
}
