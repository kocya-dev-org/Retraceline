/// 1 つのリポジトリの、1 種類のデータ(PR または Issue)の同期。
/// 仕様は spec/sync.md。遷移と不変条件の ID は仕様書と同じ。
module sync {
  // 検査する範囲を有限にするための上限
  const MAX_CLOCK: int
  const MAX_VER: int
  const MAX_JOB: int
  const TABS: Set[int]
  /// 取得開始日の選択肢
  const FROMS: Set[int]
  /// 項目が 1 件もない状態から始めるか
  const EMPTY: bool

  pure val ITEMS = Set(1, 2, 3)
  pure val NONE = 0
  pure val INF = 99

  /// at: 更新時刻(秒)。ver: 内容の版。同じ秒に 2 回更新されると at は同じで ver だけ変わる。
  /// ver が 0 の項目は、まだ作られていない
  type Item = { at: int, ver: int, open: bool }
  /// phase: "recent" は新しい順、"open" は範囲外のオープン項目を古い順に読む
  type Job = { id: int, phase: str, from: int, lower: int, newest: int, cursor: int }
  type State = { present: bool, covered: int, mark: int, job: Job }
  /// has: 項目があったか。more: 次のページがあるか
  type Page = { has: bool, id: int, at: int, ver: int, more: bool }
  type Tab = { phase: str, job: Job, page: Page }

  pure val noJob = { id: NONE, phase: "none", from: 0, lower: 0, newest: 0, cursor: 0 }
  pure val noPage = { has: false, id: 0, at: 0, ver: 0, more: false }
  pure val idleTab = { phase: "idle", job: noJob, page: noPage }
  pure val emptyState = { present: true, covered: INF, mark: NONE, job: noJob }

  var clock: int
  var gh: int -> Item
  var saved: int -> int          // 保存済みの版。0 は未保存
  var st: State
  var tabs: int -> Tab
  var lock: int                  // 同期中のタブ。0 は空き
  var jobs: int                  // 作った同期の数
  var regressed: bool            // 確認用。古い版で上書きしたことがあるか

  /// SY-D01 並び順。更新時刻が同じなら番号で決まる
  pure def key(id: int, at: int): int = at * 10 + id

  /// SY-D02 GitHub が返す 1 ページ(1 件)
  pure def pageOf(g: int -> Item, job: Job): Page = {
    pure val recent = job.phase == "recent"
    pure val rest = ITEMS.filter(i => {
      pure val k = key(i, g.get(i).at)
      and { g.get(i).ver > 0, if (recent) k < job.cursor else and { g.get(i).open, k > job.cursor } }
    })
    if (rest == Set()) noPage
    else {
      pure val first = rest.fold(0, (best, i) =>
        if (best == 0) i
        else {
          pure val newer = key(i, g.get(i).at) > key(best, g.get(best).at)
          if (newer == recent) i else best
        })
      { has: true, id: first, at: g.get(first).at, ver: g.get(first).ver, more: rest.size() > 1 }
    }
  }

  /// SY-D03 保存する項目か。recent は下限以降、open は下限より前
  pure def wanted(job: Job, p: Page): bool =
    p.has and (if (job.phase == "recent") p.at >= job.lower else p.at < job.lower)

  /// SY-D04 ページを保存した後の同期の状態
  pure def advance(s: State, p: Page): State = {
    pure val job = s.job
    // open の段階で現れた項目を基準にすると、それより前に作られた項目を取りこぼす
    pure val first = job.phase == "recent" and job.newest == NONE and p.has
    pure val newest = if (first) p.at else job.newest
    if (wanted(job, p) and p.more)
      { ...s, job: { ...job, newest: newest, cursor: key(p.id, p.at) } }
    else if (job.phase == "recent" and s.covered == INF)
      { ...s, job: { ...job, newest: newest, phase: "open", cursor: 0 } }
    else
      { ...s, covered: if (job.from < s.covered) job.from else s.covered, mark: newest, job: noJob }
  }

  action init = all {
    clock' = 3,
    gh' = if (EMPTY) ITEMS.mapBy(_ => { at: 0, ver: 0, open: false }) else Map(
      1 -> { at: 1, ver: 1, open: true },
      2 -> { at: 1, ver: 1, open: false },
      3 -> { at: 2, ver: 1, open: false }
    ),
    saved' = ITEMS.mapBy(_ => NONE),
    st' = emptyState,
    tabs' = TABS.mapBy(_ => idleTab),
    lock' = NONE,
    jobs' = 0,
    regressed' = false,
  }

  /// SY-T01 時刻が進む
  action tick = all {
    clock < MAX_CLOCK,
    clock' = clock + 1,
    gh' = gh, saved' = saved, st' = st, tabs' = tabs, lock' = lock, jobs' = jobs,
    regressed' = regressed,
  }

  /// SY-T02 GitHub で項目が作られるか、更新される
  action updateItem(id: int, open: bool): bool = all {
    gh.get(id).ver < MAX_VER,
    gh' = gh.set(id, { at: clock, ver: gh.get(id).ver + 1, open: open }),
    clock' = clock, saved' = saved, st' = st, tabs' = tabs, lock' = lock, jobs' = jobs,
    regressed' = regressed,
  }

  action update = {
    nondet id = ITEMS.oneOf()
    nondet open = Set(true, false).oneOf()
    updateItem(id, open)
  }

  /// SY-T03 同期を始める。途中の同期があれば続きから、なければ新しく作る
  action beginWith(tab: int, from: int): bool = all {
    lock == NONE,
    tabs.get(tab).phase == "idle",
    st.present,
    from <= clock,
    val resumed = st.job.id != NONE
    val extending = from < st.covered
    val fresh = {
      id: jobs + 1, phase: "recent", from: from,
      lower: if (extending) from else if (st.mark == NONE) st.covered else st.mark,
      newest: NONE, cursor: INF
    }
    val job = if (resumed) st.job else fresh
    all {
      resumed or jobs < MAX_JOB,
      st' = { ...st, job: job },
      jobs' = if (resumed) jobs else jobs + 1,
      tabs' = tabs.set(tab, { phase: "ready", job: job, page: noPage }),
    },
    lock' = tab,
    clock' = clock, gh' = gh, saved' = saved, regressed' = regressed,
  }

  action begin = {
    nondet tab = TABS.oneOf()
    nondet from = FROMS.oneOf()
    beginWith(tab, from)
  }

  /// SY-T04 GitHub が 1 ページを返す
  action fetchWith(tab: int): bool = all {
    tabs.get(tab).phase == "ready",
    tabs' = tabs.setBy(tab, t => { ...t, phase: "fetched", page: pageOf(gh, t.job) }),
    clock' = clock, gh' = gh, saved' = saved, st' = st, lock' = lock, jobs' = jobs,
    regressed' = regressed,
  }

  action fetch = {
    nondet tab = TABS.oneOf()
    fetchWith(tab)
  }

  /// SY-T05 ページと進捗を、1 つのトランザクションで保存する。
  /// 自分の同期が残っていなければ(削除や取り直しの後)、何も書かずにやめる
  action saveWith(tab: int): bool = all {
    tabs.get(tab).phase == "fetched",
    val t = tabs.get(tab)
    val valid = st.present and st.job.id == t.job.id
    val after = advance(st, t.page)
    val write = valid and wanted(t.job, t.page)
    val done = not(valid) or after.job.id == NONE
    all {
      saved' = if (write) saved.set(t.page.id, t.page.ver) else saved,
      regressed' = (regressed or (write and saved.get(t.page.id) > t.page.ver)),
      st' = if (valid) after else st,
      tabs' = tabs.set(tab, if (done) idleTab else { phase: "ready", job: after.job, page: noPage }),
      lock' = if (done) NONE else lock,
    },
    clock' = clock, gh' = gh, jobs' = jobs,
  }

  action save = {
    nondet tab = TABS.oneOf()
    saveWith(tab)
  }

  /// SY-T06 通信の失敗やタブの終了で、同期が途中で止まる。進捗は残る
  action stopWith(tab: int): bool = all {
    tabs.get(tab).phase != "idle",
    tabs' = tabs.set(tab, idleTab),
    lock' = NONE,
    clock' = clock, gh' = gh, saved' = saved, st' = st, jobs' = jobs, regressed' = regressed,
  }

  action stop = {
    nondet tab = TABS.oneOf()
    stopWith(tab)
  }

  /// SY-T07 リポジトリを削除する。同期中でもできる
  action remove = all {
    st.present,
    st' = { ...emptyState, present: false },
    saved' = ITEMS.mapBy(_ => NONE),
    clock' = clock, gh' = gh, tabs' = tabs, lock' = lock, jobs' = jobs, regressed' = regressed,
  }

  /// SY-T08 リポジトリを登録し直す
  action add = all {
    not(st.present),
    st' = emptyState,
    clock' = clock, gh' = gh, saved' = saved, tabs' = tabs, lock' = lock, jobs' = jobs,
    regressed' = regressed,
  }

  /// SY-T09 全件を取り直す。保存済みの項目と進捗を消す。同期中でもできる
  action reset = all {
    st.present,
    st' = emptyState,
    saved' = ITEMS.mapBy(_ => NONE),
    clock' = clock, gh' = gh, tabs' = tabs, lock' = lock, jobs' = jobs, regressed' = regressed,
  }

  action step = any { tick, update, begin, fetch, save, stop, remove, add, reset }

  /// 削除と取り直しを除いた遷移。無作為な手順でも同期の完了まで進みやすくする
  action syncStep = any { tick, update, begin, fetch, save, stop }

  /// SY-I01 基準時刻より前の更新は、取得済みの期間に入っていれば、最新の内容で保存されている
  invariant recentSaved = ITEMS.forall(i => {
    val g = gh.get(i)
    (st.present and g.at < st.mark and g.at >= st.covered) implies saved.get(i) == g.ver
  })

  /// SY-I02 基準時刻より前の更新は、オープンなら、期間より古くても保存されている
  invariant openSaved = ITEMS.forall(i => {
    val g = gh.get(i)
    (st.present and g.at < st.mark and g.open) implies saved.get(i) == g.ver
  })

  /// SY-I03 保存済みの項目が、古い内容で上書きされない
  invariant noRegression = not(regressed)

  /// SY-I04 削除したリポジトリの項目は残らず、復活もしない
  invariant noOrphan = not(st.present) implies ITEMS.forall(i => saved.get(i) == NONE)

  /// SY-I05 同時に同期するタブは 1 つだけ
  invariant singleWriter = TABS.filter(t => tabs.get(t).phase != "idle").size() <= 1

  invariant safety = and { recentSaved, openSaved, noRegression, noOrphan, singleWriter }

  /// 確認用。期間を広げ、2 回目以降の同期まで終えた状態に着けるか
  observation extended = st.covered == 1 and st.job.id == NONE and st.mark > 2

  /// 確認用。項目が 1 件もないまま同期を終えた状態に着けるか
  observation emptySynced = st.covered != INF and st.job.id == NONE and st.mark == NONE
}
