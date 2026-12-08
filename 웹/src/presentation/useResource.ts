import { useEffect, useState } from "react";
import { useSalon } from "./AppProvider";
export function useResource<T>(load: () => Promise<T>) {
  const { revision } = useSalon();
  const [snapshot, setSnapshot] = useState<{
    load: () => Promise<T>;
    revision: number;
    data?: T;
    error: string;
  }>();
  useEffect(() => {
    let active = true;
    load()
      .then((data) => {
        if (active) setSnapshot({ load, revision, data, error: "" });
      })
      .catch((e) => {
        if (active)
          setSnapshot({
            load,
            revision,
            error:
              e instanceof Error ? e.message : "정보를 불러오지 못했습니다.",
          });
      });
    return () => {
      active = false;
    };
  }, [load, revision]);
  const current =
    snapshot?.load === load && snapshot.revision === revision
      ? snapshot
      : undefined;
  return { data: current?.data, error: current?.error ?? "" };
}
