/// 割り込みの検査。項目 3 件、更新は項目ごとに 1 回まで、同期は 3 回まで、タブは 2 つ
module sync_mc {
  import sync(MAX_CLOCK = 4, MAX_VER = 2, MAX_JOB = 3, TABS = Set(1, 2), FROMS = Set(1, 2), EMPTY = false) as S from "./sync"

  action init = S::init
  action step = S::step
  action syncStep = S::syncStep
  invariant safety = S::safety
  observation extended = S::extended
}
