import { Alert } from "../alert";
import { useCallback, useState } from "react";
import { Text } from "react-native";
import type { BackupPreview } from "../../domain/backup";
import {
  pickBackupFile,
  readLocalBackup,
  saveBackupFile,
  shareBackupFile,
} from "../../infrastructure/backup/backupFiles";
import { useSalon } from "../AppProvider";
import { useResource } from "../useResource";
import { won } from "../format";
import { colors as c } from "../theme";
import { Button, Card, Sheet, s, useAction } from "./ui";

function stamp(value: string) {
  return new Date(value).toLocaleString("ko-KR");
}
function lastBackup(
  value?: string,
): { createdAt: string; fileName: string } | null {
  try {
    const result = JSON.parse(value ?? "null");
    return result &&
      typeof result.createdAt === "string" &&
      typeof result.fileName === "string"
      ? result
      : null;
  } catch {
    return null;
  }
}
export function BackupSheet({ onClose }: { onClose: () => void }) {
  const { backup, finishRestore } = useSalon();
  const load = useCallback(() => backup.settings(), [backup]);
  const { data, error } = useResource(load);
  const { busy, run, closeWhenIdle } = useAction();
  const [selected, setSelected] = useState<{
    name: string;
    text: string;
    preview: BackupPreview;
  } | null>(null);
  const [createdUri, setCreatedUri] = useState<string | null>(null);
  const last = lastBackup(data?.last_backup);
  const select = (local?: string) =>
    run(
      async () => {
        const file = local
          ? await readLocalBackup(local)
          : await pickBackupFile();
        if (file) {
          setSelected(null);
          setSelected({ ...file, preview: await backup.inspect(file.text) });
        }
      },
      undefined,
      () => {
        setSelected(null);
        return false;
      },
    );
  const restore = () => {
    if (!selected) return;
    Alert.alert(
      "전체 데이터 복원",
      `${stamp(selected.preview.snapshot.createdAt)} 백업으로 현재 고객·예약·잔액·매출 전체를 교체합니다. 현재 데이터는 복원 직전에 자동 백업합니다. 계속할까요?`,
      [
        { text: "돌아가기", style: "cancel" },
        {
          text: "현재 데이터 교체",
          style: "destructive",
          onPress: () =>
            run(
              async () => {
                await backup.restore(selected.text, (text, snapshot) =>
                  saveBackupFile(text, snapshot, true),
                );
              },
              () => {
                Alert.alert(
                  "복원 완료",
                  "백업 데이터로 복원했습니다. 복원 전 데이터는 데이터 백업·복원 화면에서 다시 선택하거나 내보낼 수 있습니다.",
                );
                finishRestore();
              },
            ),
        },
      ],
    );
  };
  return (
    <Sheet
      title="데이터 백업·복원"
      busy={busy}
      onClose={() => closeWhenIdle(onClose)}
    >
      <Text style={s.muted}>
        고객·시술·예약·금액권·미수금·결제·매출과 변경 이력을 하나의 파일로
        보관합니다.
      </Text>
      {error && <Text style={{ color: c.redText }}>{error}</Text>}
      <Card style={{ backgroundColor: c.peach }}>
        <Text style={s.heading}>마지막 백업 생성</Text>
        <Text style={s.text}>
          {last ? stamp(last.createdAt) : "아직 생성한 백업이 없습니다."}
        </Text>
        {data?.last_restore && (
          <Text style={s.muted}>마지막 복원 {stamp(data.last_restore)}</Text>
        )}
        <Text style={s.muted}>
          백업은 먼저 앱 내부에 생성됩니다. 앱 삭제·기기 교체에 대비하려면
          반드시 파일 앱 등 앱 밖의 안전한 위치로 내보내 주세요.
        </Text>
        <Button
          label={busy ? "처리 중…" : "새 백업 생성"}
          disabled={busy}
          onPress={() =>
            run(async () => {
              const result = await backup.create();
              const uri = await saveBackupFile(result.text, result.snapshot);
              await backup.recordCreated(result.snapshot.createdAt, uri);
              setCreatedUri(uri);
            })
          }
        />
        {(createdUri || last?.fileName) && (
          <Button
            label="마지막 백업 파일 내보내기"
            secondary
            disabled={busy}
            onPress={() =>
              run(async () => {
                const uri = createdUri ?? last!.fileName;
                await readLocalBackup(uri);
                await shareBackupFile(uri);
              })
            }
          />
        )}
      </Card>
      <Card>
        <Text style={s.heading}>파일에서 복원</Text>
        <Text style={s.muted}>
          새 휴대폰에 앱을 설치한 뒤 저장해 둔 .json 파일을 선택하세요. 현재
          데이터와 합치지 않고 전체 교체합니다.
        </Text>
        <Button
          label="복원할 백업 파일 선택"
          secondary
          disabled={busy}
          onPress={() => select()}
        />
        {selected && (
          <>
            <Text style={s.text}>{selected.name}</Text>
            <Text style={s.muted}>
              백업 생성 {stamp(selected.preview.snapshot.createdAt)}
            </Text>
            <Text style={s.text}>
              고객 {selected.preview.customers}명 · 예약{" "}
              {selected.preview.reservations}건
            </Text>
            <Text style={s.text}>
              금액권 잔액 {won(selected.preview.voucherBalance)} · 미수금{" "}
              {won(selected.preview.unpaidBalance)}
            </Text>
            <Text style={{ color: c.greenText }}>
              파일 무결성·연결·잔액 검증 완료
            </Text>
            <Button
              label="이 백업으로 전체 복원"
              danger
              disabled={busy}
              onPress={restore}
            />
            <Button
              label="선택 해제"
              secondary
              disabled={busy}
              onPress={() => setSelected(null)}
            />
          </>
        )}
      </Card>
      {data?.recovery_file && (
        <Card>
          <Text style={s.heading}>직전 복원 전 자동백업</Text>
          <Text style={s.muted}>
            복원하기 직전의 데이터로 되돌릴 때 사용하세요.
          </Text>
          <Button
            label="복원 전 데이터 선택"
            secondary
            disabled={busy}
            onPress={() => select(data.recovery_file)}
          />
          <Button
            label="자동백업 파일 내보내기"
            secondary
            disabled={busy}
            onPress={() =>
              run(async () => {
                await readLocalBackup(data.recovery_file);
                await shareBackupFile(data.recovery_file);
              })
            }
          />
        </Card>
      )}
      <Text style={s.muted}>
        백업 파일에는 고객 연락처와 거래 정보가 포함되며 암호화되지 않습니다.
        접근할 수 있는 사람과 저장 위치를 확인해 주세요. 앱은 백업을 서버에
        전송하지 않습니다.
      </Text>
    </Sheet>
  );
}
