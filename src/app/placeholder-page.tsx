import type { Page } from "./pages";

/** 各画面を実装するまでの仮の表示 */
export function PlaceholderPage({ page }: { page: Page }) {
  return (
    <>
      <title>{`${page.title} | Retraceline`}</title>
      <h1 className="text-2xl font-semibold">{page.title}</h1>
      <p className="mt-2 text-muted-foreground">{page.description}</p>
      <p className="mt-6 rounded-lg border border-dashed p-6 text-sm text-muted-foreground">
        この画面は準備中です。
      </p>
    </>
  );
}
