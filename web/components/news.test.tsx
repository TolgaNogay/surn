import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, it } from "vitest";
import { News } from "./news";

it("filters updates by category and search, and restores the list",async()=>{
 render(<News/>);
 const user=userEvent.setup();
 expect(within(screen.getByRole("list")).getAllByRole("article")).toHaveLength(3);
 await user.click(screen.getByRole("button",{name:"Kategori Tüm güncellemeler"}));
 await user.click(await screen.findByRole("menuitemradio",{name:"Güvenlik"}));
 expect(within(screen.getByRole("list")).getAllByRole("article")).toHaveLength(2);
 await user.click(screen.getAllByText("Detayları göster").at(-1)!);
 expect(screen.getByRole("link",{name:"İki adımlı doğrulama"})).toHaveAttribute("href","/settings/security");
 await user.type(screen.getByRole("searchbox"),"eşleşmeyen");
 expect(screen.getByText("Aramana uygun güncelleme bulunamadı.")).toBeVisible();
 await user.click(screen.getByRole("button",{name:"Filtreleri temizle"}));
 expect(within(screen.getByRole("list")).getAllByRole("article")).toHaveLength(3);
});
