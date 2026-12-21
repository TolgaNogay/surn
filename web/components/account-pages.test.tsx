import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, expect, it } from "vitest";
import { news } from "@/lib/news";
import { translator } from "@/lib/text";
import { Appearance } from "./appearance";
import { News } from "./news";

beforeEach(() => {
  localStorage.clear();
  document.documentElement.className = "";
});

it("lets you pick a theme or follow the system", async () => {
  render(<Appearance />);
  expect(screen.getByRole("radio", { name: /Sistem/ })).toBeChecked();
  await userEvent.click(screen.getByRole("radio", { name: /Koyu/ }));
  expect(document.documentElement).toHaveClass("dark");
  expect(localStorage.getItem("theme")).toBe("dark");
  // Kept even though it equals the system's theme now: it was chosen on purpose.
  await userEvent.click(screen.getByRole("radio", { name: /Açık/ }));
  expect(document.documentElement).not.toHaveClass("dark");
  expect(localStorage.getItem("theme")).toBe("light");
  await userEvent.click(screen.getByRole("radio", { name: /Sistem/ }));
  expect(localStorage.getItem("theme")).toBeNull();
});

it("lists grouped news, newest first, and marks them as read", async () => {
  render(<News />);
  const dates = [...new Set(news.map((item) => item.date))];
  const headings = screen.getAllByRole("heading", { level: 2 }).slice(1);
  expect(headings.map((heading) => heading.textContent)).toEqual(dates.map((date) => new Intl.DateTimeFormat("tr", { dateStyle: "long", timeZone: "UTC" }).format(new Date(date))));
  await userEvent.click(screen.getAllByText("Detayları göster")[0]);
  expect(screen.getByRole("link", { name: translator("tr")(`news.${news[0].id}.title`) })).toBeVisible();
  expect(localStorage.getItem("news-seen")).toBe(String(news[0].id));
});
