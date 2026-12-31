/// 更新の多い場合の検査。タブを 1 つに絞り、更新を項目ごとに 2 回まで増やす
module sync_updates_mc {
  import sync(MAX_CLOCK = 4, MAX_VER = 3, MAX_JOB = 2, TABS = Set(1), FROMS = Set(1, 2), EMPTY = false) as S from "./sync"

  action init = S::init
  action step = S::step
  action syncStep = S::syncStep
  invariant safety = S::safety
  observation extended = S::extended
}
