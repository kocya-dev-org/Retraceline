import {
  CircleDot,
  Gauge,
  GitPullRequest,
  LayoutDashboard,
  type LucideIcon,
  MessagesSquare,
  Settings,
} from "lucide-react";

export type Page = {
  path: string;
  title: string;
  description: string;
  icon: LucideIcon;
};

export const pages = [
  {
    path: "/",
    title: "概要",
    description: "主要な指標と、前の期間からの変化を表示します。",
    icon: LayoutDashboard,
  },
  {
    path: "/issues",
    title: "Issue",
    description: "作成とクローズの推移、ラベルの状況、担当者ごとの件数を表示します。",
    icon: CircleDot,
  },
  {
    path: "/pulls",
    title: "PR",
    description: "作成とマージの推移、変更の大きさ、AI協業の割合を表示します。",
    icon: GitPullRequest,
  },
  {
    path: "/reviews",
    title: "レビュー",
    description: "誰が誰の PR をレビューしているかを、件数と割合で表示します。",
    icon: MessagesSquare,
  },
  {
    path: "/four-keys",
    title: "Four Keys",
    description: "デプロイ頻度と、変更のリードタイムを表示します。",
    icon: Gauge,
  },
  {
    path: "/settings",
    title: "設定",
    description: "プロジェクト、リポジトリ、PAT、データの同期を管理します。",
    icon: Settings,
  },
] as const satisfies readonly Page[];
