import { useNavigate } from "@tanstack/react-router";
import { Field } from "@/components/field";
import { SelectField } from "@/components/select-field";
import type { Project } from "@/db/schema";
import { type Interval, intervals, type Period, periods } from "@/domain/period";
import type { AnalysisSearch } from "./search";

const periodLabels: Record<Period, string> = {
  "1m": "直近1ヶ月",
  "3m": "直近3ヶ月",
  "1y": "直近1年",
  custom: "カスタム",
};
const intervalLabels: Record<Interval, string> = { day: "日", week: "週", month: "月" };

type Props = {
  projects: Project[];
  projectId: string;
  assignees: string[];
  filters: {
    period: Period;
    interval: Interval;
    assignee: string | undefined;
    first: string;
    last: string;
    today: string;
  };
};

export function FilterBar({ projects, projectId, assignees, filters }: Props) {
  const navigate = useNavigate();
  const change = (next: AnalysisSearch) =>
    void navigate({ to: ".", search: (current) => ({ ...current, ...next }), replace: true });
  const { period, interval, assignee, first, last, today } = filters;

  return (
    <search aria-label="分析の条件" className="mb-6 flex flex-wrap items-end gap-3">
      <SelectField
        label="プロジェクト"
        value={projectId}
        options={projects.map(({ id, name }) => ({ value: id, label: name }))}
        onChange={(event) => change({ project: event.target.value, assignee: undefined })}
      />
      <SelectField
        label="期間"
        value={period}
        options={periods.map((value) => ({ value, label: periodLabels[value] }))}
        onChange={(event) => {
          const next = periods.find((value) => value === event.target.value);
          // カスタムに切り替えたときは、今見ている期間から始める
          change(
            next === "custom"
              ? { period: next, from: first, to: last }
              : { period: next === "3m" ? undefined : next, from: undefined, to: undefined },
          );
        }}
      />
      {period === "custom" && (
        <>
          <Field
            label="開始日"
            type="date"
            required
            max={last}
            value={first}
            onChange={(event) => {
              if (event.target.value) change({ from: event.target.value });
            }}
          />
          <Field
            label="終了日"
            type="date"
            required
            min={first}
            max={today}
            value={last}
            onChange={(event) => {
              if (event.target.value) change({ to: event.target.value });
            }}
          />
        </>
      )}
      <SelectField
        label="間隔"
        value={interval}
        options={intervals.map((value) => ({ value, label: intervalLabels[value] }))}
        onChange={(event) => {
          const next = intervals.find((value) => value === event.target.value);
          change({ interval: next === "week" ? undefined : next });
        }}
      />
      <SelectField
        label="担当者"
        value={assignee ?? ""}
        options={[
          { value: "", label: "全員" },
          ...assignees.map((name) => ({ value: name, label: name })),
        ]}
        onChange={(event) => change({ assignee: event.target.value || undefined })}
      />
    </search>
  );
}
