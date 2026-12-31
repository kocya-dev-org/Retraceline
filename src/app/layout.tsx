import { Link, Outlet } from "@tanstack/react-router";
import { pages } from "./pages";

export function Layout() {
  return (
    <div className="min-h-svh md:grid md:grid-cols-[13rem_1fr]">
      <header className="border-b p-4 md:border-r md:border-b-0">
        <p className="mb-3 px-3 text-lg font-semibold">Retraceline</p>
        <nav aria-label="メイン" className="flex flex-wrap gap-1 md:flex-col">
          {pages.map(({ path, title, icon: Icon }) => (
            <Link
              key={path}
              to={path}
              // 画面を移っても、選んだ条件を引き継ぐ
              search
              activeOptions={{ exact: path === "/", includeSearch: false }}
              className="flex items-center gap-2 rounded-md px-3 py-2 text-sm text-muted-foreground outline-none hover:bg-accent focus-visible:ring-[3px] focus-visible:ring-ring/50 aria-[current=page]:bg-accent aria-[current=page]:font-medium aria-[current=page]:text-foreground"
            >
              <Icon aria-hidden className="size-4" />
              {title}
            </Link>
          ))}
        </nav>
      </header>
      <main className="p-6">
        <Outlet />
      </main>
    </div>
  );
}
