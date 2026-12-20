.PHONY: build web test e2e dev security

# Not ./..., which would also pick up Go files inside web/node_modules.
GO_PACKAGES = ./cmd/... ./internal/...

build: web
	CGO_ENABLED=0 go build -o kloudera ./cmd/kloudera

# The panel is exported as static files and embedded into the Go binary.
web: web/node_modules
	cd web && npm run build
	@test $$(cat web/out/_next/static/chunks/*.js | grep -oE 'DIcon[A-Za-z]+' | sort -u | wc -l) -lt 200 || \
		{ echo "The whole icon set ended up in the page, see optimizePackageImports in web/next.config.ts"; exit 1; }
	find internal/panel/dist -mindepth 1 -maxdepth 1 ! -name .gitkeep -exec rm -rf {} +
	cp -R web/out/. internal/panel/dist/

web/node_modules: web/package-lock.json
	cd web && npm ci
	touch web/node_modules

test: web/node_modules
	go vet $(GO_PACKAGES)
	go test -race $(GO_PACKAGES)
	cd web && npm run lint && npm test -- --run

# Drives the built binary with the installed Google Chrome.
e2e: build
	cd web && npm run e2e

# Checks dependencies and the Go toolchain against known vulnerabilities.
security:
	go run golang.org/x/vuln/cmd/govulncheck@latest $(GO_PACKAGES)
	cd web && npm audit

# Panel with live reload on http://localhost:3000, API on port 8000.
dev: web/node_modules
	@trap 'kill 0' EXIT INT TERM; \
	KLOUDERA_DATA_DIR="$(CURDIR)/.dev-data" go run ./cmd/kloudera serve & \
	(cd web && npm run dev) & \
	wait
