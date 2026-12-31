import { expect, test } from "vitest";
import { cn } from "./utils";

test("後から渡した Tailwind のクラスが優先される", () => {
  expect(cn("px-2 text-sm", false, "px-4")).toBe("text-sm px-4");
});
