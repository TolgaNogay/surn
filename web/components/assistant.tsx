"use client";

import { DIconArrowRight, DIconClose, DIconBot, DIconUndo } from "@dokedu/icons/react";
import Link from "next/link";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { Button, buttonVariants } from "@/components/ui/button";
import { answerQuestion, quickQuestions, type AssistantReply } from "@/lib/assistant";
import { useLanguage, useText } from "@/lib/language";
import { cn } from "@/lib/utils";

type Message =
  | { id: number; role: "user"; text: string }
  | { id: number; role: "assistant"; reply: AssistantReply; writing?: boolean };

export function Assistant() {
  const t = useText();
  const { language } = useLanguage();
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState("");
  const [messages, setMessages] = useState<Message[]>([]);
  const [pending, setPending] = useState<{ id: number; reply: AssistantReply } | null>(null);
  const busyRef = useRef(false);
  const scrollRef = useRef<HTMLDivElement>(null);
  const followRef = useRef(true);
  const nextId = useRef(1);
  const endRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    if (!followRef.current) return;
    const area = scrollRef.current;
    if (area) area.scrollTo?.({ top: area.scrollHeight, behavior: (document.documentElement.dataset.motion === "reduced" || window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) ? "instant" : "smooth" });
  }, [messages, open]);

  useEffect(() => {
    if (!pending) return;
    const reduced = (document.documentElement.dataset.motion === "reduced" || window.matchMedia?.("(prefers-reduced-motion: reduce)").matches);
    const chars = Array.from(pending.reply.text);
    let count = 0;
    let interval: ReturnType<typeof setInterval>;
    const start = setTimeout(() => {
      const advance = () => {
        count = reduced ? chars.length : Math.min(chars.length, count + 7);
        const done = count === chars.length;
        setMessages(prev => prev.map(msg => msg.id === pending.id ? {
          id: pending.id, role: "assistant", writing: !done,
          reply: { ...pending.reply, text: chars.slice(0, count).join(""), link: done ? pending.reply.link : undefined },
        } : msg));
        if (done) {
          clearInterval(interval);
          busyRef.current = false;
          setPending(null);
        }
      };
      advance();
      if (count < chars.length) interval = setInterval(advance, 22);
    }, reduced ? 0 : 320);
    return () => { clearTimeout(start); clearInterval(interval); };
  }, [pending]);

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
    if (!text || busyRef.current) return;
    busyRef.current = true;
    followRef.current = true;
    const reply = answerQuestion(text, language);
    const userId = nextId.current++;
    const replyId = nextId.current++;
    setMessages((prev) => [...prev, { id: userId, role: "user", text }, { id: replyId, role: "assistant", writing: true, reply: { text: "" } }]);
    setPending({ id: replyId, reply });
    setDraft("");
  }

  function submit(e: FormEvent) {
    e.preventDefault();
    ask(draft);
  }

  function reset() {
    setPending(null);
    busyRef.current = false;
    followRef.current = true;
    setMessages([]);
    setDraft("");
    inputRef.current?.focus();
  }

  return (
    <div className="fixed right-5 bottom-5 z-40 flex flex-col items-end gap-3">
      <section
          aria-label={t("assistant.title")}
          aria-hidden={!open}
          inert={!open}
          className={cn(
            "absolute right-0 bottom-16 flex max-h-[calc(100dvh-6rem)] w-[min(26rem,calc(100vw-2rem))] origin-bottom-right flex-col overflow-hidden rounded-3xl border bg-popover text-popover-foreground shadow-2xl motion-safe:transition-[opacity,transform,visibility] motion-safe:duration-250 motion-safe:ease-[cubic-bezier(0.22,1,0.36,1)]",
            open ? "visible translate-y-0 scale-100 opacity-100" : "invisible pointer-events-none translate-y-3 scale-[0.97] opacity-0",
          )}
        >
          <header className="flex items-center gap-2.5 border-b bg-muted/40 px-3.5 py-3">
            <span className="grid size-8 shrink-0 place-items-center rounded-xl bg-primary/10 text-primary">
              <DIconBot className="size-4" />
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

          <div ref={scrollRef} onScroll={e => {
            const area = e.currentTarget;
            followRef.current = area.scrollHeight - area.scrollTop - area.clientHeight < 80;
          }} className="min-h-0 max-h-[min(28rem,55dvh)] space-y-4 overflow-y-auto overscroll-contain p-4 text-sm">
            <div className="max-w-[88%] rounded-2xl rounded-tl-sm bg-muted/70 px-3.5 py-2.5 leading-relaxed text-foreground">
              {t("assistant.welcome")}
            </div>

            {messages.length === 0 && (
              <div className="flex flex-wrap gap-1.5 pt-1">
                {quickQuestions(language).map((item) => (
                  <Button variant="outline"
                    key={item.id}
                    type="button"
                    onClick={() => ask(item.question)}
                    className="cursor-pointer rounded-full border bg-background px-3 py-1.5 text-left text-xs font-medium text-foreground transition-colors hover:border-primary/40 hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                  >
                    {item.question}
                  </Button>
                ))}
              </div>
            )}

            {messages.map((msg) =>
              msg.role === "user" ? (
                <div key={msg.id} className="flex justify-end motion-safe:animate-in motion-safe:fade-in motion-safe:slide-in-from-bottom-2 motion-safe:duration-200">
                  <div className="max-w-[85%] rounded-2xl rounded-tr-sm bg-primary px-3.5 py-2 text-primary-foreground break-words">
                    {msg.text}
                  </div>
                </div>
              ) : (
                <div key={msg.id} className="motion-safe:animate-in motion-safe:fade-in motion-safe:slide-in-from-bottom-2 motion-safe:duration-200 max-w-[92%] space-y-2 rounded-2xl rounded-tl-sm bg-muted/70 px-3.5 py-2.5 leading-relaxed text-foreground">
                  {msg.writing && !msg.reply.text ? <div role="status" aria-label={t("assistant.writing")} className="flex h-6 items-center gap-1.5">
                    {[0, 1, 2].map(i => <span key={i} style={{ animationDelay: `${i * 140}ms` }} className="size-1.5 rounded-full bg-primary/70 motion-safe:animate-pulse" />)}
                  </div> : <p className="break-words whitespace-pre-line">{msg.reply.text}{msg.writing && <span aria-hidden="true" className="ml-0.5 inline-block h-3.5 w-0.5 translate-y-0.5 bg-primary motion-safe:animate-pulse" />}</p>}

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
            <Button type="submit" size="icon" className="shrink-0 rounded-xl" aria-label={t("assistant.send")} disabled={!draft.trim() || !!pending}>
              <DIconArrowRight />
            </Button>
          </form>
      </section>

      <Button
        type="button"
        size="lg"
        aria-expanded={open}
        aria-label={t("assistant.title")}
        onClick={() => setOpen((v) => !v)}
        className="group h-11 gap-2.5 rounded-full border border-primary/15 bg-popover py-0 pr-4 pl-2 text-popover-foreground shadow-[0_2px_5px_#00000004,0_6px_20px_#00000008] hover:border-primary/30 hover:bg-popover hover:shadow-[0_4px_8px_#00000006,0_10px_24px_#0000000c] aria-expanded:bg-popover motion-safe:transition-[box-shadow,border-color] motion-safe:duration-200"
      >
        <span aria-hidden="true" className="grid size-7 shrink-0 place-items-center rounded-full bg-primary/10 text-primary motion-safe:transition-colors motion-safe:duration-200 group-hover:bg-primary/15">
          {open ? <DIconClose className="size-4" /> : <DIconBot className="size-4" />}
        </span>
        <span className="flex items-center gap-1.5 text-sm font-medium tracking-tight">
          <span>Surn</span>
          <span className="rounded-md bg-primary/[0.07] px-1.5 py-0.5 text-[10px] leading-none font-semibold tracking-wide text-primary">{"AI"}</span>
        </span>
      </Button>
    </div>
  );
}
