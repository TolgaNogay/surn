package docker

import (
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
	"regexp"
	"slices"
	"strings"
)

var safeArgName = regexp.MustCompile(`^[A-Za-z_][A-Za-z0-9_]*$`)

type packageJSON struct {
	Scripts         map[string]string `json:"scripts"`
	Dependencies    map[string]string `json:"dependencies"`
	DevDependencies map[string]string `json:"devDependencies"`
	Engines         struct {
		Node string `json:"node"`
	} `json:"engines"`
}

func fileExists(dir, name string) bool {
	info, err := os.Stat(filepath.Join(dir, name))
	return err == nil && info.Mode().IsRegular()
}

// detectDockerfile generates a Dockerfile for common repositories that omit one.
func detectDockerfile(dir string, opts BuildOpts) (kind, content string, err error) {
	switch {
	case fileExists(dir, "package.json"):
		return detectNodeDockerfile(dir, opts)
	case fileExists(dir, "go.mod"):
		return "Go", buildGoDockerfile(opts), nil
	case fileExists(dir, "index.html"):
		return "Static HTML", "FROM busybox:latest\nWORKDIR /www\nCOPY . .\nCMD [\"sh\", \"-c\", \"exec httpd -f -p ${PORT:-3000} -h /www\"]\n", nil
	default:
		return "", "", ErrNoDockerfile
	}
}

func buildEnvSteps(opts BuildOpts, command string) string {
	names := make([]string, 0, len(opts.Env))
	for k := range opts.Env {
		if safeArgName.MatchString(k) {
			names = append(names, k)
		}
	}
	slices.Sort(names)

	if len(names) == 0 {
		return "RUN " + command + "\n"
	}
	if opts.UseSecrets {
		mounts := make([]string, len(names))
		for i, k := range names {
			mounts[i] = "--mount=type=secret,id=" + k
		}
		return fmt.Sprintf("RUN %s \\\n  sh -c 'for s in /run/secrets/*; do [ -f \"$s\" ] && export \"$(basename \"$s\")=$(cat \"$s\")\"; done && %s'\n",
			strings.Join(mounts, " "), command)
	}
	var b strings.Builder
	for _, k := range names {
		b.WriteString("ARG ")
		b.WriteString(k)
		b.WriteByte('\n')
	}
	b.WriteString("RUN ")
	b.WriteString(command)
	b.WriteByte('\n')
	return b.String()
}

func detectNodeDockerfile(dir string, opts BuildOpts) (string, string, error) {
	raw, err := os.ReadFile(filepath.Join(dir, "package.json"))
	if err != nil {
		return "", "", ErrNoDockerfile
	}
	var pkg packageJSON
	if err := json.Unmarshal(raw, &pkg); err != nil {
		return "", "", ErrNoDockerfile
	}

	kind := "Node.js"
	if _, ok := pkg.Dependencies["next"]; ok {
		kind = "Next.js"
	}

	var b strings.Builder
	switch {
	case fileExists(dir, "bun.lockb") || fileExists(dir, "bun.lock"):
		b.WriteString("FROM oven/bun:1-alpine\nWORKDIR /app\nCOPY package.json bun.lock* ./\nRUN bun install --frozen-lockfile || bun install\nCOPY . .\n")
		if _, ok := pkg.Scripts["build"]; ok {
			b.WriteString(buildEnvSteps(opts, "bun run build"))
		}
		b.WriteString("ENV NODE_ENV=production HOSTNAME=0.0.0.0\n")
		if _, ok := pkg.Scripts["start"]; ok {
			b.WriteString("CMD [\"bun\", \"run\", \"start\"]\n")
		} else {
			b.WriteString("RUN bun add -g serve\n")
			b.WriteString(staticServeCMD())
		}
		return kind, b.String(), nil

	case fileExists(dir, "pnpm-lock.yaml"):
		b.WriteString("FROM node:22-slim\nWORKDIR /app\nRUN corepack enable\nCOPY package.json pnpm-lock.yaml ./\nRUN pnpm install --frozen-lockfile\nCOPY . .\n")
		if _, ok := pkg.Scripts["build"]; ok {
			b.WriteString(buildEnvSteps(opts, "pnpm run build"))
		}
		b.WriteString("ENV NODE_ENV=production HOSTNAME=0.0.0.0\n")
		if _, ok := pkg.Scripts["start"]; ok {
			b.WriteString("CMD [\"pnpm\", \"start\"]\n")
		} else {
			b.WriteString("RUN npm install -g serve\n")
			b.WriteString(staticServeCMD())
		}
		return kind, b.String(), nil

	case fileExists(dir, "yarn.lock"):
		b.WriteString("FROM node:22-slim\nWORKDIR /app\nRUN corepack enable\nCOPY package.json yarn.lock ./\nRUN yarn install --frozen-lockfile\nCOPY . .\n")
		if _, ok := pkg.Scripts["build"]; ok {
			b.WriteString(buildEnvSteps(opts, "yarn build"))
		}
		b.WriteString("ENV NODE_ENV=production HOSTNAME=0.0.0.0\n")
		if _, ok := pkg.Scripts["start"]; ok {
			b.WriteString("CMD [\"yarn\", \"start\"]\n")
		} else {
			b.WriteString("RUN npm install -g serve\n")
			b.WriteString(staticServeCMD())
		}
		return kind, b.String(), nil

	default:
		b.WriteString("FROM node:22-slim\nWORKDIR /app\nCOPY package.json package-lock.json* ./\n")
		if fileExists(dir, "package-lock.json") {
			b.WriteString("RUN npm ci || npm install\n")
		} else {
			b.WriteString("RUN npm install\n")
		}
		b.WriteString("COPY . .\n")
		if _, ok := pkg.Scripts["build"]; ok {
			b.WriteString(buildEnvSteps(opts, "npm run build"))
		}
		b.WriteString("ENV NODE_ENV=production HOSTNAME=0.0.0.0\n")
		if _, ok := pkg.Scripts["start"]; ok {
			b.WriteString("CMD [\"npm\", \"run\", \"start\"]\n")
		} else {
			b.WriteString("RUN npm install -g serve\n")
			b.WriteString(staticServeCMD())
		}
		return kind, b.String(), nil
	}
}

func staticServeCMD() string {
	return "CMD [\"sh\", \"-c\", \"for d in dist out build .output/public; do if [ -d \\\"$d\\\" ]; then exec serve -s \\\"$d\\\" -l \\\"tcp://0.0.0.0:${PORT:-3000}\\\"; fi; done; echo 'No build output directory found' >&2; exit 1\"]\n"
}

func buildGoDockerfile(opts BuildOpts) string {
	var b strings.Builder
	b.WriteString("FROM golang:1.24-alpine AS build\nWORKDIR /src\nCOPY go.mod go.sum* ./\nRUN go mod download\nCOPY . .\n")
	b.WriteString(buildEnvSteps(opts, "CGO_ENABLED=0 go build -o /server ."))
	b.WriteString("FROM alpine:3.21\nCOPY --from=build /server /server\nCMD [\"/server\"]\n")
	return b.String()
}
