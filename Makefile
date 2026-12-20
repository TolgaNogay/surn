.PHONY: build packages web test e2e dev security

# Not ./..., which would also pick up Go files inside web/node_modules.
GO_PACKAGES = ./cmd/... ./internal/...

build: web
	CGO_ENABLED=0 go build -o surn ./cmd/surn

# The panel is exported as static files and embedded into the Go binary.
web: packages
	cd web && npm run build
	@test $$(cat web/out/_next/static/chunks/*.js | grep -oE 'DIcon[A-Za-z]+' | sort -u | wc -l) -lt 200 || \
		{ echo "The whole icon set ended up in the page, see optimizePackageImports in web/next.config.ts"; exit 1; }
	find internal/panel/dist -mindepth 1 -maxdepth 1 ! -name .gitkeep -exec rm -rf {} +
	cp -R web/out/. internal/panel/dist/

# Reinstalls only when the lockfile really changed. File times are not enough: a
# needless `npm ci` empties node_modules under a running `make dev` and stops it.
packages:
	@cmp -s web/package-lock.json web/node_modules/.installed-lock || \
		(cd web && npm ci && cp package-lock.json node_modules/.installed-lock)

test: packages
	go vet $(GO_PACKAGES)
	go test -race $(GO_PACKAGES)
	cd web && npm run lint && npm test -- --run

# Deploys with the real Docker, then drives the built binary with the installed Google Chrome.
e2e: build
	go test -count 1 -tags e2e -run TestReal ./internal/deployer
	cd web && npm run e2e

# Checks dependencies and the Go toolchain against known vulnerabilities.
security:
	go run golang.org/x/vuln/cmd/govulncheck@latest $(GO_PACKAGES)
	cd web && npm audit

# Everything with live reload on http://localhost:3000.
dev: packages
	@node scripts/dev.mjs
