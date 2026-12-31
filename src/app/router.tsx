import {
  createHashHistory,
  createRootRoute,
  createRoute,
  createRouter,
  Link,
  lazyRouteComponent,
  type RouteComponent,
} from "@tanstack/react-router";
import { Button } from "@/components/ui/button";
import { validateSearch } from "@/features/analysis/search";
import { SettingsPage } from "@/features/settings/settings-page";
import { Layout } from "./layout";
import { pages } from "./pages";
import { PlaceholderPage } from "./placeholder-page";

function NotFound() {
  return (
    <>
      <title>ページが見つかりません | Retraceline</title>
      <h1 className="mb-6 text-2xl font-semibold">ページが見つかりません</h1>
      <Button asChild>
        <Link to="/">概要に戻る</Link>
      </Button>
    </>
  );
}

const rootRoute = createRootRoute({
  component: Layout,
  notFoundComponent: NotFound,
  validateSearch,
});

// グラフの部品は大きいため、開いたときに読み込む
const components: Partial<Record<(typeof pages)[number]["path"], RouteComponent>> = {
  "/issues": lazyRouteComponent(() => import("@/features/issues/issues-page"), "IssuesPage"),
  "/pulls": lazyRouteComponent(() => import("@/features/pulls/pulls-page"), "PullsPage"),
  "/four-keys": lazyRouteComponent(
    () => import("@/features/four-keys/four-keys-page"),
    "FourKeysPage",
  ),
  "/reviews": lazyRouteComponent(() => import("@/features/reviews/reviews-page"), "ReviewsPage"),
  "/settings": SettingsPage,
};

const pageRoutes = pages.map((page) =>
  createRoute({
    getParentRoute: () => rootRoute,
    path: page.path,
    component: components[page.path] ?? (() => <PlaceholderPage page={page} />),
  }),
);

export const router = createRouter({
  routeTree: rootRoute.addChildren(pageRoutes),
  // GitHub Pages は直接開いたパスを 404 にするため、# 以降で画面を切り替える
  history: createHashHistory(),
});

declare module "@tanstack/react-router" {
  interface Register {
    router: typeof router;
  }
}
