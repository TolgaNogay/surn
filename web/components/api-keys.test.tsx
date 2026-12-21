import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { APIKeysPage } from "@/components/api-keys";
import { api } from "@/lib/api";

describe("APIKeysPage", () => {
  it("renders disabled banner, creates a key, reveals token once, and revokes it", async () => {
    const user = userEvent.setup();
    const listSpy = vi
      .spyOn(api, "apiKeys")
      .mockResolvedValueOnce({ keys: [], apiAccess: false })
      .mockResolvedValueOnce({
        keys: [
          {
            id: 7,
            name: "ci-deploy",
            prefix: "surn_abc1234",
            scopes: "deploy",
            expiresAt: 0,
            lastUsedAt: 0,
            createdAt: 1700000000,
          },
        ],
        apiAccess: true,
      })
      .mockResolvedValueOnce({ keys: [], apiAccess: true });

    const createSpy = vi.spyOn(api, "createAPIKey").mockResolvedValueOnce({
      key: {
        id: 7,
        name: "ci-deploy",
        prefix: "surn_abc1234",
        scopes: "deploy",
        expiresAt: 0,
        lastUsedAt: 0,
        createdAt: 1700000000,
      },
      token: "surn_abc1234_full_secret_token",
    });
    const deleteSpy = vi.spyOn(api, "deleteAPIKey").mockResolvedValueOnce(undefined);

    render(<APIKeysPage />);

    expect(await screen.findByText(/API erişimi şu anda kapalı/i)).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /API Anahtarı Oluştur/i }));
    await user.type(screen.getByLabelText(/Anahtar adı/i), "ci-deploy");
    await user.click(screen.getByRole("button", { name: /^Oluştur$/i }));

    await waitFor(() => expect(createSpy).toHaveBeenCalledWith("ci-deploy", "read", 90));
    expect(await screen.findByText("surn_abc1234_full_secret_token")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /İptal Et/i }));
    await user.click(screen.getByRole("button", { name: /Evet, sil/i }));
    await waitFor(() => expect(deleteSpy).toHaveBeenCalledWith(7));
    expect(listSpy).toHaveBeenCalledTimes(3);
  });
});
