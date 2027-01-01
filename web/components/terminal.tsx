"use client";

import "@xterm/xterm/css/xterm.css";
import { DIconArrowRight, DIconPackage, DIconServer, DIconTerminal } from "@dokedu/icons/react";
import { useEffect, useRef, useState } from "react";
import { Field } from "@/components/field";
import { FormDialog } from "@/components/form-dialog";
import { LoadError } from "@/components/load-error";
import { PageHeader } from "@/components/page-header";
import { SearchInput } from "@/components/search-input";
import { Button } from "@/components/ui/button";
import { api, ApiError } from "@/lib/api";
import { useText } from "@/lib/language";
import { useLoaded } from "@/lib/loaded";
import { matches } from "@/lib/search";

type Target = { id: string; name: string };
const host = { id: "localhost", name: "localhost" };

export function TerminalPage() {
  const t = useText();
  const { data, error, reload } = useLoaded(api.targets, () => 15000);
  const [search, setSearch] = useState("");
  const [target, setTarget] = useState<Target>();
  const groups = [
    { title: t("menu.servers"), icon: DIconServer, items: [host] },
    { title: t("terminal.containers"), icon: DIconPackage, items: data?.containers ?? [] },
  ].map(group => ({ ...group, items: group.items.filter(item => matches(item.name, search)) }));

  return <>
    <PageHeader title={t("menu.terminal")} below={t("terminal.description")} />
    {target ? <TerminalSession target={target} close={() => { setTarget(undefined); void reload(); }} /> :
      <section className="min-w-0 rounded-2xl border border-b-2 bg-muted/50 p-1.5">
        <header className="flex flex-wrap items-center justify-between gap-3 px-2.5 py-2.5">
          <h2 className="text-sm font-semibold">{t("terminal.start")}</h2>
          <div className="w-full sm:w-64"><SearchInput label={t("terminal.filter")} value={search} onChange={setSearch} /></div>
        </header>
        <div className="max-h-[min(58dvh,38rem)] divide-y overflow-y-auto rounded-xl border bg-card shadow-xs">
          {error ? <div className="p-4"><LoadError problem={error} onRetry={reload} /></div> :
            !data ? <div className="mx-4 my-5 h-12 animate-pulse rounded-lg bg-muted" /> :
            groups.every(g => !g.items.length) ? <p className="p-6 text-center text-sm text-muted-foreground">{t("terminal.empty")}</p> :
            groups.map(({title, icon: Icon, items}) => (items.length || !search) ? (
              <section key={title} className="p-1.5">
                <h3 className="flex items-center gap-2 px-2.5 py-2 text-xs font-medium text-muted-foreground">
                  {title}<span className="rounded-full bg-muted px-1.5 py-0.5 tabular-nums">{items.length}</span>
                </h3>
                {items.map(item => (
                  <button type="button" key={item.id} onClick={() => setTarget(item)}
                    className="group flex w-full cursor-pointer items-center gap-3 rounded-lg px-2.5 py-3 text-left text-sm font-medium hover:bg-muted/70 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset">
                    <Icon className="size-4 shrink-0 text-muted-foreground group-hover:text-primary" />
                    <span className="min-w-0 flex-1 break-all">{item.name}</span>
                    <DIconArrowRight className="size-4 shrink-0 text-muted-foreground/60 group-hover:text-primary" />
                  </button>
                ))}
                {!items.length && !data.docker && <p className="px-2.5 py-3 text-sm text-muted-foreground">{t("error.docker_unavailable")}</p>}
              </section>
            ) : null)}
        </div>
      </section>}
  </>;
}

export function TerminalSession({ target, close }: { target: Target; close: () => void }) {
  const t = useText();
  const password = useRef<HTMLInputElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const cleanup = useRef<() => void>(() => {});
  const [status, setStatus] = useState<"password" | "active" | "closed">("password");
  useEffect(() => () => cleanup.current(), []);

  async function connect() {
    const [{ Terminal }, { FitAddon }] = await Promise.all([import("@xterm/xterm"), import("@xterm/addon-fit")]);
    if (!panel.current) return;
    const term = new Terminal({ cursorBlink: true, fontSize: 14, theme: { background: "#101617", foreground: "#e1ebe9", cursor: "#69d5be" } });
    const fit = new FitAddon();
    term.loadAddon(fit);
    const base = process.env.NEXT_PUBLIC_DEV_API_ORIGIN ? new URL(process.env.NEXT_PUBLIC_DEV_API_ORIGIN) : new URL(location.href);
    base.pathname = "/api/terminal/" + target.id;
    base.search = "";
    base.protocol = base.protocol === "https:" ? "wss:" : "ws:";
    const socket = new WebSocket(base.href);
    socket.binaryType = "arraybuffer";
    const observer = new ResizeObserver(() => fit.fit());
    cleanup.current = () => {
      socket.onopen = socket.onmessage = socket.onclose = null;
      socket.close();
      observer.disconnect();
      term.dispose();
    };
    await new Promise<void>((resolve, reject) => {
      let ready = false;
      socket.onopen = () => {
        socket.onopen = null;
        if (password.current) socket.send(password.current.value);
      };
      socket.onmessage = event => {
        if (event.data === "ready") {
          ready = true;
          setStatus("active");
          term.open(panel.current!);
          term.onData(data => { if (socket.readyState === WebSocket.OPEN) socket.send(new TextEncoder().encode(data)); });
          term.onResize(({ rows, cols }) => { if (socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify({rows, cols})); });
          observer.observe(panel.current!);
          requestAnimationFrame(() => { if (panel.current) { fit.fit(); term.focus(); } });
          resolve();
        } else if (event.data instanceof ArrayBuffer) term.write(new Uint8Array(event.data));
      };
      socket.onclose = event => {
        observer.disconnect();
        if (!ready) {
          term.dispose();
          reject(new ApiError(0, event.code === 4001 ? "login_wrong" : "terminal_failed"));
        } else {
          term.options.disableStdin = true;
          setStatus("closed");
        }
      };
    });
  }

  return <>
    {status === "password" && <FormDialog icon={DIconTerminal} title={t("terminal.start")} text={t("terminal.password", {name:target.name})}
      submitLabel={t("terminal.connect")} onSubmit={connect} onClose={close}>
      {() => <Field ref={password} type="password" name="terminal-password" label={t("login.password")} required autoComplete="current-password" />}
    </FormDialog>}
    <section className="min-w-0 rounded-2xl border bg-muted/50 p-1.5">
      <header className="flex items-center gap-3 px-3 py-2 text-sm font-medium">
        <DIconTerminal className="size-4 shrink-0" />
        <span className="min-w-0 flex-1 break-all">{target.name}</span>
        {status === "closed" && <span role="status">{t("terminal.closed")}</span>}
        <Button variant="outline" onClick={close}>{t("action.close")}</Button>
      </header>
      <div className="h-[60dvh] overflow-hidden rounded-xl bg-[#101617] p-3"><div ref={panel} className="h-full" /></div>
    </section>
  </>;
}
