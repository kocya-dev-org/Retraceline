/// 決まった手順の確認
module sync_test {
  import sync(MAX_CLOCK = 4, MAX_VER = 3, MAX_JOB = 9, TABS = Set(1, 2), FROMS = Set(1, 2), EMPTY = false) as S from "./sync"

  /// 読み込みと保存を 1 ページ分進める
  action turn(tab: int): bool = S::fetchWith(tab).then(S::saveWith(tab))

  /// 初回の同期で、期間内の項目 3 と、期間より古いオープンの項目 1 だけが保存される
  run firstSyncTest = S::init
    .then(S::beginWith(1, 2)).then(3.reps(_ => turn(1)))
    .expect(and {
      S::st == { present: true, covered: 2, mark: 2, job: S::noJob },
      S::saved == Map(1 -> 1, 2 -> 0, 3 -> 1),
      S::lock == 0,
    })

  /// 期間を広げると、足りなかった項目 2 も保存される
  run extendTest = S::init
    .then(S::beginWith(1, 2)).then(3.reps(_ => turn(1)))
    .then(S::beginWith(1, 1)).then(3.reps(_ => turn(1)))
    .expect(and {
      S::st.covered == 1,
      S::st.job == S::noJob,
      S::saved == Map(1 -> 1, 2 -> 1, 3 -> 1),
    })

  /// 中断中に更新された項目は、再開した同期では取りこぼすが、次の同期で保存される
  run resumeTest = S::init
    .then(S::beginWith(1, 1)).then(turn(1))
    .then(S::updateItem(2, false)).then(S::stopWith(1))
    .then(S::beginWith(2, 1)).then(2.reps(_ => turn(2)))
    .expect(and { S::st.job == S::noJob, S::st.mark == 2, S::saved.get(2) == 0 })
    .then(S::beginWith(1, 1)).then(3.reps(_ => turn(1)))
    .expect(and { S::st.job == S::noJob, S::st.mark == 3, S::saved.get(2) == 2 })

  /// 読み込み中に削除して登録し直しても、古い同期の結果は書き込まれない
  run removeWhileFetchingTest = S::init
    .then(S::beginWith(1, 1)).then(S::fetchWith(1))
    .then(S::remove).then(S::add).then(S::saveWith(1))
    .expect(and {
      S::st == S::emptyState,
      S::saved == Map(1 -> 0, 2 -> 0, 3 -> 0),
      S::lock == 0,
    })
}
