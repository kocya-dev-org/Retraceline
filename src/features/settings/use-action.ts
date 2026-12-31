import { useState } from "react";

/** 送信の処理中とエラーの状態を持つ */
export function useAction() {
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  function run(action: () => Promise<void>) {
    setError(null);
    setPending(true);
    action()
      .catch((reason: unknown) => {
        setError(reason instanceof Error ? reason.message : String(reason));
      })
      .finally(() => setPending(false));
  }

  return { error, pending, run };
}
