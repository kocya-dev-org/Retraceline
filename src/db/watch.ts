import { Dexie } from "dexie";

type Handlers<T> = { onData: (data: T) => void; onError: (error: unknown) => void };

/** 読み直しの間隔の、直前の読み込みにかかった時間に対する倍率 */
const REST_RATIO = 2;

/**
 * 保存してあるデータを読み、変わるたびに読み直す。止める関数を返す。
 *
 * Dexie の liveQuery は、読み込み中に書き込みがあると結果を渡さずに読み直す。同期中に大きな
 * プロジェクトを開くと表示が終わらなくなるため、読み終えた結果は必ず渡し、間を空けて読み直す
 */
export function watch<T>(load: () => Promise<T>, { onData, onError }: Handlers<T>): () => void {
  let stopped = false;
  let changed = false;
  /** 読み込み中か、次の読み込みまでの間 */
  let busy = false;

  async function run() {
    busy = true;
    changed = false;
    const start = performance.now();
    try {
      const data = await load();
      if (stopped) return;
      onData(data);
    } catch (error) {
      if (!stopped) onError(error);
      return;
    }
    setTimeout(next, (performance.now() - start) * REST_RATIO);
  }

  function next() {
    busy = false;
    if (changed && !stopped) void run();
  }

  function onChange() {
    changed = true;
    if (!busy) void run();
  }

  // 別のタブでの書き込みも届く
  Dexie.on("storagemutated", onChange);
  void run();
  return () => {
    stopped = true;
    Dexie.on("storagemutated").unsubscribe(onChange);
  };
}
