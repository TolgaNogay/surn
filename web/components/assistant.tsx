"use client";

import { DIconArrowRight, DIconClose, DIconSparkles, DIconUndo } from "@dokedu/icons/react";
import Link from "next/link";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { Button, buttonVariants } from "@/components/ui/button";
import { answerQuestion, quickQuestions, type AssistantReply } from "@/lib/assistant";
import { useLanguage, useText } from "@/lib/language";
import { cn } from "@/lib/utils";

type Message =
  | { id: number; role: "user"; text: string }
  | { id: number; role: "assistant"; reply: AssistantReply };

export function Assistant() {
  const t = useText();
  const { language } = useLanguage();
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState("");
  const [messages, setMessages] = useState<Message[]>([]);
  const nextId = useRef(1);
  const endRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    endRef.current?.scrollIntoView?.({ block: "nearest" });
  }, [messages, open]);

  useEffect(() => {
    if (!open) return;
    inputRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  function ask(question: string) {
    const text = question.trim();
    if (!text) return;
    const reply = answerQuestion(text, language);
    const userId = nextId.current++;
    const replyId = nextId.current++;
    setMessages((prev) => [...prev, { id: userId, role: "user", text }, { id: replyId, role: "assistant", reply }]);
    setDraft("");
  }

  function submit(e: FormEvent) {
    e.preventDefault();
    ask(draft);
  }

  function reset() {
    setMessages([]);
    setDraft("");
    inputRef.current?.focus();
  }

  return (
    <div className="fixed right-5 bottom-5 z-40 flex flex-col items-end gap-3">
      {open && (
        <section
          aria-label={t("assistant.title")}
          className="flex w-[min(24rem,calc(100vw-2rem))] flex-col overflow-hidden rounded-2xl border border-b-2 bg-popover text-popover-foreground shadow-2xl duration-150 motion-safe:animate-in motion-safe:fade-in motion-safe:slide-in-from-bottom-2"
        >
          <header className="flex items-center gap-2.5 border-b bg-muted/40 px-3.5 py-3">
            <span className="grid size-8 shrink-0 place-items-center rounded-xl bg-primary/10 text-primary">
              <DIconSparkles className="size-4" />
            </span>
            <div className="min-w-0 flex-1">
              <h2 className="truncate text-sm leading-tight font-semibold">{t("assistant.title")}</h2>
              <p className="truncate text-xs text-muted-foreground">{t("assistant.subtitle")}</p>
            </div>
            {messages.length > 0 && (
              <Button type="button" variant="ghost" size="icon-sm" aria-label={t("assistant.reset")} title={t("assistant.reset")} onClick={reset}>
                <DIconUndo />
              </Button>
            )}
            <Button type="button" variant="ghost" size="icon-sm" aria-label={t("action.close")} title={t("action.close")} onClick={() => setOpen(false)}>
              <DIconClose />
            </Button>
          </header>

          <div className="max-h-80 space-y-3 overflow-y-auto p-3.5 text-sm">
            <div className="max-w-[88%] rounded-2xl rounded-tl-sm bg-muted/70 px-3.5 py-2.5 leading-relaxed text-foreground">
              {t("assistant.welcome")}
            </div>

            {messages.length === 0 && (
              <div className="flex flex-wrap gap-1.5 pt-1">
                {quickQuestions(language).map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => ask(item.question)}
                    className="cursor-pointer rounded-full border bg-background px-3 py-1.5 text-left text-xs font-medium text-foreground transition-colors hover:border-primary/40 hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                  >
                    {item.question}
                  </button>
                ))}
              </div>
            )}

            {messages.map((msg) =>
              msg.role === "user" ? (
                <div key={msg.id} className="flex justify-end">
                  <div className="max-w-[85%] rounded-2xl rounded-tr-sm bg-primary px-3.5 py-2 text-primary-foreground break-words">
                    {msg.text}
                  </div>
                </div>
              ) : (
                <div key={msg.id} className="max-w-[88%] space-y-2 rounded-2xl rounded-tl-sm bg-muted/70 px-3.5 py-2.5 leading-relaxed text-foreground">
                  <p className="break-words">{msg.reply.text}</p>
                  {msg.reply.link && (
                    <Link
                      href={msg.reply.link.href}
                      onClick={() => setOpen(false)}
                      className={cn(buttonVariants({ variant: "outline", size: "sm" }), "bg-background")}
                    >
                      {msg.reply.link.label}
                      <DIconArrowRight />
                    </Link>
                  )}
                </div>
              ),
            )}
            <div ref={endRef} />
          </div>

          <form onSubmit={submit} className="flex items-center gap-2 border-t bg-muted/30 p-2.5">
            <input
              ref={inputRef}
              type="text"
              aria-label={t("assistant.input")}
              placeholder={t("assistant.placeholder")}
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              className="h-9 min-w-0 flex-1 rounded-xl border bg-background px-3 text-sm outline-none placeholder:text-muted-foreground focus-visible:ring-2 focus-visible:ring-ring"
            />
            <Button type="submit" size="icon" className="shrink-0 rounded-xl" aria-label={t("assistant.send")} disabled={!draft.trim()}>
              <DIconArrowRight />
            </Button>
          </form>
        </section>
      )}

      <Button
        type="button"
        size="lg"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        className="h-11 rounded-full px-4 shadow-lg"
      >
        {open ? <DIconClose /> : <DIconSparkles />}
        <span>{t("assistant.title")}</span>
      </Button>
    </div>
  );
}
