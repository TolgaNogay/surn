import { DIconBox, DIconFolderGit, DIconKey } from "@dokedu/icons/react";
import Image from "next/image";
import { ProviderIcon } from "@/components/provider-icon";

const DOCKERFILE_TAG = "DF";
const COMPOSE_TAG = "YM";

function DockerWhale({ accent = "#2496ED", badge }: { accent?: string; badge?: "file" | "compose" | "image" }) {
  return (
    <span className="relative grid size-9 shrink-0 place-items-center rounded-lg border bg-background">
      <svg viewBox="0 0 24 24" aria-hidden="true" className="size-5">
        <path
          fill={accent}
          d="M13.98 11.08h2.12V9h-2.12v2.08Zm-2.54 0h2.12V9h-2.12v2.08Zm-2.54 0h2.12V9H8.9v2.08Zm-2.55 0h2.12V9H6.35v2.08Zm2.55-2.5h2.12V6.5H8.9v2.08Zm2.54 0h2.12V6.5h-2.12v2.08Zm2.54-2.5h-2.12V4h2.12v2.08ZM22.4 11.9c-.48-.34-1.57-.46-2.4-.28-.1-.84-.66-1.58-1.36-2.06l-.46-.3-.3.44c-.4.6-.52 1.46-.35 2.16.12.46.36.86.68 1.15-.44.24-.98.36-1.55.36H2.18l-.04.46c-.12 1.56.34 3.16 1.24 4.38 1.04 1.4 2.58 2.18 4.64 2.18 4.42 0 7.72-2.04 9.26-5.76.62.02 1.94.02 2.62-1.26.06-.1.4-.74.5-.98l.14-.32-.14-.17Z"
        />
      </svg>
      {badge === "file" && (
        <span className="absolute -right-1 -bottom-1 rounded bg-sky-600 px-1 text-[8px] font-bold leading-tight text-white">{DOCKERFILE_TAG}</span>
      )}
      {badge === "compose" && (
        <span className="absolute -right-1 -bottom-1 rounded bg-indigo-600 px-1 text-[8px] font-bold leading-tight text-white">{COMPOSE_TAG}</span>
      )}
    </span>
  );
}

function BrandTile({ children }: { children: React.ReactNode }) {
  return <span className="grid size-9 shrink-0 place-items-center rounded-lg border bg-background">{children}</span>;
}

export function ServiceIcon({ id, category }: { id?: string; category?: string }) {
  switch (id) {
    case "pursae":
      return (
        <BrandTile>
          <Image src="/pursae.svg" alt="Pursae" width={24} height={24} unoptimized className="size-6" />
        </BrandTile>
      );
    case "github-app":
      return (
        <BrandTile>
          <ProviderIcon id="github" className="size-4.5" />
        </BrandTile>
      );
    case "gitlab-app":
      return (
        <BrandTile>
          <ProviderIcon id="gitlab" className="size-4.5" />
        </BrandTile>
      );
    case "authentik":
      return (
        <BrandTile>
          <ProviderIcon id="authentik" className="size-4.5" />
        </BrandTile>
      );
    case "gitea-app":
    case "gitea":
      return (
        <BrandTile>
          <svg viewBox="0 0 24 24" aria-hidden="true" className="size-5">
            <path fill="#609926" d="M5 7h11a3.5 3.5 0 0 1 0 7h-1.1A5.5 5.5 0 0 1 9.5 18H8A4.5 4.5 0 0 1 3.5 13.5V8.5A1.5 1.5 0 0 1 5 7Zm11 2v3h.2a1.5 1.5 0 0 0 0-3H16Z" />
            <circle cx="9.5" cy="12" r="1.4" fill="#fff" />
          </svg>
        </BrandTile>
      );
    case "private-git-ssh":
      return (
        <span className="grid size-9 shrink-0 place-items-center rounded-lg border bg-background text-amber-600 dark:text-amber-400">
          <DIconKey className="size-4.5" />
        </span>
      );
    case "public-git":
    case "git":
      return (
        <BrandTile>
          <svg viewBox="0 0 24 24" aria-hidden="true" className="size-5">
            <path
              fill="#F05032"
              d="M21.62 11.1 12.9 2.38a1.3 1.3 0 0 0-1.84 0L9.22 4.22l2.33 2.33a1.54 1.54 0 0 1 1.95 1.96l2.25 2.25a1.55 1.55 0 1 1-.93.88l-2.1-2.1v5.52a1.55 1.55 0 1 1-1.28-.04V9.4a1.55 1.55 0 0 1-.84-2.03L8.3 5.07 2.38 11a1.3 1.3 0 0 0 0 1.84l8.72 8.72a1.3 1.3 0 0 0 1.84 0l8.68-8.62a1.3 1.3 0 0 0 0-1.84Z"
            />
          </svg>
        </BrandTile>
      );
    case "dockerfile":
      return <DockerWhale badge="file" />;
    case "docker-compose":
    case "compose":
      return <DockerWhale badge="compose" />;
    case "docker-image":
    case "image":
      return <DockerWhale />;

    // Databases
    case "postgresql":
      return (
        <BrandTile>
          <svg viewBox="0 0 24 24" aria-hidden="true" className="size-5">
            <path
              fill="#336791"
              d="M17.2 4.4c-1.7-.9-3.6-.8-5.2-.1-1.6-.7-3.5-.8-5.2.1C4.5 5.6 3.5 8.5 4.4 11.4c.5 1.7 1.7 3.2 3.1 4.1.2.1.4.2.5.4v2.9c0 1 .8 1.8 1.8 1.8.8 0 1.5-.5 1.7-1.3l.5-1.7.5 1.7c.2.8.9 1.3 1.7 1.3 1 0 1.8-.8 1.8-1.8v-2.9c.1-.2.3-.3.5-.4 1.4-.9 2.6-2.4 3.1-4.1.9-2.9-.1-5.8-2.4-7Z"
            />
            <circle cx="9.2" cy="9.4" r="1" fill="#fff" />
            <circle cx="14.8" cy="9.4" r="1" fill="#fff" />
          </svg>
        </BrandTile>
      );
    case "mysql":
      return (
        <BrandTile>
          <svg viewBox="0 0 24 24" aria-hidden="true" className="size-5">
            <path
              fill="#00758F"
              d="M19.5 16.8c-1.6-.5-2.8-1.5-3.9-2.8-1-1.2-1.8-2.7-3-3.7-.7-.6-1.6-.9-2.5-.8-.8.1-1.6.5-2.1 1.2l-1-.5c.9-1.4 2.5-2.2 4.1-2 1.4.1 2.7.9 3.6 1.9 1 1.1 1.7 2.5 2.7 3.6.7.8 1.6 1.4 2.6 1.8l-.5 1.3Zm-8.8-2.3c-1.8 0-3.3 1-4.2 2.4l-1.5-.5c1.1-2 3.2-3.3 5.7-3.3 1.5 0 3 .5 4.1 1.5l-.9 1c-.9-.7-2-1.1-3.2-1.1Z"
            />
            <circle cx="7.4" cy="11.2" r="1.2" fill="#F29111" />
          </svg>
        </BrandTile>
      );
    case "mariadb":
      return (
        <BrandTile>
          <svg viewBox="0 0 24 24" aria-hidden="true" className="size-5">
            <path
              fill="#003545"
              d="M4 17c1.6-2.8 4.4-5.2 8-5.7 1.2-.2 2.3-.9 3-2 .5-.8 1.5-1.4 2.5-1.3 1 .1 1.9.7 2.2 1.6.2.6-.2 1.3-.8 1.4-.9.2-1.6.8-2 1.6-.7 1.4-2 2.7-3.8 3.6-1.7.9-3.9 1.3-6.6 1.3-.8 0-1.7-.2-2.5-.5Z"
            />
            <circle cx="17.2" cy="9.7" r="0.8" fill="#C0765A" />
          </svg>
        </BrandTile>
      );
    case "redis":
      return (
        <BrandTile>
          <svg viewBox="0 0 24 24" aria-hidden="true" className="size-5">
            <path fill="#DC382D" d="m12 3 9 4.2-9 4.3-9-4.3L12 3Zm-9 7.2 9 4.3 9-4.3v2.5l-9 4.3-9-4.3v-2.5Zm0 4.8 9 4.3 9-4.3v2.5L12 21.8l-9-4.3V15Z" />
          </svg>
        </BrandTile>
      );
    case "keydb":
      return (
        <BrandTile>
          <svg viewBox="0 0 24 24" aria-hidden="true" className="size-5">
            <path fill="#EAB308" d="M12 2.5 20.2 7v10L12 21.5 3.8 17V7L12 2.5Zm0 4.2A3.3 3.3 0 0 0 8.7 10c0 1.4.9 2.6 2.1 3.1V17h2.4v-3.9a3.3 3.3 0 0 0-1.2-6.4Z" />
          </svg>
        </BrandTile>
      );
    case "dragonfly":
      return (
        <BrandTile>
          <svg viewBox="0 0 24 24" aria-hidden="true" className="size-5">
            <path fill="#0EA5E9" d="M12 4a1.5 1.5 0 0 1 1.5 1.5V20a1.5 1.5 0 0 1-3 0V5.5A1.5 1.5 0 0 1 12 4ZM3 8c3.4 0 6.2 1.1 7.6 2.7H4.2A1.2 1.2 0 0 1 3 9.5V8Zm18 0v1.5a1.2 1.2 0 0 1-1.2 1.2h-6.4C14.8 9.1 17.6 8 21 8ZM4.5 12.2h6c-1.2 1.3-3.4 2.1-6 2.1v-2.1Zm9 0h6v2.1c-2.6 0-4.8-.8-6-2.1Z" />
          </svg>
        </BrandTile>
      );
    case "mongodb":
      return (
        <BrandTile>
          <svg viewBox="0 0 24 24" aria-hidden="true" className="size-5">
            <path fill="#47A248" d="M12.3 2.5c-.2.3-.4.6-.7 1-2.8 3.2-4.6 6.2-4.6 9.5 0 3.4 2 6.2 4.6 7.4v2.1h1v-2.1c2.6-1.2 4.6-4 4.6-7.4 0-3.3-1.8-6.3-4.6-9.5l-.3-1Z" />
            <path fill="#B8E986" d="M12 5.4v14.8c2-.9 3.6-3.4 3.6-6.9 0-2.6-1.3-5.2-3.6-7.9Z" opacity=".45" />
          </svg>
        </BrandTile>
      );
    case "clickhouse":
      return (
        <BrandTile>
          <svg viewBox="0 0 24 24" aria-hidden="true" className="size-5">
            <rect x="3" y="4" width="2.6" height="16" rx="0.6" fill="#FF0000" />
            <rect x="3" y="4" width="2.6" height="13.5" rx="0.6" fill="#FFCC01" />
            <rect x="7.4" y="4" width="2.6" height="16" rx="0.6" fill="#FFCC01" />
            <rect x="11.8" y="4" width="2.6" height="16" rx="0.6" fill="#FFCC01" />
            <rect x="16.2" y="4" width="2.6" height="16" rx="0.6" fill="#FFCC01" />
            <rect x="20.4" y="9.5" width="2" height="5" rx="0.6" fill="#FFCC01" />
          </svg>
        </BrandTile>
      );
    case "sqlite":
      return (
        <BrandTile>
          <svg viewBox="0 0 24 24" aria-hidden="true" className="size-5">
            <rect x="4" y="3" width="16" height="18" rx="3" fill="#0F80CC" />
            <path fill="#fff" d="M15.8 6.5c-3.3 1.4-6.3 5.2-7 11l1.7.3c.6-4.2 2.9-7.6 5.9-9.4l-.6-1.9Z" />
          </svg>
        </BrandTile>
      );

    // 1-Click Services
    case "wordpress":
      return (
        <BrandTile>
          <svg viewBox="0 0 24 24" aria-hidden="true" className="size-5">
            <circle cx="12" cy="12" r="9.5" fill="#21759B" />
            <path
              fill="#fff"
              d="M5.2 9.4h2l2.1 6.1 1.4-4.2-.9-1.9h2l2.1 6.1 1.3-4.3c.3-.8.1-1.5-.3-2.1-.3-.4-.6-.9-.6-1.4 0-.7.5-1.2 1.1-1.2 1.1 0 1.9 1.1 1.9 2.6 0 .8-.2 1.7-.6 2.9l-2 5.9h-1.6l-1.9-5.3-1.9 5.3H8.2L5.2 9.4Z"
            />
          </svg>
        </BrandTile>
      );
    case "dashy":
      return (
        <BrandTile>
          <svg viewBox="0 0 24 24" aria-hidden="true" className="size-5">
            <rect x="3" y="3" width="8" height="8" rx="2" fill="#00CCB4" />
            <rect x="13" y="3" width="8" height="5" rx="1.5" fill="#0EA5E9" />
            <rect x="13" y="10" width="8" height="11" rx="2" fill="#8B5CF6" />
            <rect x="3" y="13" width="8" height="8" rx="2" fill="#14B8A6" />
          </svg>
        </BrandTile>
      );
    case "umami":
      return (
        <BrandTile>
          <svg viewBox="0 0 24 24" aria-hidden="true" className="size-5">
            <path fill="currentColor" d="M3.5 13a8.5 8.5 0 0 1 17 0h-17Z" />
            <path fill="currentColor" d="M12 13v5a2 2 0 1 1-4 0v-1h1.6v1a.4.4 0 1 0 .8 0v-5H12Z" />
          </svg>
        </BrandTile>
      );
    case "home-assistant":
      return (
        <BrandTile>
          <svg viewBox="0 0 24 24" aria-hidden="true" className="size-5">
            <path fill="#18BCF2" d="M12 3 3.5 11v9.5a1 1 0 0 0 1 1h15a1 1 0 0 0 1-1V11L12 3Z" />
            <path stroke="#fff" strokeWidth="1.6" strokeLinecap="round" d="M12 19v-7m0 3-3-3m3 4 3-3" />
            <circle cx="9" cy="12" r="1.1" fill="#fff" />
            <circle cx="15" cy="13" r="1.1" fill="#fff" />
            <circle cx="12" cy="10.5" r="1.1" fill="#fff" />
          </svg>
        </BrandTile>
      );
    case "jellyfin":
      return (
        <BrandTile>
          <svg viewBox="0 0 24 24" aria-hidden="true" className="size-5">
            <defs>
              <linearGradient id="jf-grad" x1="0" y1="0" x2="1" y2="1">
                <stop offset="0%" stopColor="#AA5CC3" />
                <stop offset="100%" stopColor="#00A4DC" />
              </linearGradient>
            </defs>
            <path fill="url(#jf-grad)" d="M12 3.2c-2.3 0-8.6 11.4-7.5 13.7C5.6 19.2 18.4 19.2 19.5 16.9 20.6 14.6 14.3 3.2 12 3.2Z" />
            <path fill="#fff" d="M12 9.4c-1 0-3.6 4.7-3.1 5.7.5 1 5.7 1 6.2 0 .5-1-2.1-5.7-3.1-5.7Z" />
          </svg>
        </BrandTile>
      );
    case "n8n":
      return (
        <BrandTile>
          <svg viewBox="0 0 24 24" aria-hidden="true" className="size-5">
            <path stroke="#EA4B71" strokeWidth="2" strokeLinecap="round" d="M6 12h4.5l2.5-4h4.5M10.5 12l2.5 4h4.5" />
            <circle cx="5" cy="12" r="2.2" fill="#EA4B71" />
            <circle cx="18.5" cy="8" r="2.2" fill="#EA4B71" />
            <circle cx="18.5" cy="16" r="2.2" fill="#EA4B71" />
          </svg>
        </BrandTile>
      );
    case "nextcloud":
      return (
        <BrandTile>
          <svg viewBox="0 0 24 24" aria-hidden="true" className="size-5">
            <circle cx="12" cy="12" r="4.2" fill="none" stroke="#0082C9" strokeWidth="2.3" />
            <circle cx="5.7" cy="12" r="2.6" fill="none" stroke="#0082C9" strokeWidth="2.1" />
            <circle cx="18.3" cy="12" r="2.6" fill="none" stroke="#0082C9" strokeWidth="2.1" />
          </svg>
        </BrandTile>
      );
    case "ntfy":
      return (
        <BrandTile>
          <svg viewBox="0 0 24 24" aria-hidden="true" className="size-5">
            <path fill="#338574" d="M4 5.5A2.5 2.5 0 0 1 6.5 3h11A2.5 2.5 0 0 1 20 5.5v9A2.5 2.5 0 0 1 17.5 17H9l-4.2 3.4c-.4.3-.8 0-.8-.5V5.5Z" />
            <path stroke="#fff" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" d="m8 8 3 2.5L8 13m5 0h3" />
          </svg>
        </BrandTile>
      );
    case "pi-hole":
      return (
        <BrandTile>
          <svg viewBox="0 0 24 24" aria-hidden="true" className="size-5">
            <path fill="#96060C" d="M12 3 4.5 6.2v5.4c0 4.7 3.2 8.7 7.5 9.9 4.3-1.2 7.5-5.2 7.5-9.9V6.2L12 3Z" />
            <circle cx="12" cy="12" r="3.4" fill="#fff" />
            <circle cx="12" cy="12" r="1.4" fill="#96060C" />
          </svg>
        </BrandTile>
      );
    case "strapi":
      return (
        <BrandTile>
          <svg viewBox="0 0 24 24" aria-hidden="true" className="size-5">
            <path fill="#4945FF" d="M5 4h14v7h-7v7H5v-7h7V4H5Z" />
            <path fill="#9795FF" d="M5 4h7v7H5V4Zm7 7h7v7h-7v-7Z" opacity=".6" />
          </svg>
        </BrandTile>
      );
    case "supabase":
      return (
        <BrandTile>
          <svg viewBox="0 0 24 24" aria-hidden="true" className="size-5">
            <path fill="#3ECF8E" d="M13.5 21.3c-.6.7-1.8.3-1.8-.6v-7.4h7.4c1.3 0 2 1.5 1.1 2.5l-6.7 5.5Z" />
            <path fill="#3ECF8E" d="M10.5 2.7c.6-.7 1.8-.3 1.8.6v7.4H4.9c-1.3 0-2-1.5-1.1-2.5l6.7-5.5Z" opacity=".75" />
          </svg>
        </BrandTile>
      );
    case "uptime-kuma":
      return (
        <BrandTile>
          <svg viewBox="0 0 24 24" aria-hidden="true" className="size-5">
            <circle cx="12" cy="12" r="9.2" fill="#5CDD8B" />
            <path fill="none" stroke="#fff" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" d="M6.5 12.5h2.7l1.8-3.5 2.4 6 1.8-2.5h2.5" />
          </svg>
        </BrandTile>
      );
    case "wg-easy":
      return (
        <BrandTile>
          <svg viewBox="0 0 24 24" aria-hidden="true" className="size-5">
            <circle cx="12" cy="12" r="9.2" fill="#88171A" />
            <path fill="none" stroke="#fff" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" d="M7.5 14.5c0-3.2 2-5.5 4.7-5.5 2.1 0 3.3 1.3 3.3 2.8 0 1.8-1.5 2.7-2.8 2.7-.9 0-1.5-.5-1.5-1.2 0-.8.7-1.3 1.5-1.3m-4.7 4.2 8.2-6" />
          </svg>
        </BrandTile>
      );
    case "activepieces":
      return (
        <BrandTile>
          <svg viewBox="0 0 24 24" aria-hidden="true" className="size-5">
            <rect x="4" y="4" width="7" height="16" rx="2" fill="#6E41E2" />
            <rect x="13" y="4" width="7" height="7" rx="2" fill="#6E41E2" />
            <circle cx="16.5" cy="16.5" r="3.5" fill="#A78BFA" />
          </svg>
        </BrandTile>
      );
    case "actualbudget":
      return (
        <BrandTile>
          <svg viewBox="0 0 24 24" aria-hidden="true" className="size-5">
            <rect x="4" y="5" width="16" height="14" rx="3" fill="#7C3AED" />
            <path stroke="#fff" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" d="m8.5 14.5 2.8-5 2.5 3.5 2.2-3" />
          </svg>
        </BrandTile>
      );
    case "anythingllm":
      return (
        <BrandTile>
          <svg viewBox="0 0 24 24" aria-hidden="true" className="size-5">
            <rect x="4" y="4" width="16" height="16" rx="4" fill="currentColor" />
            <path stroke="#fff" strokeWidth="2.1" strokeLinecap="round" d="M8.5 15.5 12 8l3.5 7.5M9.8 13.5h4.4" className="dark:stroke-slate-900" />
          </svg>
        </BrandTile>
      );
    case "appsmith":
      return (
        <BrandTile>
          <svg viewBox="0 0 24 24" aria-hidden="true" className="size-5">
            <path fill="#F86A2B" d="M12 3.5 4 19h4.4l3.6-7.2L15.6 19H20L12 3.5Z" />
          </svg>
        </BrandTile>
      );
    case "audiobookshelf":
      return (
        <BrandTile>
          <svg viewBox="0 0 24 24" aria-hidden="true" className="size-5">
            <path fill="#B45309" d="M4.5 13a7.5 7.5 0 0 1 15 0v5a2 2 0 0 1-2 2h-1.5v-6.5h2A5.5 5.5 0 0 0 6.5 13.5h2V20H7a2 2 0 0 1-2.5-2v-5Z" />
          </svg>
        </BrandTile>
      );
    case "directus":
      return (
        <BrandTile>
          <svg viewBox="0 0 24 24" aria-hidden="true" className="size-5">
            <path fill="#6644FF" d="M19 9.5c-1.5-2.6-4.5-4.3-7.6-4-1-.9-2.4-1.5-3.9-1.5.5 1.3.4 2.8-.3 4-1.5 1.6-2.2 3.8-1.7 6 .6 2.8 3.1 4.9 6.1 5h4.6c1.5 0 2.8-1.2 2.8-2.7 0-.8-.3-1.5-.8-2 .9-1.4 1.4-3.2.8-4.8Z" />
          </svg>
        </BrandTile>
      );
    case "ghost":
      return (
        <BrandTile>
          <svg viewBox="0 0 24 24" aria-hidden="true" className="size-5">
            <rect x="4" y="4" width="6.5" height="3.2" rx="1" fill="currentColor" />
            <rect x="13" y="4" width="7" height="3.2" rx="1" fill="currentColor" />
            <rect x="4" y="10.4" width="16" height="3.2" rx="1" fill="currentColor" />
            <rect x="4" y="16.8" width="9" height="3.2" rx="1" fill="currentColor" />
            <rect x="15.5" y="16.8" width="4.5" height="3.2" rx="1" fill="currentColor" />
          </svg>
        </BrandTile>
      );
    case "grafana":
      return (
        <BrandTile>
          <svg viewBox="0 0 24 24" aria-hidden="true" className="size-5">
            <path fill="#F46800" d="M12 3a9 9 0 1 0 9 9c0-2.6-1.1-5-2.9-6.6-.4 1-.2 2.1.3 3-1.6-.6-3-1.7-3.8-3.4-.3 1.4.2 2.8 1.1 3.9a5.2 5.2 0 1 1-4.8-1.9c.2-.9.6-1.9 1.1-3C12 3.3 12 3 12 3Z" />
          </svg>
        </BrandTile>
      );
    case "memos":
      return (
        <BrandTile>
          <svg viewBox="0 0 24 24" aria-hidden="true" className="size-5">
            <rect x="4" y="4" width="16" height="16" rx="3" fill="#0D9488" />
            <path stroke="#fff" strokeWidth="2" strokeLinecap="round" d="M8 9h8M8 12.5h8M8 16h5" />
          </svg>
        </BrandTile>
      );
    case "metabase":
      return (
        <BrandTile>
          <svg viewBox="0 0 24 24" aria-hidden="true" className="size-5">
            {[6, 12, 18].map((x) =>
              [6, 10, 14, 18].map((y) => (
                <circle key={`${x}-${y}`} cx={x} cy={y} r="1.4" fill="#509EE3" />
              )),
            )}
            <circle cx="9" cy="9" r="1.4" fill="#509EE3" />
            <circle cx="15" cy="9" r="1.4" fill="#509EE3" />
          </svg>
        </BrandTile>
      );
    case "minio":
      return (
        <BrandTile>
          <svg viewBox="0 0 24 24" aria-hidden="true" className="size-5">
            <path fill="#C72C48" d="M12 4 4.5 19h3.3l4.2-8.4L16.2 19h3.3L12 4Z" />
          </svg>
        </BrandTile>
      );
    case "paperless-ngx":
      return (
        <BrandTile>
          <svg viewBox="0 0 24 24" aria-hidden="true" className="size-5">
            <path fill="#17541F" d="M6 3.5h8.5L19 8v12.5H6v-17Z" />
            <path fill="#86EFAC" d="M9.5 16.5c.4-3.3 2.7-5.6 5.5-6.2-.5 3.1-2.5 5.4-5.5 6.2Z" />
          </svg>
        </BrandTile>
      );
    case "pocketbase":
      return (
        <BrandTile>
          <svg viewBox="0 0 24 24" aria-hidden="true" className="size-5">
            <rect x="4" y="4" width="16" height="16" rx="4" fill="currentColor" />
            <circle cx="12" cy="12" r="3.6" fill="#fff" className="dark:fill-slate-900" />
          </svg>
        </BrandTile>
      );
    case "portainer":
      return (
        <BrandTile>
          <svg viewBox="0 0 24 24" aria-hidden="true" className="size-5">
            <circle cx="12" cy="12" r="8" fill="none" stroke="#13BEF9" strokeWidth="2.2" />
            <circle cx="12" cy="12" r="2.2" fill="#13BEF9" />
            <path stroke="#13BEF9" strokeWidth="2" strokeLinecap="round" d="M12 4v16M4 12h16M6.3 6.3l11.4 11.4M17.7 6.3 6.3 17.7" />
          </svg>
        </BrandTile>
      );
    case "searxng":
      return (
        <BrandTile>
          <svg viewBox="0 0 24 24" aria-hidden="true" className="size-5">
            <circle cx="11" cy="11" r="6" fill="none" stroke="#3050FF" strokeWidth="2.4" />
            <path stroke="#3050FF" strokeWidth="2.6" strokeLinecap="round" d="m15.6 15.6 4.4 4.4" />
          </svg>
        </BrandTile>
      );
    case "stirling-pdf":
      return (
        <BrandTile>
          <svg viewBox="0 0 24 24" aria-hidden="true" className="size-5">
            <rect x="4" y="3.5" width="16" height="17" rx="2.5" fill="#DC2626" />
            <path fill="none" stroke="#fff" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" d="M12 7.5c-1.4 2.5-3.4 6.5-3.4 8.5 0 1 1.1 1 2.2.2 1-.7 2.8-2.4 4.4-2.4 1 0 1.4 1 .5 1.8-.8.7-3.7-2-3.7-8.1Z" />
          </svg>
        </BrandTile>
      );
    case "vaultwarden":
      return (
        <BrandTile>
          <svg viewBox="0 0 24 24" aria-hidden="true" className="size-5">
            <path fill="#175DDC" d="M12 3 4.5 6.2v5.4c0 4.7 3.2 8.7 7.5 9.9 4.3-1.2 7.5-5.2 7.5-9.9V6.2L12 3Z" />
            <path fill="none" stroke="#fff" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" d="m9 9 3 7.5L15 9" />
          </svg>
        </BrandTile>
      );
    default:
      return (
        <span className="grid size-9 shrink-0 place-items-center rounded-lg border bg-background text-muted-foreground">
          {category === "git" ? <DIconFolderGit className="size-4.5" /> : <DIconBox className="size-4.5" />}
        </span>
      );
  }
}
