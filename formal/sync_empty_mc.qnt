/// 空のリポジトリの検査。項目が 1 件もない状態から始める。
/// 開始日 1 で空のまま同期し、開始日を 4 に進めてから戻す手順を含む
module sync_empty_mc {
  import sync(MAX_CLOCK = 5, MAX_VER = 1, MAX_JOB = 3, TABS = Set(1), FROMS = Set(1, 4), EMPTY = true) as S from "./sync"

  action init = S::init
  action step = S::step
  action syncStep = S::syncStep
  invariant safety = S::safety
  observation emptySynced = S::emptySynced
}
