import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, it } from "vitest";
import { Assistant } from "./assistant";

it("answers quick questions, custom questions, resets, and closes", async () => {
  render(<Assistant />);

  const toggle = screen.getByRole("button", { name: "Surn AI" });
  expect(toggle).toHaveAttribute("aria-expanded", "false");
  await userEvent.click(toggle);
  expect(toggle).toHaveAttribute("aria-expanded", "true");
  expect(screen.getByText(/kurulum, yayın, domain/)).toBeInTheDocument();

  await userEvent.click(screen.getByRole("button", { name: "Dockerfile olmadan yayınlanabilir mi?" }));
  expect(screen.getByText(/otomatik algılayıp uygun derleme planını/)).toBeInTheDocument();

  const input = screen.getByRole("textbox", { name: "Asistana soru sor" });
  await userEvent.type(input, "proje nasıl silinir");
  await userEvent.click(screen.getByRole("button", { name: "Gönder" }));
  expect(screen.getByText(/Proje silme işlemi proje adını birebir yazıp/)).toBeInTheDocument();
  expect(screen.getByRole("link", { name: "Güvenlik ayarları" })).toHaveAttribute("href", "/settings/security");

  await userEvent.click(screen.getByRole("button", { name: "Sohbeti temizle" }));
  expect(screen.getByRole("button", { name: "Dockerfile olmadan yayınlanabilir mi?" })).toBeInTheDocument();

  await userEvent.click(screen.getByRole("button", { name: "Kapat" }));
  expect(toggle).toHaveAttribute("aria-expanded", "false");
});
