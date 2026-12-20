import { render } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { appSections } from "@/lib/app-menu";
import { pages } from "@/lib/menu";
import { PageTitle } from "./page-title";

const route = vi.hoisted(() => ({ path: "/" }));
vi.mock("next/navigation", () => ({ usePathname: () => route.path }));

it("keeps the tab title in sync with every page", () => {
  const view = render(<PageTitle />);
  expect(document.title).toBe("Genel bakış — Surn");
  for (const path of [...pages.map(p => p.href), ...appSections.map(s => "/app/" + s.slug), "/login", "/register", "/project"]) {
    route.path = path;
    view.rerender(<PageTitle />);
    expect(document.title, path).toMatch(/^.+ — Surn$/);
    expect(document.title, path).not.toBe("Sayfa bulunamadı — Surn");
  }
  route.path = "/projects";
  view.rerender(<PageTitle />);
  expect(document.title).toBe("Projeler — Surn");
});
