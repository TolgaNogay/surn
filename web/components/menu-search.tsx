"use client";

import { Dialog } from "@base-ui/react/dialog";
import { DIconSearch } from "@dokedu/icons/react";
import { useRouter } from "next/navigation";
import { useEffect, useState, type KeyboardEvent } from "react";
import { useText } from "@/lib/language";
import { searchPages, type Page } from "@/lib/menu";

export function MenuSearch() {
  const t = useText();
  const [open, setOpen] = useState(false);

  useEffect(() => {
    function onKey(e: globalThis.KeyboardEvent) {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setOpen(true);
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  return (
    <Dialog.Root open={open} onOpenChange={setOpen}>
      <Dialog.Trigger className="flex h-9 w-full shrink-0 items-center gap-2 rounded-lg bg-foreground/5 px-3 md:group-data-narrow/side:justify-center md:group-data-narrow/side:px-0 text-sm text-muted-foreground outline-none hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50">
        <DIconSearch className="size-4" />
        <span className="md:group-data-narrow/side:sr-only">{t("search.label")}</span>
        <kbd className="ml-auto hidden rounded-md bg-foreground/10 px-1.5 py-0.5 font-sans text-xs md:block md:group-data-narrow/side:hidden">
          {/Mac|iPhone|iPad/.test(navigator.userAgent) ? "⌘K" : "Ctrl K"}
        </kbd>
      </Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Backdrop className="fixed inset-0 bg-black/40" />
        <Dialog.Popup className="fixed inset-x-4 top-[12vh] mx-auto max-w-lg overflow-hidden rounded-xl border bg-popover text-popover-foreground shadow-lg outline-none">
          <Dialog.Title className="sr-only">{t("search.title")}</Dialog.Title>
          <Results onOpen={() => setOpen(false)} />
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

function Results({ onOpen }: { onOpen: () => void }) {
  const t = useText();
  const router = useRouter();
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const found = searchPages(query, t);

  function go(page: Page) {
    onOpen();
    router.push(page.href);
  }

  function move(to: number) {
    setActive(to);
    document.getElementById(`search-${to}`)?.scrollIntoView?.({ block: "nearest" });
  }

  function onKeyDown(e: KeyboardEvent) {
    if (e.key === "ArrowDown") move(Math.min(active + 1, found.length - 1));
    else if (e.key === "ArrowUp") move(Math.max(active - 1, 0));
    else if (e.key === "Enter" && found[active]) go(found[active]);
    else return;
    e.preventDefault();
  }

  return (
    <>
      <div className="flex items-center gap-2 border-b px-4">
        <DIconSearch className="size-4 shrink-0 text-muted-foreground" />
        <input
          role="combobox"
          aria-label={t("search.label")}
          aria-expanded="true"
          aria-controls="search-results"
          aria-activedescendant={found[active] && `search-${active}`}
          placeholder={t("search.placeholder")}
          autoComplete="off"
          spellCheck={false}
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setActive(0);
          }}
          onKeyDown={onKeyDown}
          className="h-12 w-full bg-transparent text-base outline-none placeholder:text-muted-foreground md:text-sm"
        />
      </div>
      <ul id="search-results" role="listbox" aria-label={t("search.results")} className="max-h-80 overflow-y-auto p-2">
        {found.map((page, i) => (
          <li
            key={page.href}
            id={`search-${i}`}
            role="option"
            aria-selected={i === active}
            onMouseMove={() => setActive(i)}
            onClick={() => go(page)}
            className="flex cursor-pointer items-center gap-3 rounded-lg px-3 py-2 text-sm aria-selected:bg-muted"
          >
            <page.icon className="size-4 text-muted-foreground" />
            {page.parent && <span className="-mr-1.5 text-muted-foreground">{`${t(page.parent)} /`}</span>}
            {t(page.title)}
          </li>
        ))}
      </ul>
      {found.length === 0 && <p className="px-5 pb-5 text-sm text-muted-foreground">{t("search.none")}</p>}
    </>
  );
}
