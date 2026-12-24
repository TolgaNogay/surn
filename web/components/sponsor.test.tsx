import { render, screen } from "@testing-library/react";
import { expect, it } from "vitest";
import { Sponsor } from "./sponsor";

it("shows the GitHub Sponsors button, repo star link, and no Buy Me a Coffee", () => {
  render(<Sponsor />);
  expect(screen.getByTitle("Düzenli sponsor ol")).toHaveAttribute("src", "https://github.com/sponsors/TolgaNogay/button");
  expect(screen.getByRole("link", { name: /Düzenli sponsor ol/ })).toHaveAttribute("href", "https://github.com/sponsors/TolgaNogay");
  expect(screen.getByRole("link", { name: /GitHub’da yıldızla/ })).toHaveAttribute("href", "https://github.com/TolgaNogay/surn");
  expect(screen.queryByText(/Buy Me a Coffee/i)).not.toBeInTheDocument();
});
