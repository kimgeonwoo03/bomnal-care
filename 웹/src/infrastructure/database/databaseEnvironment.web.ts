let release: (() => void) | undefined;

export async function prepareDatabase() {
  if (
    !globalThis.crossOriginIsolated ||
    typeof SharedArrayBuffer === "undefined"
  )
    throw new Error(
      "브라우저 저장소를 준비하지 못했습니다. 새 창에서 사이트를 다시 열어 주세요.",
    );
  if (!navigator.storage?.getDirectory || !navigator.locks)
    throw new Error(
      "이 브라우저에서는 로컬 저장소를 지원하지 않습니다. 최신 Chrome 또는 Edge에서 열어 주세요.",
    );
  await new Promise<void>((resolve, reject) => {
    void navigator.locks
      .request("bomnal-salon-database", { ifAvailable: true }, async (lock) => {
        if (!lock) {
          reject(
            new Error(
              "다른 탭에서 이 사이트를 사용 중입니다. 다른 탭을 닫고 다시 시도해 주세요.",
            ),
          );
          return;
        }
        await new Promise<void>((unlock) => {
          release = unlock;
          resolve();
        });
      })
      .catch(reject);
  });
  void navigator.storage.persist?.().catch(() => {});
}

export function releaseDatabase() {
  release?.();
  release = undefined;
}
