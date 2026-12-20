import { act, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { DeployFlow } from "./deploy-flow";

afterEach(() => vi.useRealTimers());

const stubMotion = (allowed: boolean) =>
  vi.stubGlobal("matchMedia", () => ({
    matches: allowed,
    addEventListener: () => {},
    removeEventListener: () => {},
  }));
const wait = (ms: number) => act(() => vi.advanceTimersByTime(ms));

it("plays a deploy step by step, then moves on to the next site", () => {
  vi.useFakeTimers();
  stubMotion(true);
  render(<DeployFlow />);
  expect(screen.getByText("$ git push origin main")).toBeInTheDocument();
  expect(screen.queryByText("Build tamam")).not.toBeInTheDocument();
  expect(screen.queryByText("Yayında")).not.toBeInTheDocument();

  wait(1800);
  expect(screen.getByText("Build tamam")).toBeInTheDocument();
  expect(screen.queryByText("Trafik yeni sürümde")).not.toBeInTheDocument();
  wait(900);
  wait(900);
  expect(screen.getByText("Trafik yeni sürümde")).toBeInTheDocument();
  expect(screen.queryByText("Yayında")).not.toBeInTheDocument();
  wait(900);
  expect(screen.getByText("Yayında")).toBeInTheDocument();
  expect(screen.getByText("blog.site.com")).toBeInTheDocument();

  wait(3600);
  expect(screen.getByText("magaza.site.com")).toBeInTheDocument();
  expect(screen.queryByText("Build tamam")).not.toBeInTheDocument();
});

it("shows the finished deploy without moving when motion is not wanted", () => {
  vi.useFakeTimers();
  stubMotion(false);
  render(<DeployFlow />);
  wait(60_000);
  for (const text of ["Build tamam", "Trafik yeni sürümde", "Yayında", "blog.site.com"]) {
    expect(screen.getByText(text)).toBeInTheDocument();
  }
});
