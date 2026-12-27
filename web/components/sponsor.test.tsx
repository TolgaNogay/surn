import { render, screen } from "@testing-library/react";
import { expect, it } from "vitest";
import { Sponsor } from "./sponsor";

it("shows the GitHub Sponsors button, repo star link, and no Buy Me a Coffee", () => {
  render(<Sponsor />);
  expect(screen.getByTitle("Düzenli sponsor ol")).toHaveAttribute("href", "https://github.com/sponsors/TolgaNogay");
  expect(screen.getAllByRole("link", { name: /Düzenli sponsor ol/ })).toHaveLength(2);
  expect(screen.getByRole("link", { name: /GitHub’da yıldızla/ })).toHaveAttribute("href", "https://github.com/TolgaNogay/surn");
  expect(screen.queryByText(/Buy Me a Coffee/i)).not.toBeInTheDocument();
});
