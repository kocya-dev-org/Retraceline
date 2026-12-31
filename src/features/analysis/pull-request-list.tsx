import { useLiveQuery } from "dexie-react-hooks";
import { Button } from "@/components/ui/button";
import { db, type PullRequest } from "@/db/schema";
import { assigneesOf } from "@/domain/pull-requests";

type Props = {
  title: string;
  details: { label: string; items: PullRequest[] }[];
  onClose: () => void;
};

/** グラフで選んだ区間の、元になった PR */
export function PullRequestList({ title, details, onClose }: Props) {
  const names = useLiveQuery(
    async () => new Map((await db.repos.toArray()).map(({ id, name }) => [id, name])),
  );
  return (
    <section aria-label={`${title} の内訳`} className="mt-4 border-t pt-4 text-sm">
      <div className="flex items-center justify-between gap-4">
        <h3 className="font-medium">{title} の内訳</h3>
        <Button variant="outline" className="h-8" onClick={onClose}>
          閉じる
        </Button>
      </div>
      {details.map(({ label, items }) => (
        <div key={label} className="mt-3">
          <h4 className="text-muted-foreground">
            {label}({items.length} 件)
          </h4>
          <ul aria-label={label} className="mt-1 max-h-80 divide-y overflow-auto">
            {items.map((item) => (
              <li key={item.id} className="flex flex-wrap gap-x-2 py-1.5">
                <a
                  href={item.url}
                  target="_blank"
                  rel="noreferrer"
                  className="font-medium hover:underline"
                >
                  {names?.get(item.repoId)}#{item.number} {item.title}
                </a>
                <span className="text-muted-foreground">{assigneesOf(item).join("、")}</span>
              </li>
            ))}
          </ul>
        </div>
      ))}
    </section>
  );
}
