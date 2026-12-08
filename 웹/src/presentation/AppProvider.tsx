import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from "react";
import type { SalonService } from "../application/SalonService";
import type { BackupService } from "../application/BackupService";
import {
  openSalon,
  type InitializationPhase,
} from "../infrastructure/database/openDatabase";
import { StartupScreen } from "./components/StartupScreen";

const Context = createContext<{
  service: SalonService;
  backup: BackupService;
  revision: number;
  refresh: () => void;
  finishRestore: () => void;
} | null>(null);
export function AppProvider({ children }: { children: ReactNode }) {
  const [service, setService] = useState<SalonService>();
  const [backup, setBackup] = useState<BackupService>();
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  const [revision, setRevision] = useState(0);
  const [epoch, setEpoch] = useState(0);
  const [phase, setPhase] = useState<InitializationPhase>("opening");
  const [startupComplete, setStartupComplete] = useState(false);
  const finishStartup = useCallback(() => setStartupComplete(true), []);
  const retry = useCallback(() => {
    setError("");
    setPhase("opening");
    setAttempt((v) => v + 1);
  }, []);
  useEffect(() => {
    let active = true;
    openSalon((next) => {
      if (active) setPhase(next);
    })
      .then((s) => {
        if (active) {
          setService(s.service);
          setBackup(s.backup);
        }
      })
      .catch((e) => {
        if (active) setError(String(e.message));
      });
    return () => {
      active = false;
    };
  }, [attempt]);
  if (!service || !backup || !startupComplete)
    return (
      <StartupScreen
        key={attempt}
        phase={phase}
        ready={!!service && !!backup}
        error={error}
        onRetry={retry}
        onFinished={finishStartup}
      />
    );
  return (
    <Context.Provider
      key={epoch}
      value={{
        service,
        backup,
        revision,
        refresh: () => setRevision((v) => v + 1),
        finishRestore: () => {
          setRevision((v) => v + 1);
          setEpoch((v) => v + 1);
        },
      }}
    >
      {children}
    </Context.Provider>
  );
}
export function useSalon() {
  const value = useContext(Context);
  if (!value) throw new Error("AppProvider is missing");
  return value;
}
