import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, expect, it } from "vitest";
import { news } from "@/lib/news";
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

it("lists the news, newest first, and marks them as read", () => {
  render(<News />);
  const titles = screen.getAllByRole("heading", { level: 2 }).map((h) => h.textContent);
  expect(titles).toHaveLength(news.length);
  expect(titles[0]).toBe("Uygulama menüsü ve değişkenler");
  expect(screen.getAllByText("20 Aralık 2026")).toHaveLength(news.length);
  expect(news.map((n) => n.id)).toEqual(news.map((_, i) => news.length - i));
  expect(localStorage.getItem("news-seen")).toBe(String(news.length));
});
