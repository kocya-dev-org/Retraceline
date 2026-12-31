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
  icon: LucideIcon;
};

export const pages = [
  {
    path: "/",
    title: "概要",
    icon: LayoutDashboard,
  },
  {
    path: "/issues",
    title: "Issue",
    icon: CircleDot,
  },
  {
    path: "/pulls",
    title: "PR",
    icon: GitPullRequest,
  },
  {
    path: "/reviews",
    title: "レビュー",
    icon: MessagesSquare,
  },
  {
    path: "/four-keys",
    title: "Four Keys",
    icon: Gauge,
  },
  {
    path: "/settings",
    title: "設定",
    icon: Settings,
  },
] as const satisfies readonly Page[];
